"use client";

import { useEffect, useState, useRef } from "react";
import { io, Socket } from "socket.io-client";
export type RealtimeEventType =
  | "ORDER_CREATED"
  | "ORDER_UPDATED"
  | "ORDER_DELIVERED"
  | "EMERGENCY_STOP_CHANGED"
  | "RIDER_STATUS_CHANGED"
  | "RIDER_LOCATION_UPDATED"
  | "MENU_ITEM_UPDATED"
  | "SUBSITE_UPDATED";

export interface RealtimeMessage {
  event: RealtimeEventType;
  payload: any;
  timestamp: string;
}

export interface RealtimeHookOptions {
  onEvent?: (event: RealtimeEventType, payload: any, fullMsg: RealtimeMessage) => void;
  onOrderCreated?: (payload: any) => void;
  onOrderUpdated?: (payload: any) => void;
  onOrderDelivered?: (payload: any) => void;
  onEmergencyStopChanged?: (payload: any) => void;
  onRiderStatusChanged?: (payload: any) => void;
  onRiderLocationUpdated?: (payload: any) => void;
  onMenuItemUpdated?: (payload: any) => void;
  onSubsiteUpdated?: (payload: any) => void;
  enabled?: boolean;
}

type EventCallback = (msg: RealtimeMessage) => void;

// ============================================================================
// SINGLETON SOCKET.IO WEBSOCKET + SSE FALLBACK CONNECTION MANAGER
// Connects directly to NEXT_PUBLIC_SOCKET_URL for instant <50ms updates
// ============================================================================
function resolveSocketUrl(): string {
  const configured =
    process.env.NEXT_PUBLIC_SOCKET_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "";
  if (configured.trim()) {
    return configured.trim().replace(/\/+$/, "");
  }
  if (typeof window !== "undefined") {
    return window.location.origin;
  }
  return "http://localhost:5000";
}

class RealtimeConnectionManager {
  private static instance: RealtimeConnectionManager | null = null;
  private socket: Socket | null = null;
  private eventSource: EventSource | null = null;
  private subscribers = new Set<EventCallback>();
  private reconnectTimeout: any = null;
  private closeTimeout: any = null;
  private _isConnected = false;
  private _lastEventTime: Date | null = null;
  private connectionChangeListeners = new Set<(connected: boolean) => void>();

  static getInstance(): RealtimeConnectionManager {
    if (!RealtimeConnectionManager.instance) {
      RealtimeConnectionManager.instance = new RealtimeConnectionManager();
    }
    return RealtimeConnectionManager.instance;
  }

  get isConnected(): boolean {
    return this._isConnected;
  }

  get lastEventTime(): Date | null {
    return this._lastEventTime;
  }

  subscribe(callback: EventCallback, onConnectionChange?: (connected: boolean) => void): () => void {
    if (this.closeTimeout) {
      clearTimeout(this.closeTimeout);
      this.closeTimeout = null;
    }

    this.subscribers.add(callback);
    if (onConnectionChange) {
      this.connectionChangeListeners.add(onConnectionChange);
      onConnectionChange(this._isConnected);
    }

    if (!this.socket && !this.eventSource) {
      this.connect();
    }

    return () => {
      this.subscribers.delete(callback);
      if (onConnectionChange) {
        this.connectionChangeListeners.delete(onConnectionChange);
      }

      if (this.subscribers.size === 0) {
        this.closeTimeout = setTimeout(() => {
          if (this.subscribers.size === 0) {
            this.disconnect();
          }
        }, 5000);
      }
    };
  }

  private dispatch(data: RealtimeMessage) {
    this._lastEventTime = new Date();
    this.subscribers.forEach((cb) => {
      try {
        cb(data);
      } catch (err) {
        console.error("Error in realtime subscriber callback:", err);
      }
    });
  }

  private connect() {
    if (typeof window === "undefined" || this.socket || this.eventSource) return;

    try {
      const socketUrl = resolveSocketUrl();
      this.socket = io(socketUrl, {
        transports: ["websocket", "polling"],
        withCredentials: true,
        reconnection: true,
        reconnectionAttempts: 5,
        reconnectionDelay: 1000,
      });

      this.socket.on("connect", () => {
        this._isConnected = true;
        this.notifyConnection(true);
        // Close SSE fallback if Socket.IO recovered
        if (this.eventSource) {
          this.eventSource.close();
          this.eventSource = null;
        }
      });

      this.socket.on("realtime-message", (data: RealtimeMessage) => {
        if (data && data.event) {
          this.dispatch(data);
        }
      });

      this.socket.on("disconnect", () => {
        this._isConnected = false;
        this.notifyConnection(false);
      });

      this.socket.on("connect_error", () => {
        this._isConnected = false;
        this.notifyConnection(false);
        // Activate SSE fallback if Socket.IO cannot reach backend directly
        if (!this.eventSource && this.subscribers.size > 0) {
          this.connectSseFallback();
        }
      });
    } catch {
      this.connectSseFallback();
    }
  }

