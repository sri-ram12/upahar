"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import {
  Bell,
  Volume2,
  VolumeX,
  RefreshCw,
  Phone,
  MessageSquare,
  Bike,
  Store,
  Clock,
  CheckCircle2,
  XCircle,
  MapPin,
  Printer,
  AlertCircle,
  UtensilsCrossed,
  Filter,
  Zap,
  Star,
  QrCode,
  FileSpreadsheet,
  Trash2,
  Lock,
  Calendar,
  LayoutGrid,
  List,
} from "lucide-react";
import { Order, DeliveryAgent } from "@/types";
import { useRealtimeEvents } from "@/hooks/useRealtimeEvents";
import {
  sendPwaNotification,
  playNotificationTone,
  isSoundEnabled,
  setSoundEnabled as persistSoundEnabled,
} from "@/lib/pwa-notifications";

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [agents, setAgents] = useState<DeliveryAgent[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<
    "ALL" | "PENDING" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "HISTORY"
  >("PENDING");
  const [historyDate, setHistoryDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [historyOrders, setHistoryOrders] = useState<any[]>([]);
  const [historySummary, setHistorySummary] = useState<{
    totalOrders: number;
    deliveredCount: number;
    deliveredRevenue: number;
    share15?: number;
    payout85?: number;
    share13: number;
    payout87: number;
  } | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [soundEnabled, setSoundEnabledState] = useState(true);
  const [lastRefreshed, setLastRefreshed] = useState<Date>(new Date());
  const [isUpdating, setIsUpdating] = useState<string | null>(null);
  const [rejectModalOrder, setRejectModalOrder] = useState<Order | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [realtimeToast, setRealtimeToast] = useState<{ title: string; subtitle: string } | null>(null);
  const [excelSavedToday, setExcelSavedToday] = useState(false);
  const [clearingToday, setClearingToday] = useState(false);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const prevPendingCountRef = useRef(0);

  useEffect(() => {
    setSoundEnabledState(isSoundEnabled());
    if (typeof window !== "undefined") {
      const todayKey = new Date().toISOString().slice(0, 10);
      setExcelSavedToday(localStorage.getItem(`upahar_excel_saved_${todayKey}`) === "1");
      const params = new URLSearchParams(window.location.search);
      if (params.get("tab") === "history") {
        setActiveTab("HISTORY");
      }
      const savedView = localStorage.getItem("upahar_admin_orders_view");
      if (savedView === "list" || savedView === "grid") {
        setViewMode(savedView);
      }
    }
  }, []);

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabledState(next);
    persistSoundEnabled(next);
    if (next) {
      playNotificationTone("new_order");
    }
  };

  // Play audio alert using Web Audio API synthesized chime
  const playAlertSound = () => {
    if (!soundEnabled) return;
    playNotificationTone("new_order");
  };

  const fetchOrders = async () => {
    try {
      const [res, agentsRes] = await Promise.all([
        fetch("/api/orders?limit=100", { cache: "no-store" }),
        fetch("/api/delivery/agents", { cache: "no-store" }),
      ]);
      const data = await res.json();
      const agentsData = await agentsRes.json();
      if (agentsData.agents) {
        setAgents(agentsData.agents.filter((a: DeliveryAgent) => a.isActive));
      }
      if (data.orders) {
        setOrders(data.orders);
        setLastRefreshed(new Date());

        const pendingCount = data.orders.filter(
          (o: Order) => o.status === "PENDING"
        ).length;

        // If new pending orders arrived, trigger loud chime!
        if (pendingCount > prevPendingCountRef.current && prevPendingCountRef.current >= 0) {
          playAlertSound();
        }
        prevPendingCountRef.current = pendingCount;
      }
    } catch (e) {
      console.error("Failed to fetch admin orders", e);
    } finally {
      setLoading(false);
    }
  };

  // Instant sub-50ms Real-Time Push Stream via Server-Sent Events (SSE)
  const { isConnected: isRealtimeConnected } = useRealtimeEvents({
    onOrderCreated: (payload) => {
      sendPwaNotification({
        title: `🔥 New Order #${payload.orderNumber || "NEW"}`,
        body: `${payload.customerName || "Customer"} placed an order for ₹${payload.totalAmount || 0} (${payload.orderType})`,
        icon: "/icons/admin-192.png",
        url: "/admin/orders",
        tone: "new_order",
        tag: `admin-order-${payload.orderNumber || Date.now()}`,
        vibratePattern: [200, 100, 200, 100, 300],
      });
      fetchOrders();
      setRealtimeToast({
        title: `🔥 New Order Placed: #${payload.orderNumber || "NEW"}`,
        subtitle: `${payload.customerName || "Customer"} placed ₹${payload.totalAmount} (${payload.orderType})`,
      });
      setTimeout(() => setRealtimeToast(null), 7000);
    },
    onOrderUpdated: (payload) => {
      if (payload?.isDeleted && payload?.orderId) {
        setOrders((prev) => prev.filter((o) => o.id !== payload.orderId));
        return;
      }
      if (payload?.orderId && payload?.status) {
        setOrders((prev) =>
          prev.map((o) => (o.id === payload.orderId ? { ...o, ...payload } : o))
        );
      }
      fetchOrders();
    },
    onOrderDelivered: (payload) => {
      sendPwaNotification({
        title: `✅ Order Delivered: #${payload.orderNumber}`,
        body: `Delivered to ${payload.customerName}. Payment of ₹${payload.totalAmount} collected!`,
        icon: "/icons/admin-192.png",
        url: "/admin/orders",
        tone: "delivered",
        tag: `admin-delivered-${payload.orderNumber || Date.now()}`,
      });
      fetchOrders();
      setRealtimeToast({
        title: `✅ Order Delivered: #${payload.orderNumber}`,
        subtitle: `Delivered to ${payload.customerName}. Payment of ₹${payload.totalAmount} collected!`,
      });
      setTimeout(() => setRealtimeToast(null), 5000);
    },
    onRiderStatusChanged: () => {
      fetch("/api/delivery/agents", { cache: "no-store" })
        .then((r) => r.json())
        .then((agentsData) => {
          if (Array.isArray(agentsData?.agents)) {
            setAgents(agentsData.agents.filter((a: DeliveryAgent) => a.isActive));
          }
        })
        .catch(() => {});
    },
    onRiderLocationUpdated: (payload) => {
      if (!payload?.orderId) return;
      setOrders((prev) =>
        prev.map((o) =>
          o.id === payload.orderId
            ? {
                ...o,
                riderLat: payload.riderLat,
                riderLng: payload.riderLng,
                riderLocationUpdatedAt: new Date().toISOString(),
              }
            : o
        )
      );
    },
  });

  const fetchHistory = async (targetDate: string) => {
    setHistoryLoading(true);
    try {
      const res = await fetch(`/api/orders/history?date=${encodeURIComponent(targetDate)}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setHistoryOrders(data.orders || []);
        setHistorySummary(data.summary || null);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === "HISTORY") {
      fetchHistory(historyDate);
    }
  }, [activeTab, historyDate]);

  useEffect(() => {
    fetchOrders();
    // Background safety fallback refresh every 15s (SSE handles sub-second instant updates)
    const interval = setInterval(fetchOrders, 15000);
    return () => clearInterval(interval);
  }, [soundEnabled]);

  const handleUpdateStatus = async (
    orderId: string,
    newStatus?: Order["status"],
    extraData: Record<string, any> = {}
  ) => {
    // Instant optimistic UI update to eliminate lag
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              ...(newStatus ? { status: newStatus } : {}),
              ...extraData,
            }
          : o
      )
    );
    setIsUpdating(orderId);
    try {
      const res = await fetch(`/api/orders/${orderId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...(newStatus && { status: newStatus }), ...extraData }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.order) {
          setOrders((prev) => prev.map((o) => (o.id === orderId ? data.order : o)));
        }
      } else {
        await fetchOrders();
      }
    } catch (e) {
      console.error(e);
      await fetchOrders();
    } finally {
      setIsUpdating(null);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectModalOrder) return;
    const targetOrder = rejectModalOrder;
    const reason = rejectReason || "Kitchen busy / Item out of stock";
    setRejectModalOrder(null);
    setRejectReason("");
    await handleUpdateStatus(targetOrder.id, "CANCELLED", {
      rejectionReason: reason,
    });
  };

  const handleDeleteRejectedOrder = async (orderId: string) => {
    // Instant optimistic removal
    const prevOrders = orders;
    setOrders((prev) => prev.filter((o) => o.id !== orderId));
    try {
      const res = await fetch(`/api/orders/${orderId}`, { method: "DELETE" });
      if (!res.ok) {
        setOrders(prevOrders);
      }
    } catch (e) {
      console.error(e);
      setOrders(prevOrders);
    }
  };

  const handleExportExcel = () => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayOrders = orders.filter((o) => new Date(o.createdAt) >= startOfToday);
    const exportList = todayOrders.length > 0 ? todayOrders : orders;

    const totalRev = exportList
      .filter((o) => o.status !== "CANCELLED" && o.status !== "DELIVERY_FAILED")
      .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);

    const escapeHtml = (val: unknown) =>
      String(val ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

    const rowsHtml = exportList
      .map((o) => {
        const amt = Number(o.totalAmount || 0);
        const share15 = (amt * 0.15).toFixed(2);
        const share85 = (amt * 0.85).toFixed(2);
        return `<tr>
          <td>#${escapeHtml(o.orderNumber)}</td>
          <td>${escapeHtml(new Date(o.createdAt).toLocaleString())}</td>
          <td>${escapeHtml(o.customerName)}</td>
          <td>${escapeHtml(o.customerPhone)}</td>
          <td>${escapeHtml(o.orderType)}</td>
          <td>${escapeHtml(o.status)}</td>
          <td>${escapeHtml(o.paymentMethod)}</td>
          <td>${escapeHtml(o.paymentStatus)}</td>
          <td>${amt.toFixed(2)}</td>
          <td>${share15}</td>
          <td>${share85}</td>
        </tr>`;
      })
      .join("");

    const html = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
        <head><meta charset="UTF-8" /></head>
        <body>
          <table border="1">
            <thead>
              <tr style="background:#580D1A;color:#ffffff;font-weight:bold;">
                <th>Order #</th>
                <th>Date & Time</th>
                <th>Customer Name</th>
                <th>Phone Number</th>
                <th>Order Type</th>
                <th>Order Status</th>
                <th>Payment Method</th>
                <th>Payment Status</th>
                <th>Revenue (INR)</th>
                <th>Your 15% Share (INR)</th>
                <th>Owner 85% Payout (INR)</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
              <tr style="font-weight:bold;background:#FAF7F2;">
                <td colspan="8">TOTAL (${exportList.length} Orders)</td>
                <td>${totalRev.toFixed(2)}</td>
                <td>${(totalRev * 0.15).toFixed(2)}</td>
                <td>${(totalRev * 0.85).toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
        </body>
      </html>
    `;

    const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const todayKey = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `upahar-orders-${todayKey}.xls`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    localStorage.setItem(`upahar_excel_saved_${todayKey}`, "1");
    setExcelSavedToday(true);
    setRealtimeToast({
      title: "Excel Sheet Saved!",
      subtitle: `Exported ${exportList.length} orders. "Clear Today's Data" is now unlocked.`,
    });
    setTimeout(() => setRealtimeToast(null), 5000);
  };

  const handleClearTodayData = async () => {
    if (!excelSavedToday) return;
    if (
      !window.confirm(
        "Are you sure you want to clear all of today's orders? Make sure you have verified your saved Excel sheet."
      )
    ) {
      return;
    }
    setClearingToday(true);
    try {
      const res = await fetch("/api/orders/clear-today", { method: "DELETE" });
      if (res.ok) {
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        setOrders((prev) => prev.filter((o) => new Date(o.createdAt) < todayStart));
        const todayKey = new Date().toISOString().slice(0, 10);
        localStorage.removeItem(`upahar_excel_saved_${todayKey}`);
        setExcelSavedToday(false);
        setRealtimeToast({
          title: "Today's Data Cleared",
          subtitle: "All of today's orders have been cleared after Excel backup.",
        });
        setTimeout(() => setRealtimeToast(null), 5000);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setClearingToday(false);
    }
  };

  const handlePrintKOT = (order: Order) => {
    const printWindow = window.open("", "_blank", "width=400,height=600");
    if (!printWindow) return;

    printWindow.document.write(`
      <html>
        <head>
          <title>KOT #${order.orderNumber} - UPAHAR</title>
          <style>
            body { font-family: monospace; font-size: 13px; margin: 10px; line-height: 1.4; }
            .center { text-align: center; }
            .bold { font-weight: bold; }
            .line { border-bottom: 1px dashed #000; margin: 8px 0; }
            .flex { display: flex; justify-content: space-between; }
          </style>
        </head>
        <body>
          <div class="center bold" style="font-size: 16px;">UPAHAR TIFFINS</div>
          <div class="center">Sangivalasa, ANITS Road</div>
          <div class="line"></div>
          <div class="bold flex"><span>KOT: #${order.orderNumber}</span><span>${order.orderType}</span></div>
          <div>Time: ${new Date(order.createdAt).toLocaleTimeString()}</div>
          <div>Customer: ${order.customerName} (${order.customerPhone})</div>
          ${order.deliveryAddress ? `<div>Address: ${order.deliveryAddress}</div>` : ""}
          ${order.landmark ? `<div>Landmark: ${order.landmark}</div>` : ""}
          <div class="line"></div>
          <div class="bold flex"><span>ITEM</span><span>QTY</span></div>
          <div class="line"></div>
          ${order.items
            .map(
              (i) =>
                `<div class="flex"><span class="bold">${i.name}</span><span class="bold">${i.quantity}</span></div>`
            )
            .join("")}
          <div class="line"></div>
          ${order.specialInstructions ? `<div class="bold">NOTE: ${order.specialInstructions}</div><div class="line"></div>` : ""}
          ${(order.packagingFee || 0) > 0 ? `<div class="flex"><span>PACKAGING:</span><span>Rs. ${order.packagingFee}</span></div>` : ""}
          ${(order.discountAmount || 0) > 0 ? `<div class="flex"><span>DISCOUNT (${order.couponCode}):</span><span>- Rs. ${order.discountAmount}</span></div>` : ""}
          <div class="flex bold"><span>TOTAL:</span><span>Rs. ${order.totalAmount} (${order.paymentMethod})</span></div>
          <div class="line"></div>
          <div class="center">-- KITCHEN DISPATCH --</div>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  const pendingOrders = orders.filter((o) => o.status === "PENDING");
  const prepOrders = orders.filter(
    (o) => o.status === "CONFIRMED" || o.status === "PREPARING" || o.status === "FOOD_READY"
  );
  const outOrders = orders.filter(
    (o) => o.status === "OUT_FOR_DELIVERY" || o.status === "ARRIVED"
  );
  const deliveredOrders = orders.filter((o) => o.status === "DELIVERED");

  const filteredOrders = orders.filter((o) => {
    if (activeTab === "ALL") return true;
    if (activeTab === "PENDING") return o.status === "PENDING";
    if (activeTab === "PREPARING")
      return o.status === "CONFIRMED" || o.status === "PREPARING" || o.status === "FOOD_READY";
    if (activeTab === "OUT_FOR_DELIVERY")
      return o.status === "OUT_FOR_DELIVERY" || o.status === "ARRIVED";
    if (activeTab === "DELIVERED") return o.status === "DELIVERED";
    return true;
  });

  return (
    <div className="p-4 sm:p-8 space-y-6 bg-[#FAF7F2] min-h-screen">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-[#EADBCE] pb-6">
        <div>
          <div className="flex items-center space-x-2">
            <span className="text-[10px] uppercase tracking-widest font-extrabold text-[#74171E] block">
              Live Order Management & Kitchen Desk
            </span>
            <span className="flex h-2 w-2 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-[#2B070E] font-display">
            Live Orders (Tagarapuvalasa 7km)
          </h1>
        </div>

        <div className="flex items-center space-x-2.5">
          {/* Real-time Status Badge */}
          <div
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center space-x-1.5 ${
              isRealtimeConnected
                ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                : "bg-amber-50 border-amber-300 text-amber-800"
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                isRealtimeConnected ? "bg-emerald-500 animate-pulse" : "bg-amber-500"
              }`}
            />
            <span>{isRealtimeConnected ? "Realtime SSE (<50ms)" : "Connecting..."}</span>
          </div>

          {/* Sound Toggle */}
          <button
            type="button"
            onClick={handleToggleSound}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition flex items-center space-x-1.5 cursor-pointer shadow-xs ${
              soundEnabled
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-stone-100 border-stone-200 text-stone-500"
            }`}
            title="Toggle incoming order audio chime"
          >
            {soundEnabled ? (
              <>
                <Volume2 className="w-4 h-4 text-emerald-600" />
                <span>Audio Alert: ON</span>
              </>
            ) : (
              <>
                <VolumeX className="w-4 h-4" />
                <span>Audio Alert: MUTED</span>
              </>
            )}
          </button>

          {/* Export Excel & Gated Clear Today */}
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition flex items-center space-x-1.5 shadow-xs cursor-pointer"
            title="Save today's orders, customer phones, revenue & 15%/85% split to Excel"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Save Excel (.xls)</span>
          </button>

          <button
            type="button"
            disabled={!excelSavedToday || clearingToday}
            onClick={handleClearTodayData}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition flex items-center space-x-1.5 shadow-xs ${
              excelSavedToday
                ? "bg-red-50 hover:bg-red-100 text-red-700 border-red-300 cursor-pointer"
                : "bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed"
            }`}
            title={
              excelSavedToday
                ? "Clear today's orders from database"
                : "Save Excel (.xls) first to unlock Clear Today's Data"
            }
          >
            {excelSavedToday ? <Trash2 className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            <span>
              {clearingToday
                ? "Clearing..."
                : excelSavedToday
                ? "Clear Today's Data"
                : "Clear Today (Save Excel First)"}
            </span>
          </button>

          {/* Refresh Button */}
          <button
            onClick={fetchOrders}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-white text-stone-700 border border-[#EADBCE] hover:bg-[#F4EFE6] transition flex items-center space-x-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#580D1A]" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Instant Real-Time Alert Toast */}
      {realtimeToast && (
        <div className="bg-gradient-to-r from-emerald-600 to-teal-700 text-white px-5 py-3.5 rounded-2xl shadow-xl flex items-center justify-between animate-bounce">
          <div className="flex items-center space-x-3">
            <span className="text-2xl">⚡</span>
            <div>
              <div className="font-black text-sm">{realtimeToast.title}</div>
              <div className="text-xs text-emerald-100">{realtimeToast.subtitle}</div>
            </div>
          </div>
          <button
            onClick={() => setRealtimeToast(null)}
            className="text-white hover:text-emerald-200 text-xs font-bold underline px-2 py-1"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Tabs / Pipeline Filter */}
      <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-[#EADBCE]">
        <button
          onClick={() => setActiveTab("PENDING")}
          className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center space-x-2 ${
            activeTab === "PENDING"
              ? "bg-[#580D1A] text-white shadow-md"
              : "bg-white text-stone-600 hover:bg-[#F4EFE6] border border-[#EADBCE]"
          }`}
        >
          <span>🔴 New / Pending</span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] ${
              pendingOrders.length > 0
                ? "bg-red-500 text-white font-black animate-pulse"
                : "bg-stone-200 text-stone-600"
            }`}
          >
            {pendingOrders.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab("PREPARING")}
          className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center space-x-2 ${
            activeTab === "PREPARING"
              ? "bg-[#580D1A] text-white shadow-md"
              : "bg-white text-stone-600 hover:bg-[#F4EFE6] border border-[#EADBCE]"
          }`}
        >
          <span>🟡 Cooking</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-stone-200 text-stone-600">
            {prepOrders.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab("OUT_FOR_DELIVERY")}
          className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center space-x-2 ${
            activeTab === "OUT_FOR_DELIVERY"
              ? "bg-[#580D1A] text-white shadow-md"
              : "bg-white text-stone-600 hover:bg-[#F4EFE6] border border-[#EADBCE]"
          }`}
        >
          <span>🔵 Out for Delivery</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-stone-200 text-stone-600">
            {outOrders.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab("DELIVERED")}
          className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center space-x-2 ${
            activeTab === "DELIVERED"
              ? "bg-[#580D1A] text-white shadow-md"
              : "bg-white text-stone-600 hover:bg-[#F4EFE6] border border-[#EADBCE]"
          }`}
        >
          <span>🟢 Completed</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-stone-200 text-stone-600">
            {deliveredOrders.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab("ALL")}
          className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center space-x-2 ${
            activeTab === "ALL"
              ? "bg-[#580D1A] text-white shadow-md"
              : "bg-white text-stone-600 hover:bg-[#F4EFE6] border border-[#EADBCE]"
          }`}
        >
          <span>All Orders ({orders.length})</span>
        </button>

        <button
          onClick={() => setActiveTab("HISTORY")}
          className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center space-x-2 ${
            activeTab === "HISTORY"
              ? "bg-[#580D1A] text-white shadow-md"
              : "bg-white text-stone-600 hover:bg-[#F4EFE6] border border-[#EADBCE]"
          }`}
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>History (1 Yr)</span>
        </button>

        {/* Grid / List View Switcher */}
        <div className="ml-auto flex items-center bg-white border border-[#EADBCE] rounded-xl p-0.5 shadow-xs">
          <button
            type="button"
            onClick={() => {
              setViewMode("grid");
              localStorage.setItem("upahar_admin_orders_view", "grid");
            }}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center space-x-1 transition cursor-pointer ${
              viewMode === "grid"
                ? "bg-[#580D1A] text-white"
                : "text-stone-600 hover:bg-[#F4EFE6]"
            }`}
            title="Grid View"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Grid</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode("list");
              localStorage.setItem("upahar_admin_orders_view", "list");
            }}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center space-x-1 transition cursor-pointer ${
              viewMode === "list"
                ? "bg-[#580D1A] text-white"
                : "text-stone-600 hover:bg-[#F4EFE6]"
            }`}
            title="Compact List View"
          >
            <List className="w-3.5 h-3.5" />
            <span>List</span>
          </button>
        </div>
      </div>

      {/* 15% Platform / 85% Owner Settlement Tally */}
      {(() => {
        const deliveredTotal = deliveredOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const todayDeliveredTotal = deliveredOrders
          .filter((o) => new Date(o.createdAt) >= todayStart)
          .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
        const activeTabTotal = filteredOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);

        return (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white rounded-2xl p-4 border border-[#EADBCE] shadow-xs">
            <div className="px-3 py-2 rounded-xl bg-stone-50 border border-stone-200">
              <span className="text-[10px] uppercase font-bold text-stone-500 block">
                Delivered Total ({deliveredOrders.length} orders)
              </span>
              <span className="text-lg font-black text-[#2B070E]">₹{deliveredTotal.toFixed(2)}</span>
              <span className="text-[10px] text-stone-500 font-semibold block">
                Today: ₹{todayDeliveredTotal.toFixed(2)} • Current Tab: ₹{activeTabTotal.toFixed(2)}
              </span>
            </div>
            <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200">
              <span className="text-[10px] uppercase font-bold text-amber-800 block">
                Your 15% Share (Delivered)
              </span>
              <span className="text-lg font-black text-amber-950">
                ₹{(deliveredTotal * 0.15).toFixed(2)}
              </span>
              <span className="text-[10px] text-amber-800 font-semibold block">
                Today: ₹{(todayDeliveredTotal * 0.15).toFixed(2)} • Tab: ₹{(activeTabTotal * 0.15).toFixed(2)}
              </span>
            </div>
            <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200">
              <span className="text-[10px] uppercase font-bold text-emerald-800 block">
                Owner 85% Payout (Delivered)
              </span>
              <span className="text-lg font-black text-emerald-950">
                ₹{(deliveredTotal * 0.85).toFixed(2)}
              </span>
              <span className="text-[10px] text-emerald-800 font-semibold block">
                Today: ₹{(todayDeliveredTotal * 0.85).toFixed(2)} • Tab: ₹{(activeTabTotal * 0.85).toFixed(2)}
              </span>
            </div>
          </div>
        );
      })()}

      {/* Orders Grid or 1-Year Compact History List */}
      {activeTab === "HISTORY" ? (
        (() => {
          const todayIso = new Date().toISOString().slice(0, 10);
          const yest = new Date();
          yest.setDate(yest.getDate() - 1);
          const yesterdayIso = yest.toISOString().slice(0, 10);
          const dayBefore = new Date();
          dayBefore.setDate(dayBefore.getDate() - 2);
          const dayBeforeIso = dayBefore.toISOString().slice(0, 10);
          const minDate = new Date();
          minDate.setFullYear(minDate.getFullYear() - 1);
          const minIso = minDate.toISOString().slice(0, 10);

          return (
            <div className="bg-white rounded-3xl p-5 border border-[#EADBCE] shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#F4EFE6]">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setHistoryDate(todayIso)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      historyDate === todayIso
                        ? "bg-[#580D1A] text-white border-[#580D1A]"
                        : "bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100"
                    }`}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryDate(yesterdayIso)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      historyDate === yesterdayIso
                        ? "bg-[#580D1A] text-white border-[#580D1A]"
                        : "bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100"
                    }`}
                  >
                    Yesterday
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryDate(dayBeforeIso)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      historyDate === dayBeforeIso
                        ? "bg-[#580D1A] text-white border-[#580D1A]"
                        : "bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100"
                    }`}
                  >
                    Day Before
                  </button>
                </div>

                <div className="flex items-center space-x-2">
                  <span className="text-xs font-bold text-stone-500">Pick Date (1 Yr):</span>
                  <input
                    type="date"
                    min={minIso}
                    max={todayIso}
                    value={historyDate}
                    onChange={(e) => {
                      if (e.target.value) setHistoryDate(e.target.value);
                    }}
                    className="text-xs font-bold px-3 py-1.5 rounded-xl border border-[#EADBCE] bg-[#FAF7F2] text-[#2B070E]"
                  />
                </div>
              </div>

              {historySummary && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-200">
                    <span className="text-[10px] text-stone-500 font-bold uppercase block">Orders</span>
                    <span className="font-black text-[#2B070E]">
                      {historySummary.totalOrders} ({historySummary.deliveredCount} Delivered)
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-200">
                    <span className="text-[10px] text-stone-500 font-bold uppercase block">Day Revenue</span>
                    <span className="font-black text-[#2B070E]">₹{historySummary.deliveredRevenue.toFixed(2)}</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                    <span className="text-[10px] text-amber-800 font-bold uppercase block">Your 15%</span>
                    <span className="font-black text-amber-950">₹{(historySummary.share15 ?? historySummary.share13).toFixed(2)}</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                    <span className="text-[10px] text-emerald-800 font-bold uppercase block">Owner 85%</span>
                    <span className="font-black text-emerald-950">₹{(historySummary.payout85 ?? historySummary.payout87).toFixed(2)}</span>
                  </div>
                </div>
              )}

              {historyLoading ? (
                <div className="py-10 text-center text-xs font-bold text-stone-500">
                  Loading history for {historyDate}...
                </div>
              ) : historyOrders.length === 0 ? (
                <div className="py-10 text-center text-xs font-bold text-stone-400">
                  No orders found for {historyDate}.
                </div>
              ) : viewMode === "grid" ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {historyOrders.map((h) => {
                    const amt = Number(h.totalAmount || 0);
                    return (
                      <div
                        key={h.id}
                        className="p-3.5 rounded-2xl border border-[#EADBCE] bg-[#FAF7F2]/60 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-black text-[#580D1A]">#{h.orderNumber}</span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-stone-200 text-stone-700">
                            {h.status}
                          </span>
                        </div>
                        <div className="font-bold text-[#2B070E]">
                          {h.customerName} • <span className="font-mono text-stone-600">{h.customerPhone}</span>
                        </div>
                        <div className="text-[11px] text-stone-500">
                          {new Date(h.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} •{" "}
                          {h.paymentMethod} ({h.paymentStatus})
                        </div>
                        <div className="pt-1 border-t border-[#EADBCE] flex items-center justify-between font-bold">
                          <span className="text-[#2B070E]">₹{amt.toFixed(2)}</span>
                          <span className="text-amber-800">15%: ₹{(amt * 0.15).toFixed(2)}</span>
                          <span className="text-emerald-800">85%: ₹{(amt * 0.85).toFixed(2)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#EADBCE] text-[10px] uppercase text-stone-500">
                        <th className="py-2 pr-3">Order #</th>
                        <th className="py-2 pr-3">Time</th>
                        <th className="py-2 pr-3">Customer</th>
                        <th className="py-2 pr-3">Phone</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Payment</th>
                        <th className="py-2 pr-3 text-right">Total</th>
                        <th className="py-2 pr-3 text-right">15%</th>
                        <th className="py-2 text-right">85%</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historyOrders.map((h) => {
                        const amt = Number(h.totalAmount || 0);
                        return (
                          <tr key={h.id} className="border-b border-[#F4EFE6] hover:bg-[#FAF7F2]">
                            <td className="py-2 pr-3 font-black text-[#580D1A]">#{h.orderNumber}</td>
                            <td className="py-2 pr-3 text-stone-500">
                              {new Date(h.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </td>
                            <td className="py-2 pr-3 font-bold text-[#2B070E]">{h.customerName}</td>
                            <td className="py-2 pr-3 font-mono text-stone-600">{h.customerPhone}</td>
                            <td className="py-2 pr-3">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-stone-100 text-stone-700">
                                {h.status}
                              </span>
                            </td>
                            <td className="py-2 pr-3 text-stone-600">
                              {h.paymentMethod} • {h.paymentStatus}
                            </td>
                            <td className="py-2 pr-3 text-right font-black text-[#2B070E]">₹{amt.toFixed(2)}</td>
                            <td className="py-2 pr-3 text-right font-bold text-amber-800">
                              ₹{(amt * 0.15).toFixed(2)}
                            </td>
                            <td className="py-2 text-right font-bold text-emerald-800">
                              ₹{(amt * 0.85).toFixed(2)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()
      ) : loading ? (
        <div className="p-12 flex items-center justify-center min-h-[40vh]">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#580D1A]" />
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 text-center border border-[#EADBCE] space-y-3">
          <UtensilsCrossed className="w-12 h-12 text-stone-300 mx-auto" />
          <h3 className="text-base font-bold text-[#2B070E]">
            No {activeTab.replace(/_/g, " ").toLowerCase()} orders at the moment
          </h3>
          <p className="text-xs text-stone-400 max-w-sm mx-auto">
            When customer places an order from Tagarapuvalasa or Sangivalasa, it will chime and appear here instantly.
          </p>
        </div>
      ) : viewMode === "list" ? (
        <div className="bg-white rounded-3xl p-4 border border-[#EADBCE] shadow-xs overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#EADBCE] text-[10px] uppercase text-stone-500">
                <th className="py-2 pr-3">Order #</th>
                <th className="py-2 pr-3">Time</th>
                <th className="py-2 pr-3">Customer</th>
                <th className="py-2 pr-3">Phone</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Payment</th>
                <th className="py-2 pr-3 text-right">Total</th>
                <th className="py-2 pr-3 text-right">15%</th>
                <th className="py-2 pr-3 text-right">85%</th>
                <th className="py-2 text-right">Quick Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.map((order) => {
                const amt = Number(order.totalAmount || 0);
                return (
                  <tr key={order.id} className="border-b border-[#F4EFE6] hover:bg-[#FAF7F2]">
                    <td className="py-2.5 pr-3 font-black text-[#580D1A]">#{order.orderNumber}</td>
                    <td className="py-2.5 pr-3 text-stone-500">
                      {new Date(order.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </td>
                    <td className="py-2.5 pr-3 font-bold text-[#2B070E]">{order.customerName}</td>
                    <td className="py-2.5 pr-3 font-mono text-stone-600">{order.customerPhone}</td>
                    <td className="py-2.5 pr-3">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-stone-100 text-stone-700">
                        {order.status}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-stone-600">
                      {order.paymentMethod} • {order.paymentStatus}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-black text-[#2B070E]">₹{amt.toFixed(2)}</td>
                    <td className="py-2.5 pr-3 text-right font-bold text-amber-800">₹{(amt * 0.15).toFixed(2)}</td>
                    <td className="py-2.5 pr-3 text-right font-bold text-emerald-800">₹{(amt * 0.85).toFixed(2)}</td>
                    <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                      {order.status === "PENDING" && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleUpdateStatus(order.id, "PREPARING", { estimatedTime: "20-25 mins" })}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold hover:bg-emerald-700 cursor-pointer"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() => setRejectModalOrder(order)}
                            className="px-2.5 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold hover:bg-red-100 cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {["CONFIRMED", "PREPARING", "FOOD_READY"].includes(order.status) && (
                        <>
                          {order.orderType === "DELIVERY" && (
                            <button
                              type="button"
                              disabled={isUpdating === order.id}
                              onClick={() => handleUpdateStatus(order.id, "OUT_FOR_DELIVERY")}
                              className="px-2.5 py-1 rounded-lg bg-[#580D1A] text-[#DFC17B] text-[10px] font-bold hover:bg-[#3e0812] cursor-pointer"
                            >
                              Out for Delivery
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isUpdating === order.id}
                            onClick={() => handleUpdateStatus(order.id, "DELIVERED", { adminOverride: true })}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold hover:bg-emerald-700 cursor-pointer"
                          >
                            {order.orderType === "DELIVERY" ? "Mark Delivered" : "Handed Over"}
                          </button>
                        </>
                      )}
                      {["OUT_FOR_DELIVERY", "ARRIVED"].includes(order.status) && (
                        <button
                          type="button"
                          disabled={isUpdating === order.id}
                          onClick={() => handleUpdateStatus(order.id, "DELIVERED", { adminOverride: true })}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold hover:bg-emerald-700 cursor-pointer"
                        >
                          Mark Delivered
                        </button>
                      )}
                      {(order.status === "CANCELLED" || order.status === "DELIVERY_FAILED") && (
                        <button
                          type="button"
                          onClick={() => handleDeleteRejectedOrder(order.id)}
                          className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[10px] font-bold hover:bg-red-700 cursor-pointer"
                        >
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredOrders.map((order) => {
            const isPending = order.status === "PENDING";
            const isCooking =
              order.status === "CONFIRMED" ||
              order.status === "PREPARING" ||
              order.status === "FOOD_READY";
            const isOut =
              order.status === "OUT_FOR_DELIVERY" || order.status === "ARRIVED";
            const isCompleted = order.status === "DELIVERED";

            return (
              <div
                key={order.id}
                className={`bg-white rounded-3xl p-5 border shadow-xs flex flex-col justify-between space-y-4 transition ${
                  isPending
                    ? "border-red-400 ring-2 ring-red-400/20 bg-red-50/20"
                    : isCooking
                    ? "border-amber-300 bg-amber-50/10"
                    : isOut
                    ? "border-blue-300 bg-blue-50/10"
                    : "border-[#EADBCE]"
                }`}
              >
                {/* Order Top Bar */}
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-[#F4EFE6]">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-stone-400 block tracking-wider">
                        #{order.orderNumber}
                      </span>
                      <span className="text-sm font-black text-[#2B070E] font-display">
                        {order.customerName}
                      </span>
                    </div>

                    <div className="flex items-center space-x-1.5">
                      <span
                        className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full ${
                          order.orderType === "DELIVERY"
                            ? "bg-[#580D1A]/10 text-[#580D1A]"
                            : "bg-emerald-50 text-emerald-800"
                        }`}
                      >
                        {order.orderType === "DELIVERY" ? "Delivery 7km" : "Takeaway"}
                      </span>
                      <button
                        onClick={() => handlePrintKOT(order)}
                        className="p-1.5 rounded-lg text-stone-500 hover:text-[#580D1A] hover:bg-[#FAF7F2] transition"
                        title="Print Kitchen Ticket (KOT)"
                      >
                        <Printer className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Customer Contact & Destination */}
                  <div className="pt-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <a
                        href={`tel:${order.customerPhone}`}
                        className="font-bold text-[#580D1A] flex items-center space-x-1 hover:underline"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>{order.customerPhone}</span>
                      </a>

                      <a
                        href={`https://wa.me/91${order.customerPhone}?text=${encodeURIComponent(
                          `Hello ${order.customerName}, regarding your Upahar order #${order.orderNumber}...`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-emerald-700 font-bold flex items-center space-x-1 hover:underline text-[11px]"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </a>
                    </div>

                    {order.deliveryAddress && (
                      <div className="p-2.5 rounded-xl bg-[#FAF7F2] border border-[#EADBCE] text-[11px] text-stone-700">
                        <div className="flex items-start space-x-1 font-semibold text-[#2B070E]">
                          <MapPin className="w-3.5 h-3.5 text-[#580D1A] flex-shrink-0 mt-0.5" />
                          <span className="line-clamp-2">
                            {order.deliveryAddress}
                          </span>
                        </div>
                        {order.landmark && (
                          <div className="pl-4 text-stone-500 text-[10px] italic mt-0.5">
                            Landmark: {order.landmark}
                          </div>
                        )}
                        {order.distanceKm && (
                          <div className="pl-4 text-stone-400 text-[10px] mt-0.5">
                            Distance: ~{order.distanceKm} km from Upahar
                          </div>
                        )}
                      </div>
                    )}

                    {/* Items List */}
                    <div className="pt-2 border-t border-[#F4EFE6] space-y-1.5">
                      <span className="text-[10px] font-extrabold text-[#74171E] uppercase tracking-wider block">
                        Ordered Dishes ({order.items.length})
                      </span>
                      {order.items.map((it) => (
                        <div
                          key={it.id}
                          className="flex justify-between items-center text-xs"
                        >
                          <span className="font-bold text-[#2B070E]">
                            <span className="text-[#580D1A] mr-1.5 font-black">
                              {it.quantity}x
                            </span>
                            {it.name}
                          </span>
                          <span className="text-stone-500 font-semibold">
                            ₹{it.price * it.quantity}
                          </span>
                        </div>
                      ))}
                    </div>

                    {order.specialInstructions && (
                      <div className="p-2 rounded-lg bg-amber-50/80 border border-amber-200 text-[11px] text-amber-900 font-medium">
                        <strong>Kitchen Note:</strong> {order.specialInstructions}
                      </div>
                    )}

                    <div className="pt-2 border-t border-[#F4EFE6] space-y-2 text-xs">
                      <div className="flex justify-between items-start">
                        <div>
                          <span className="font-bold text-stone-600 block">
                            Total ({order.paymentMethod.replace(/_/g, " ")} • {order.paymentStatus}):
                          </span>
                          {(order.discountAmount || 0) > 0 && (
                            <span className="text-[10px] text-emerald-700 font-bold block">
                              Coupon {order.couponCode}: -₹{order.discountAmount}
                            </span>
                          )}
                          {order.upiTransactionId && (
                            <span className="text-[10px] text-[#002970] font-mono font-bold block">
                              UPI Ref: {order.upiTransactionId}
                            </span>
                          )}
                          {order.deliveryOtp && order.orderType === "DELIVERY" && (
                            <span className="text-[10px] text-amber-800 font-mono font-bold block">
                              Delivery OTP: <strong>{order.deliveryOtp}</strong>
                            </span>
                          )}
                          {(() => {
                            const assignedAgent = order.deliveryAgent || agents.find((ag) => ag.id === order.deliveryAgentId);
                            if (!assignedAgent) return null;
                            return (
                              <span className="text-[10px] text-emerald-800 font-bold block bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 mt-0.5">
                                🛵 Rider: <strong>{assignedAgent.name}</strong> ({assignedAgent.vehicleNumber})
                              </span>
                            );
                          })()}
                        </div>
                        <div className="text-right">
                          <span className="text-sm font-black text-[#580D1A] font-display block">
                            ₹{order.totalAmount}
                          </span>
                          <span className="text-[10px] font-bold text-amber-800 block">
                            15%: ₹{(Number(order.totalAmount || 0) * 0.15).toFixed(2)}
                          </span>
                          <span className="text-[10px] font-bold text-emerald-800 block">
                            85%: ₹{(Number(order.totalAmount || 0) * 0.85).toFixed(2)}
                          </span>
                        </div>
                      </div>

                      {/* Verify Paytm QR / UPI Payment */}
                      {order.paymentStatus === "VERIFICATION_PENDING" && (
                        <button
                          type="button"
                          disabled={isUpdating === order.id}
                          onClick={() =>
                            handleUpdateStatus(order.id, undefined, {
                              paymentStatus: "PAID",
                              paymentConfirmedBy: "ADMIN",
                            })
                          }
                          className="w-full py-1.5 rounded-xl bg-[#002970] text-white text-[11px] font-black flex items-center justify-center space-x-1"
                        >
                          <QrCode className="w-3.5 h-3.5 text-[#00BAF2]" />
                          <span>Verify Paytm UPI Paid (Ref: {order.upiTransactionId})</span>
                        </button>
                      )}

                      {/* Assign Registered Rider Dropdown */}
                      {order.orderType === "DELIVERY" && order.status !== "CANCELLED" && agents.length > 0 && (
                        <div className="pt-1">
                          {(() => {
                            const assignedAgent = order.deliveryAgent || agents.find((ag) => ag.id === order.deliveryAgentId);
                            return (
                              <div>
                                <label className="text-[10px] font-bold text-stone-500 block mb-0.5">
                                  {assignedAgent ? `Assigned Rider: ${assignedAgent.name}` : "Assign Delivery Rider:"}
                                </label>
                                <select
                                  value={order.deliveryAgentId || ""}
                                  disabled={isUpdating === order.id}
                                  onChange={(e) => {
                                    handleUpdateStatus(order.id, undefined, {
                                      deliveryAgentId: e.target.value || null,
                                    });
                                  }}
                                  className="w-full text-[11px] px-2.5 py-1.5 rounded-xl border border-[#EADBCE] bg-[#FAF7F2] font-semibold text-stone-700 focus:outline-none focus:ring-1 focus:ring-[#580D1A]"
                                >
                                  <option value="">
                                    {assignedAgent ? `-- Unassign Rider (${assignedAgent.name}) --` : "-- Assign Rider Manually --"}
                                  </option>
                                  {agents.map((ag) => (
                                    <option key={ag.id} value={ag.id}>
                                      {ag.name} ({ag.vehicleNumber}) {ag.id === order.deliveryAgentId ? "✓ Current" : ""}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            );
                          })()}
                        </div>
                      )}

                      {order.rating && (
                        <div className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-center justify-between">
                          <span className="flex items-center space-x-1 font-bold">
                            <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                            <span>Customer Rated: {order.rating}/5</span>
                          </span>
                          {order.reviewComment && (
                            <span className="truncate max-w-[140px] italic text-[10px]">
                              &ldquo;{order.reviewComment}&rdquo;
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Staff Action Buttons */}
                <div className="pt-3 border-t border-[#F4EFE6] space-y-2">
                  {isPending && (
                    <div className="space-y-2">
                      <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider block">
                        Accept Order with Cooking Time:
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          disabled={isUpdating === order.id}
                          onClick={() =>
                            handleUpdateStatus(order.id, "PREPARING", {
                              estimatedTime: "15-20 mins",
                            })
                          }
                          className="py-1.5 rounded-xl text-xs font-bold bg-[#EBF3E8] text-[#2D5A27] hover:bg-[#2D5A27] hover:text-white transition"
                        >
                          15 Mins
                        </button>
                        <button
                          disabled={isUpdating === order.id}
                          onClick={() =>
                            handleUpdateStatus(order.id, "PREPARING", {
                              estimatedTime: "25-30 mins",
                            })
                          }
                          className="py-1.5 rounded-xl text-xs font-bold bg-[#EBF3E8] text-[#2D5A27] hover:bg-[#2D5A27] hover:text-white transition"
                        >
                          25 Mins
                        </button>
                        <button
                          disabled={isUpdating === order.id}
                          onClick={() =>
                            handleUpdateStatus(order.id, "PREPARING", {
                              estimatedTime: "35-40 mins",
                            })
                          }
                          className="py-1.5 rounded-xl text-xs font-bold bg-[#EBF3E8] text-[#2D5A27] hover:bg-[#2D5A27] hover:text-white transition"
                        >
                          35 Mins
                        </button>
                      </div>

                      <button
                        disabled={isUpdating === order.id}
                        onClick={() => setRejectModalOrder(order)}
                        className="w-full py-1.5 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 transition border border-red-200"
                      >
                        Reject Order
                      </button>
                    </div>
                  )}

                  {isCooking && (
                    <div className="space-y-2">
                      {order.orderType === "DELIVERY" ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={isUpdating === order.id}
                            onClick={() =>
                              handleUpdateStatus(order.id, "OUT_FOR_DELIVERY")
                            }
                            className="btn-maroon-gold py-2.5 rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 cursor-pointer"
                          >
                            <Bike className="w-3.5 h-3.5 text-[#DFC17B]" />
                            <span>Send Out for Delivery</span>
                          </button>
                          <button
                            type="button"
                            disabled={isUpdating === order.id}
                            onClick={() =>
                              handleUpdateStatus(order.id, "DELIVERED", { adminOverride: true })
                            }
                            className="py-2.5 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition flex items-center justify-center space-x-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Mark Delivered</span>
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isUpdating === order.id}
                          onClick={() =>
                            handleUpdateStatus(order.id, "DELIVERED", { adminOverride: true })
                          }
                          className="w-full py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition flex items-center justify-center space-x-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Handed Over & Completed</span>
                        </button>
                      )}
                    </div>
                  )}

                  {isOut && (
                    <button
                      disabled={isUpdating === order.id}
                      onClick={() =>
                        handleUpdateStatus(order.id, "DELIVERED", { adminOverride: true })
                      }
                      className="w-full py-2.5 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white transition flex items-center justify-center space-x-1.5 shadow-sm"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Mark Delivered & Completed</span>
                    </button>
                  )}

                  {isCompleted && (
                    <div className="text-center text-xs font-bold text-emerald-700 bg-emerald-50 py-1.5 rounded-xl flex items-center justify-center space-x-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Order Completed</span>
                    </div>
                  )}

                  {(order.status === "CANCELLED" || order.status === "DELIVERY_FAILED") && (
                    <button
                      type="button"
                      onClick={() => handleDeleteRejectedOrder(order.id)}
                      className="w-full py-2 rounded-xl text-xs font-bold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 transition flex items-center justify-center space-x-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Rejected Order</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Reject Modal */}
      {rejectModalOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 border border-[#EADBCE] shadow-2xl">
            <h3 className="text-base font-bold text-[#2B070E]">
              Reject Order #{rejectModalOrder.orderNumber}
            </h3>
            <p className="text-xs text-stone-500">
              Please specify the reason (this will be shown to the customer):
            </p>

            <select
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full text-xs p-3 rounded-xl border border-[#EADBCE] bg-[#FAF7F2] font-semibold text-stone-800"
            >
              <option value="Kitchen is experiencing extreme peak rush">
                Kitchen is experiencing peak rush
              </option>
              <option value="Some ordered items are currently sold out">
                Some ordered items are currently sold out
              </option>
              <option value="Delivery address is outside our 7km service boundary">
                Outside 7km Tagarapuvalasa boundary
              </option>
              <option value="Store closing / tiffin hours ended">
                Store closing / session ended
              </option>
            </select>

            <div className="flex justify-end space-x-2 pt-2">
              <button
                onClick={() => setRejectModalOrder(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-stone-600 hover:bg-stone-100"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmReject}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white"
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

