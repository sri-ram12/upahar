"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Navigation,
  Crosshair,
  ExternalLink,
  Maximize2,
  Minimize2,
  Wifi,
  WifiOff,
  Compass,
  MapPin,
} from "lucide-react";
import "leaflet/dist/leaflet.css";

interface NavStep {
  instruction: string;
  roadName: string;
  distanceMeters: number;
  durationSeconds: number;
}

interface RiderNavigationMapProps {
  riderLat: number | null;
  riderLng: number | null;
  riderHeading?: number | null;
  riderAccuracy?: number | null;
  destLat: number;
  destLng: number;
  destLabel: string;
  stageLabel: string;
  isOffline?: boolean;
  onRecalculate?: () => void;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function RiderNavigationMap({
  riderLat,
  riderLng,
  riderHeading,
  riderAccuracy,
  destLat,
  destLng,
  destLabel,
  stageLabel,
  isOffline = false,
}: RiderNavigationMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const riderMarkerRef = useRef<any>(null);
  const destMarkerRef = useRef<any>(null);
  const routeLineRef = useRef<any>(null);
  const lastRoutedOriginRef = useRef<{ lat: number; lng: number } | null>(null);

  const [fullScreen, setFullScreen] = useState(false);
  const [routeInfo, setRouteInfo] = useState<{
    distanceKm: number | null;
    etaMinutes: number | null;
    steps: NavStep[];
  }>({ distanceKm: null, etaMinutes: null, steps: [] });

  const activeOriginLat = riderLat ?? 17.9254;
  const activeOriginLng = riderLng ?? 83.4246;

  // Fetch road route & turn-by-turn steps (recalculates on >50m movement or destination change)
  useEffect(() => {
    let active = true;
    const prev = lastRoutedOriginRef.current;
    const movedMeters = prev
      ? haversineMeters(prev.lat, prev.lng, activeOriginLat, activeOriginLng)
      : Infinity;

    if (movedMeters < 50 && routeInfo.steps.length > 0) return;

    async function loadRoute() {
      try {
        const res = await fetch(
          `/api/location/route?originLat=${activeOriginLat}&originLng=${activeOriginLng}&destLat=${destLat}&destLng=${destLng}`
        );
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;

        lastRoutedOriginRef.current = { lat: activeOriginLat, lng: activeOriginLng };
        setRouteInfo({
          distanceKm: data.distanceKm ?? null,
          etaMinutes: data.etaMinutes ?? null,
          steps: Array.isArray(data.steps) ? data.steps : [],
        });

        if (mapRef.current && Array.isArray(data.coordinates) && data.coordinates.length > 1) {
          const L = (await import("leaflet")).default;
          if (routeLineRef.current) {
            routeLineRef.current.setLatLngs(data.coordinates);
          } else {
            routeLineRef.current = L.polyline(data.coordinates, {
              color: "#2563eb",
              weight: 5,
              opacity: 0.9,
            }).addTo(mapRef.current);
          }
        }
      } catch {
        // Keep previous route on transient network loss
      }
    }

    loadRoute();
    return () => {
      active = false;
    };
  }, [activeOriginLat, activeOriginLng, destLat, destLng]);

  // Initialize & update Leaflet map + heading-rotated rider marker
  useEffect(() => {
    if (typeof window === "undefined" || !containerRef.current) return;
    let active = true;

    async function renderMap() {
      const L = (await import("leaflet")).default;
      if (!active || !containerRef.current) return;

      if (!mapRef.current) {
        const map = L.map(containerRef.current, {
          center: [activeOriginLat, activeOriginLng],
          zoom: 16,
          zoomControl: false,
          attributionControl: false,
        });

        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19 }).addTo(map);
        mapRef.current = map;
      }

      const map = mapRef.current;

      const destIcon = L.divIcon({
        className: "rider-nav-dest",
        html: `
          <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
            <div style="background:#dc2626;color:#fff;padding:2px 8px;border-radius:9999px;font-size:10px;font-weight:800;white-space:nowrap;margin-bottom:3px;box-shadow:0 4px 10px rgba(0,0,0,0.25);max-width:160px;overflow:hidden;text-overflow:ellipsis;">
              📍 ${destLabel}
            </div>
            <div style="width:20px;height:20px;border-radius:9999px;background:#dc2626;border:3px solid #fff;box-shadow:0 4px 12px rgba(220,38,38,0.5);"></div>
          </div>
        `,
        iconSize: [0, 0],
      });

      if (!destMarkerRef.current) {
        destMarkerRef.current = L.marker([destLat, destLng], { icon: destIcon }).addTo(map);
      } else {
        destMarkerRef.current.setLatLng([destLat, destLng]).setIcon(destIcon);
      }

      const headingDeg = typeof riderHeading === "number" && !Number.isNaN(riderHeading) ? riderHeading : 0;
      const riderIcon = L.divIcon({
        className: "rider-nav-vehicle",
        html: `
          <div style="transform:translate(-50%,-50%) rotate(${headingDeg}deg);transition:transform 0.4s ease;">
            <div style="width:36px;height:36px;border-radius:9999px;background:#1e3a8a;border:3px solid #fff;box-shadow:0 4px 14px rgba(30,58,138,0.6);display:flex;align-items:center;justify-content:center;color:#fff;font-size:16px;">
              ▲
            </div>
          </div>
        `,
        iconSize: [0, 0],
      });

      if (!riderMarkerRef.current) {
        riderMarkerRef.current = L.marker([activeOriginLat, activeOriginLng], {
          icon: riderIcon,
          zIndexOffset: 500,
        }).addTo(map);
        const bounds = L.latLngBounds([
          [activeOriginLat, activeOriginLng],
          [destLat, destLng],
        ]);
        map.fitBounds(bounds, { padding: [45, 45], maxZoom: 16 });
      } else {
        riderMarkerRef.current.setLatLng([activeOriginLat, activeOriginLng]).setIcon(riderIcon);
      }
    }

    renderMap();
    return () => {
      active = false;
    };
  }, [activeOriginLat, activeOriginLng, destLat, destLng, destLabel, riderHeading]);

  useEffect(() => {
    if (mapRef.current) {
      setTimeout(() => mapRef.current?.invalidateSize(), 150);
    }
  }, [fullScreen]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        riderMarkerRef.current = null;
        destMarkerRef.current = null;
        routeLineRef.current = null;
      }
    };
  }, []);

  const handleRecenter = async () => {
    if (!mapRef.current) return;
    const L = (await import("leaflet")).default;
    const bounds = L.latLngBounds([
      [activeOriginLat, activeOriginLng],
      [destLat, destLng],
    ]);
    mapRef.current.fitBounds(bounds, { padding: [45, 45], maxZoom: 17 });
  };

  const nextStep = routeInfo.steps[0];
  const gmapsNavUrl = `https://www.google.com/maps/dir/?api=1&destination=${destLat},${destLng}&travelmode=driving`;

  return (
    <div
      className={`${
        fullScreen
          ? "fixed inset-0 z-50 bg-stone-950 flex flex-col"
          : "rounded-2xl overflow-hidden border border-stone-200 bg-white shadow-sm"
      }`}
    >
      {/* Top Turn-by-Turn & Signal Bar */}
      <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-sky-300">
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span>{stageLabel}</span>
            {riderAccuracy !== null && riderAccuracy !== undefined && (
              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-emerald-300">
                GPS ±{Math.round(riderAccuracy)}m
              </span>
            )}
            {isOffline ? (
              <span className="inline-flex items-center gap-1 text-red-400">
                <WifiOff className="w-3 h-3" /> Offline
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <Wifi className="w-3 h-3" /> Live
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm font-black truncate mt-0.5">
            {nextStep ? nextStep.instruction : `Navigate to ${destLabel}`}
          </p>
        </div>

        <div className="text-right shrink-0">
          <div className="text-sm font-black text-amber-300">
            {routeInfo.etaMinutes ? `${routeInfo.etaMinutes} min` : "-- min"}
          </div>
          <div className="text-[10px] text-slate-300 font-semibold">
            {routeInfo.distanceKm !== null ? `${routeInfo.distanceKm} km` : ""}
          </div>
        </div>
      </div>

      {/* Map Canvas */}
      <div className={`relative w-full ${fullScreen ? "flex-1" : "h-64"} bg-stone-200`}>
        <div ref={containerRef} className="w-full h-full z-0" />

        {/* Map Controls */}
        <div className="absolute top-3 right-3 z-[400] flex flex-col gap-2">
          <button
            type="button"
            onClick={() => setFullScreen((v) => !v)}
            className="p-2 rounded-xl bg-white/95 text-slate-900 shadow-md border border-stone-200 hover:bg-stone-50 cursor-pointer"
            title={fullScreen ? "Exit Full-Screen" : "Full-Screen Navigation"}
          >
            {fullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={handleRecenter}
            className="p-2 rounded-xl bg-white/95 text-slate-900 shadow-md border border-stone-200 hover:bg-stone-50 cursor-pointer"
            title="Recenter Route"
          >
            <Crosshair className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Bottom Action Bar */}
      <div className="bg-white px-4 py-2.5 border-t border-stone-200 flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 text-stone-600 truncate">
          <MapPin className="w-3.5 h-3.5 text-red-600 shrink-0" />
          <span className="font-mono text-[11px] truncate">
            {destLat.toFixed(5)}, {destLng.toFixed(5)}
          </span>
        </div>
        <a
          href={gmapsNavUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] flex items-center gap-1.5 shrink-0"
        >
          <Navigation className="w-3.5 h-3.5" />
          <span>Google Maps</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}