  private connectSseFallback() {
    if (typeof window === "undefined" || this.eventSource) return;

    try {
      this.eventSource = new EventSource("/api/realtime/stream");

      this.eventSource.onopen = () => {
        this._isConnected = true;
        this.notifyConnection(true);
      };

      this.eventSource.onmessage = (event) => {
        try {
          const data: RealtimeMessage = JSON.parse(event.data);
          this.dispatch(data);
        } catch {
          // Heartbeat ping or cycle signal
        }
      };

      this.eventSource.onerror = () => {
        this._isConnected = false;
        this.notifyConnection(false);
        if (this.eventSource) {
          this.eventSource.close();
          this.eventSource = null;
        }
        if (this.subscribers.size > 0 && !this.reconnectTimeout && !this.socket?.connected) {
          this.reconnectTimeout = setTimeout(() => {
            this.reconnectTimeout = null;
            if (this.subscribers.size > 0 && !this.socket?.connected) {
              this.connectSseFallback();
            }
          }, 2000);
        }
      };
    } catch {
      this._isConnected = false;
      this.notifyConnection(false);
    }
  }

  private disconnect() {
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this._isConnected = false;
    this.notifyConnection(false);
  }

  private notifyConnection(connected: boolean) {
    this.connectionChangeListeners.forEach((fn) => {
      try {
        fn(connected);
      } catch { }
    });
  }
}

export function useRealtimeEvents(options: RealtimeHookOptions = {}) {
  const {
    onEvent,
    onOrderCreated,
    onOrderUpdated,
    onOrderDelivered,
    onEmergencyStopChanged,
    onRiderStatusChanged,
    onRiderLocationUpdated,
    onMenuItemUpdated,
    onSubsiteUpdated,
    enabled = true,
  } = options;

  const [isConnected, setIsConnected] = useState(false);
  const [lastEventTime, setLastEventTime] = useState<Date | null>(null);

  // Keep references to callbacks so they don't trigger re-subscriptions
  const callbacksRef = useRef({
    onEvent,
    onOrderCreated,
    onOrderUpdated,
    onOrderDelivered,
    onEmergencyStopChanged,
    onRiderStatusChanged,
    onRiderLocationUpdated,
    onMenuItemUpdated,
    onSubsiteUpdated,
  });

  useEffect(() => {
    callbacksRef.current = {
      onEvent,
      onOrderCreated,
      onOrderUpdated,
      onOrderDelivered,
      onEmergencyStopChanged,
      onRiderStatusChanged,
      onRiderLocationUpdated,
      onMenuItemUpdated,
      onSubsiteUpdated,
    };
  });

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    const manager = RealtimeConnectionManager.getInstance();

    const handleMessage = (data: RealtimeMessage) => {
      setLastEventTime(new Date());

      const {
        onEvent,
        onOrderCreated,
        onOrderUpdated,
        onOrderDelivered,
        onEmergencyStopChanged,
        onRiderStatusChanged,
        onRiderLocationUpdated,
        onMenuItemUpdated,
        onSubsiteUpdated,
      } = callbacksRef.current;

      if (onEvent) onEvent(data.event, data.payload, data);

      switch (data.event) {
        case "ORDER_CREATED":
          if (onOrderCreated) onOrderCreated(data.payload);
          break;
        case "ORDER_UPDATED":
          if (onOrderUpdated) onOrderUpdated(data.payload);
          break;
        case "ORDER_DELIVERED":
          if (onOrderDelivered) onOrderDelivered(data.payload);
          break;
        case "EMERGENCY_STOP_CHANGED":
          if (onEmergencyStopChanged) onEmergencyStopChanged(data.payload);
          break;
        case "RIDER_STATUS_CHANGED":
          if (onRiderStatusChanged) onRiderStatusChanged(data.payload);
          break;
        case "RIDER_LOCATION_UPDATED":
          if (onRiderLocationUpdated) onRiderLocationUpdated(data.payload);
          break;
        case "MENU_ITEM_UPDATED":
          if (onMenuItemUpdated) onMenuItemUpdated(data.payload);
          break;
        case "SUBSITE_UPDATED":
          if (onSubsiteUpdated) onSubsiteUpdated(data.payload);
          break;
      }
    };

    const unsubscribe = manager.subscribe(handleMessage, (connected) => {
      setIsConnected(connected);
    });

    return () => {
      unsubscribe();
    };
  }, [enabled]);

  return {
    isConnected,
    lastEventTime,
    connectionError: null,
  };
}
