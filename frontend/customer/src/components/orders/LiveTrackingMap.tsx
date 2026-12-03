"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  MapPin,
  Bike,
  Store,
  Compass,
  Navigation,
  Phone,
  MessageSquare,
  Crosshair,
  ShieldCheck,
  AlertCircle,
  ExternalLink,
  LocateFixed,
  Sparkles,
} from "lucide-react";
import "leaflet/dist/leaflet.css";
import { UPAHAR_COORDINATES, TAGARAPUVALASA_LOCALITIES, calculateDistanceKm } from "@/lib/delivery-zones";

export interface LiveTrackingMapProps {
  status: string;
  orderType: "DELIVERY" | "TAKEAWAY" | "DINE_IN";
  locality?: string | null;
  deliveryAddress?: string | null;
  customerLat?: number | null;
  customerLng?: number | null;
  riderLat?: number | null;
  riderLng?: number | null;
  riderHeading?: number | null;
  riderSpeed?: number | null;
  riderAccuracy?: number | null;
  riderLocationUpdatedAt?: string | Date | null;
  distanceKm?: number | null;
  riderName?: string | null;
  riderPhone?: string | null;
  riderVehicleNumber?: string | null;
  deliveryOtp?: string | null;
  orderNumber?: string | null;
  orderId?: string | null;
  estimatedTime?: string | null;
  onCustomerLocationUpdate?: (lat: number, lng: number) => Promise<void> | void;
}

export default function LiveTrackingMap({
  status,
  orderType,
  locality,
  deliveryAddress,
  customerLat,
  customerLng,
  riderLat,
  riderLng,
  riderHeading,
  riderLocationUpdatedAt,
  distanceKm,
  riderName,
  riderPhone,
  riderVehicleNumber,
  deliveryOtp,
  orderNumber,
  orderId,
  estimatedTime,
  onCustomerLocationUpdate,
}: LiveTrackingMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const routePolylineRef = useRef<any>(null);
  const kitchenMarkerRef = useRef<any>(null);
  const customerMarkerRef = useRef<any>(null);
  const riderMarkerRef = useRef<any>(null);

  const [mapLoaded, setMapLoaded] = useState(false);
  const [calibratingGps, setCalibratingGps] = useState(false);
  const [gpsCalibratedMsg, setGpsCalibratedMsg] = useState<string | null>(null);
  const [routeEtaMinutes, setRouteEtaMinutes] = useState<number | null>(null);
  const [routeDistKm, setRouteDistKm] = useState<number | null>(null);
  const prevRiderPosRef = useRef<[number, number] | null>(null);
  const animFrameRef = useRef<number | null>(null);

  // Origin (Upahar Restaurant in Sangivalasa, beside SBI, ANITS College Road)
  const originLat = UPAHAR_COORDINATES.lat;
  const originLng = UPAHAR_COORDINATES.lng;

  // Match destination from locality preset if coordinates are not directly stored
  const matchedLoc = TAGARAPUVALASA_LOCALITIES.find(
    (l) => l.name === locality || locality?.includes(l.area)
  );

  // Initial coordinates and distance calculation
  const initialDestLat = customerLat || matchedLoc?.lat || 17.933;
  const initialDestLng = customerLng || matchedLoc?.lng || 83.417;
  const initialDistance =
    distanceKm ||
    (customerLat && customerLng
      ? calculateDistanceKm(originLat, originLng, customerLat, customerLng)
      : matchedLoc?.distanceKm || 1.8);

  // Dynamic reactive state for customer destination and real-time distance
  const [liveDestLat, setLiveDestLat] = useState<number>(initialDestLat);
  const [liveDestLng, setLiveDestLng] = useState<number>(initialDestLng);
  const [liveDistanceKm, setLiveDistanceKm] = useState<number>(initialDistance);
  const [isGpsLocked, setIsGpsLocked] = useState<boolean>(Boolean(customerLat && customerLng));

  // Sync internal state if props change (e.g. through SSE updates)
  useEffect(() => {
    if (customerLat && customerLng) {
      setLiveDestLat(customerLat);
      setLiveDestLng(customerLng);
      setIsGpsLocked(true);
      const computed =
        distanceKm ||
        calculateDistanceKm(originLat, originLng, customerLat, customerLng);
      setLiveDistanceKm(computed);
    } else if (distanceKm) {
      setLiveDistanceKm(distanceKm);
    }
  }, [customerLat, customerLng, distanceKm, originLat, originLng]);

  // Determine actual live rider position (never fake or simulate in production)
  const hasLiveRiderGps = Boolean(riderLat && riderLng);
  const activeRiderLat = hasLiveRiderGps ? riderLat! : originLat;
  const activeRiderLng = hasLiveRiderGps ? riderLng! : originLng;
  const isGpsStale =
    hasLiveRiderGps &&
    riderLocationUpdatedAt &&
    Date.now() - new Date(riderLocationUpdatedAt).getTime() > 30_000;

  // Handle Customer Live Location Calibration (Both ends live tracking)
  const handleCalibrateCustomerLocation = useCallback(
    (silent: boolean = false) => {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        if (!silent) alert("Geolocation is not supported by your browser.");
        return;
      }

      setCalibratingGps(true);
      setGpsCalibratedMsg(null);

      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const { latitude, longitude } = pos.coords;
          const newDist = calculateDistanceKm(
            originLat,
            originLng,
            latitude,
            longitude
          );

          // Update local reactive state immediately
          setLiveDestLat(latitude);
          setLiveDestLng(longitude);
          setLiveDistanceKm(newDist);
          setIsGpsLocked(true);
          setCalibratingGps(false);
          setGpsCalibratedMsg(`📍 Doorstep GPS locked! (~${newDist} km from Upahar)`);
          setTimeout(() => setGpsCalibratedMsg(null), 5000);

          // Update Leaflet marker and re-center map immediately if map is active
          if (customerMarkerRef.current) {
            customerMarkerRef.current.setLatLng([latitude, longitude]);
          }
          if (mapInstanceRef.current) {
            mapInstanceRef.current.panTo([latitude, longitude]);
          }

          // Propagate to parent handler or API directly
          if (onCustomerLocationUpdate) {
            try {
              await onCustomerLocationUpdate(latitude, longitude);
            } catch (err) {
              console.error("onCustomerLocationUpdate error:", err);
            }
          } else if (orderId) {
            fetch(`/api/orders/${orderId}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "UPDATE_CUSTOMER_LOCATION",
                customerLat: latitude,
                customerLng: longitude,
              }),
            }).catch(console.error);
          }
        },
        (err) => {
          setCalibratingGps(false);
          if (!silent) {
            alert(
              "Could not access GPS. Please allow location access in your browser to lock your doorstep position."
            );
          }
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
      );
    },
    [originLat, originLng, onCustomerLocationUpdate, orderId]
  );

  // Proactively query geolocation permission on mount if GPS not yet locked
  useEffect(() => {
    if (isGpsLocked || (customerLat && customerLng)) return;

    if (typeof navigator !== "undefined" && navigator.permissions) {
      navigator.permissions
        .query({ name: "geolocation" })
        .then((permissionStatus) => {
          if (permissionStatus.state === "granted") {
            handleCalibrateCustomerLocation(true);
          }
        })
        .catch(() => {});
    }
  }, [isGpsLocked, customerLat, customerLng, handleCalibrateCustomerLocation]);

  // Google Maps external turn-by-turn navigation URL
  const gmapsRouteUrl = `https://www.google.com/maps/dir/?api=1&origin=${originLat},${originLng}&destination=${liveDestLat},${liveDestLng}`;

  // Initialize and update Leaflet Interactive Map
  useEffect(() => {
    if (typeof window === "undefined" || !mapContainerRef.current) return;

    let isSubscribed = true;

    async function initMap() {
      const L = (await import("leaflet")).default;
      if (!isSubscribed || !mapContainerRef.current) return;

      if (!mapInstanceRef.current) {
        // Create Leaflet map instance
        const map = L.map(mapContainerRef.current, {
          center: [(originLat + liveDestLat) / 2, (originLng + liveDestLng) / 2],
          zoom: 14,
          zoomControl: false,
          attributionControl: false,
        });

        // Basemap Tiles:
        // Use CartoDB Voyager if an API key is provided, or fallback to clean, high-resolution OpenStreetMap tiles
        // (Carto basemaps requires API keys at carto.com/basemaps/apikey; without a key it prints an 'API KEY REQUIRED' watermark)
        const cartoApiKey = (process.env.NEXT_PUBLIC_CARTO_API_KEY || "").trim();
        const tileUrl = cartoApiKey
          ? `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(cartoApiKey)}`
          : "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

        L.tileLayer(tileUrl, {
          maxZoom: 19,
          subdomains: cartoApiKey ? "abcd" : "abc",
          attribution: cartoApiKey
            ? '&copy; <a href="https://carto.com/">CARTO</a>'
            : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        }).addTo(map);

        mapInstanceRef.current = map;
        setMapLoaded(true);
      }

      const map = mapInstanceRef.current;
      if (!map) return;

      // 1. Source Marker (Upahar Kitchen, Sangivalasa)
      const kitchenIcon = L.divIcon({
        className: "custom-leaflet-marker",
        html: `
          <div style="position: relative; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -100%);">
            <div style="background: rgba(255,255,255,0.95); backdrop-filter: blur(4px); border: 1px solid #10b981; padding: 2px 8px; border-radius: 9999px; font-size: 10px; font-weight: 800; color: #065f46; box-shadow: 0 4px 12px rgba(0,0,0,0.15); white-space: nowrap; margin-bottom: 4px;">
              🏪 UPAHAR Kitchen
            </div>
            <div style="width: 20px; height: 20px; border-radius: 9999px; background: #ffffff; border: 4px solid #10b981; box-shadow: 0 4px 10px rgba(16,185,129,0.4);"></div>
          </div>
        `,
        iconSize: [0, 0],
      });

      if (!kitchenMarkerRef.current) {
        kitchenMarkerRef.current = L.marker([originLat, originLng], {
          icon: kitchenIcon,
          zIndexOffset: 100,
        }).addTo(map);
      } else {
        kitchenMarkerRef.current.setLatLng([originLat, originLng]);
      }

      // 2. Destination Marker (Customer Location)
      const customerIcon = L.divIcon({
        className: "custom-leaflet-marker",
        html: `
          <div style="position: relative; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -100%);">
            <div style="background: rgba(255,255,255,0.95); backdrop-filter: blur(4px); border: 1px solid #ef4444; padding: 2px 8px; border-radius: 9999px; font-size: 10px; font-weight: 800; color: #991b1b; box-shadow: 0 4px 12px rgba(0,0,0,0.15); white-space: nowrap; margin-bottom: 4px; max-width: 150px; overflow: hidden; text-overflow: ellipsis;">
              📍 ${deliveryAddress || locality || "Delivery Doorstep"}
            </div>
            <div style="position: relative; width: 22px; height: 22px; border-radius: 9999px; background: #dc2626; border: 3px solid #ffffff; box-shadow: 0 4px 14px rgba(220,38,38,0.5); display: flex; align-items: center; justify-content: center;">
              <div style="width: 6px; height: 6px; border-radius: 9999px; background: #ffffff;"></div>
            </div>
          </div>
        `,
        iconSize: [0, 0],
      });

      if (!customerMarkerRef.current) {
        customerMarkerRef.current = L.marker([liveDestLat, liveDestLng], {
          icon: customerIcon,
          zIndexOffset: 150,
        }).addTo(map);
      } else {
        customerMarkerRef.current.setLatLng([liveDestLat, liveDestLng]);
      }

      // 3. Live Moving Delivery Rider Marker (only rendered when real GPS coordinates exist)
      const headingDeg = typeof riderHeading === "number" && !Number.isNaN(riderHeading) ? riderHeading : 0;
      const riderIcon = L.divIcon({
        className: "custom-leaflet-marker",
        html: `
          <div style="position: relative; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -50%);">
            <div style="background: #1e1b4b; color: #ffffff; padding: 2px 8px; border-radius: 9999px; font-size: 9px; font-weight: 800; box-shadow: 0 4px 12px rgba(0,0,0,0.25); white-space: nowrap; margin-bottom: 6px; border: 1px solid rgba(255,255,255,0.3); display: flex; align-items: center; gap: 4px;">
              <span style="display: inline-block; width: 6px; height: 6px; border-radius: 9999px; background: ${isGpsStale ? "#f59e0b" : "#22c55e"};"></span>
              <span>🛵 ${riderName || "Rider"} • ${isGpsStale ? "Last Seen" : "Live"}</span>
            </div>
            <div style="position: relative; width: 38px; height: 38px; display: flex; align-items: center; justify-content: center;">
              <div style="position: absolute; inset: -4px; border-radius: 9999px; background: rgba(59,130,246,0.35); animation: ping 1.5s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>
              <div style="position: relative; width: 34px; height: 34px; border-radius: 9999px; background: #ffffff; border: 2.5px solid #1e1b4b; box-shadow: 0 4px 15px rgba(0,0,0,0.3); display: flex; align-items: center; justify-content: center; transform: rotate(${headingDeg}deg); transition: transform 0.4s ease;">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1e1b4b" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="18.5" cy="17.5" r="3.5"/>
                  <circle cx="5.5" cy="17.5" r="3.5"/>
                  <circle cx="15" cy="5" r="1"/>
                  <path d="M12 17.5V14l-3-3 4-3 2 3h2"/>
                </svg>
              </div>
            </div>
          </div>
        `,
        iconSize: [0, 0],
      });

      if (hasLiveRiderGps) {
        if (!riderMarkerRef.current) {
          riderMarkerRef.current = L.marker([activeRiderLat, activeRiderLng], {
            icon: riderIcon,
            zIndexOffset: 300,
          }).addTo(map);
          prevRiderPosRef.current = [activeRiderLat, activeRiderLng];
        } else {
          riderMarkerRef.current.setIcon(riderIcon);
          const fromPos = prevRiderPosRef.current || [activeRiderLat, activeRiderLng];
          const toPos: [number, number] = [activeRiderLat, activeRiderLng];
          if (fromPos[0] !== toPos[0] || fromPos[1] !== toPos[1]) {
            if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
            const startTs = performance.now();
            const durationMs = 700;
            const animateMarker = (now: number) => {
              const t = Math.min(1, (now - startTs) / durationMs);
              const curLat = fromPos[0] + (toPos[0] - fromPos[0]) * t;
              const curLng = fromPos[1] + (toPos[1] - fromPos[1]) * t;
              riderMarkerRef.current?.setLatLng([curLat, curLng]);
              if (t < 1) {
                animFrameRef.current = requestAnimationFrame(animateMarker);
              } else {
                prevRiderPosRef.current = toPos;
              }
            };
            animFrameRef.current = requestAnimationFrame(animateMarker);
          }
        }
      } else if (riderMarkerRef.current) {
        map.removeLayer(riderMarkerRef.current);
        riderMarkerRef.current = null;
      }

      // 4. Road Route Polyline via backend cached /api/location/route
      const routeStartLat = hasLiveRiderGps ? activeRiderLat : originLat;
      const routeStartLng = hasLiveRiderGps ? activeRiderLng : originLng;
      const fetchDrivingRoute = async () => {
        try {
          const res = await fetch(
            `/api/location/route?originLat=${routeStartLat}&originLng=${routeStartLng}&destLat=${liveDestLat}&destLng=${liveDestLng}`
          );
          const data = await res.json();

          let polylineCoords: [number, number][] = [];
          if (Array.isArray(data.coordinates) && data.coordinates.length > 1) {
            polylineCoords = data.coordinates;
            if (data.etaMinutes) setRouteEtaMinutes(data.etaMinutes);
            if (data.distanceKm) setRouteDistKm(data.distanceKm);
          } else {
            polylineCoords = [
              [routeStartLat, routeStartLng],
              [liveDestLat, liveDestLng],
            ];
          }

          if (routePolylineRef.current) {
            routePolylineRef.current.setLatLngs(polylineCoords);
          } else {
            routePolylineRef.current = L.polyline(polylineCoords, {
              color: "#18181b",
              weight: 5,
              opacity: 0.9,
              lineCap: "round",
              lineJoin: "round",
            }).addTo(map);
          }

          const bounds = L.latLngBounds([
            [originLat, originLng],
            ...(hasLiveRiderGps ? ([[activeRiderLat, activeRiderLng]] as [number, number][]) : []),
            [liveDestLat, liveDestLng],
          ]);
          map.fitBounds(bounds, { padding: [50, 50], maxZoom: 16 });
        } catch {
          // Direct fallback line
          if (routePolylineRef.current) {
            map.removeLayer(routePolylineRef.current);
          }
          routePolylineRef.current = L.polyline(
            [
              [originLat, originLng],
              [activeRiderLat, activeRiderLng],
              [liveDestLat, liveDestLng],
            ],
            { color: "#18181b", weight: 5, opacity: 0.9 }
          ).addTo(map);
        }
      };

      fetchDrivingRoute();
    }

    initMap();

    return () => {
      isSubscribed = false;
    };
  }, [
    originLat,
    originLng,
    liveDestLat,
    liveDestLng,
    activeRiderLat,
    activeRiderLng,
    hasLiveRiderGps,
    riderHeading,
    isGpsStale,
    riderName,
    deliveryAddress,
    locality,
  ]);

  // Recenter map functions
  const handleRecenterRider = () => {
    if (!mapInstanceRef.current) return;
    mapInstanceRef.current.flyTo([activeRiderLat, activeRiderLng], 16, {
      duration: 1.2,
    });
  };

  const handleFitFullRoute = () => {
    if (!mapInstanceRef.current) return;
    const bounds = [
      [originLat, originLng],
      [activeRiderLat, activeRiderLng],
      [liveDestLat, liveDestLng],
    ];
    mapInstanceRef.current.fitBounds(bounds, { padding: [60, 60] });
  };

  // If Takeaway or Dine-in
  if (orderType !== "DELIVERY") {
    return (
      <div className="p-4 sm:p-5 rounded-3xl bg-brand-cream border border-brand-border flex items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center space-x-3">
          <div className="w-12 h-12 rounded-2xl bg-brand-700 text-[#DFC17B] flex items-center justify-center shadow-md">
            <Store className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs font-black text-brand-950 block">
              Self-Pickup Counter • Sangivalasa
            </span>
            <span className="text-[11px] text-stone-500">
              Beside SBI, ANITS College Road, Tagarapuvalasa
            </span>
          </div>
        </div>
        <a
          href="https://maps.app.goo.gl/6611R6FD1JZagSJt9"
          target="_blank"
          rel="noopener noreferrer"
          className="px-3.5 py-2 rounded-xl bg-brand-700 text-[#DFC17B] text-xs font-bold flex items-center space-x-1.5 shadow-sm"
        >
          <Compass className="w-4 h-4" />
          <span>Directions</span>
        </a>
      </div>
    );
  }

  const riderPhoneClean = riderPhone?.replace(/\D/g, "");
  const whatsappUrl = riderPhoneClean
    ? `https://wa.me/91${riderPhoneClean}?text=${encodeURIComponent(
        `Hi ${riderName || "Delivery Partner"}, I am waiting for my Upahar Order #${orderNumber || ""}.`
      )}`
    : null;

  return (
    <div className="relative w-full rounded-3xl overflow-hidden border border-stone-200 dark:border-stone-800 bg-white shadow-xl">
      {/* 1. Leaflet Interactive Map Canvas */}
      <div
        ref={mapContainerRef}
        className="w-full h-[400px] sm:h-[460px] bg-stone-100 z-0"
        style={{ minHeight: "380px" }}
      />

      {/* 2. Top Floating Live Status Strip */}
      <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between pointer-events-none gap-2">
        <div className="pointer-events-auto bg-white/95 dark:bg-stone-900/95 backdrop-blur-md px-3.5 py-2 rounded-2xl border border-stone-200 dark:border-stone-700 shadow-lg flex items-center gap-2 text-xs">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
          <span className="font-black text-stone-900 dark:text-white">
            {hasLiveRiderGps
              ? "Live GPS Broadcast Active"
              : status === "OUT_FOR_DELIVERY"
              ? "Rider En Route to Doorstep"
              : status === "ARRIVED"
              ? "Rider Arrived at Your Gate"
              : "Cooking & Packing at Kitchen"}
          </span>
          <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 dark:bg-emerald-950 px-2 py-0.5 rounded-full">
            ~{liveDistanceKm} km
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleRecenterRider}
            className="p-2.5 rounded-xl bg-white/95 dark:bg-stone-900/95 backdrop-blur-md border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:text-black dark:hover:text-white shadow-lg transition cursor-pointer"
            title="Recenter Map on Delivery Rider"
          >
            <Crosshair className="w-4 h-4 text-brand-700" />
          </button>
          <button
            type="button"
            onClick={handleFitFullRoute}
            className="p-2.5 rounded-xl bg-white/95 dark:bg-stone-900/95 backdrop-blur-md border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:text-black dark:hover:text-white shadow-lg transition cursor-pointer"
            title="Fit Full Route"
          >
            <Compass className="w-4 h-4 text-emerald-600" />
          </button>
        </div>
      </div>

      {/* Doorstep GPS Calibration Banner (If high-accuracy GPS is not yet locked) */}
      {!isGpsLocked && (
        <div className="absolute top-14 left-3 right-3 z-10 bg-amber-500/95 dark:bg-amber-600/95 text-stone-950 font-bold p-2.5 sm:p-3 rounded-2xl shadow-xl flex items-center justify-between gap-2.5 text-xs backdrop-blur-md border border-amber-300 animate-in fade-in">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-stone-950 shrink-0" />
            <div className="truncate">
              <span className="font-extrabold block text-[11px] sm:text-xs">
                Approximate Area Shown (~{liveDistanceKm} km)
              </span>
              <span className="text-[10px] sm:text-[11px] font-medium opacity-90 truncate block">
                Lock your live doorstep GPS for meter-accurate tracking & ETA
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleCalibrateCustomerLocation(false)}
            disabled={calibratingGps}
            className="px-2.5 py-1.5 rounded-xl bg-stone-950 text-amber-300 hover:bg-stone-900 text-[10px] sm:text-[11px] font-black shrink-0 shadow-md transition cursor-pointer flex items-center gap-1 disabled:opacity-50"
          >
            <LocateFixed className={`w-3.5 h-3.5 ${calibratingGps ? "animate-spin" : ""}`} />
            <span>{calibratingGps ? "Calibrating..." : "📍 Lock GPS"}</span>
          </button>
        </div>
      )}

      {/* GPS Calibrated Toast */}
      {gpsCalibratedMsg && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 bg-emerald-600 text-white text-xs font-bold px-4 py-2 rounded-full shadow-xl animate-in fade-in flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-yellow-300" />
          <span>{gpsCalibratedMsg}</span>
        </div>
      )}

      {/* 3. Rapido / Uber Style Floating Bottom Card */}
      <div className="relative z-10 bg-white/95 dark:bg-stone-900/95 backdrop-blur-xl border-t border-stone-200/80 dark:border-stone-800 p-4 sm:p-5 space-y-3.5 shadow-2xl">
        {/* Top Floating Row: Vehicle & ETA */}
        <div className="flex items-center justify-between pb-3 border-b border-stone-200/60 dark:border-stone-800">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#A0CB2A] via-[#65B741] to-[#2E8B57] text-white flex items-center justify-center shadow-md">
              <Bike className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-black text-stone-900 dark:text-white uppercase tracking-wider">
                  Express Bike Delivery
                </span>
                <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300">
                  FASTEST
                </span>
              </div>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                {status === "ARRIVED"
                  ? "🎉 Rider has arrived! Please collect your food."
                  : status === "OUT_FOR_DELIVERY"
                  ? hasLiveRiderGps
                    ? isGpsStale
                      ? `GPS signal delayed • Last updated ${new Date(riderLocationUpdatedAt!).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
                      : `~${routeEtaMinutes ?? estimatedTime ?? "10-15"} mins (${routeDistKm ?? liveDistanceKm} km) away • Live GPS`
                    : "Waiting for rider's live GPS signal..."
                  : "Kitchen is preparing fresh food • Rider ready for pickup"}
              </p>
            </div>
          </div>

          <div className="text-right shrink-0">
            <span className="text-xs font-black text-brand-950 dark:text-white block">
              ~{liveDistanceKm} km
            </span>
            <span className="text-[10px] text-emerald-600 font-bold block">Direct Route</span>
          </div>
        </div>

        {/* Middle Row: Delivery Partner Info + Direct Contacts */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-stone-100 dark:bg-stone-800 border-2 border-stone-200 dark:border-stone-700 flex items-center justify-center text-stone-700 dark:text-stone-300 font-black text-base shadow-xs">
              {riderName ? riderName.charAt(0).toUpperCase() : "R"}
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-black text-stone-900 dark:text-white">
                  {riderName || "Rider Allocation in Progress"}
                </span>
                <span className="text-[10px] text-amber-500 font-black">★ 4.9</span>
              </div>
              <span className="text-[11px] font-mono text-stone-500 dark:text-stone-400 block mt-0.5">
                {riderVehicleNumber || "Tagarapuvalasa 7km Fleet"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {riderPhoneClean && (
              <>
                <a
                  href={`tel:${riderPhoneClean}`}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Call Rider</span>
                </a>

                {whatsappUrl && (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 rounded-xl bg-[#25D366] hover:bg-[#20bd5a] text-white shadow-sm transition"
                    title="Chat on WhatsApp"
                  >
                    <MessageSquare className="w-4 h-4" />
                  </a>
                )}
              </>
            )}

            <a
              href={gmapsRouteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 text-xs font-bold flex items-center gap-1.5 transition"
              title="Open turn-by-turn navigation in Google Maps"
            >
              <Navigation className="w-3.5 h-3.5 text-blue-600" />
              <span className="hidden sm:inline">Google Maps</span>
            </a>
          </div>
        </div>

        {/* High-Visibility Delivery OTP Box (Crucial for Handover Security) */}
        {deliveryOtp && (
          <div className="p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/10 via-amber-400/5 to-rose-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500 text-stone-900 flex items-center justify-center shadow-xs shrink-0 font-black">
                <ShieldCheck className="w-5 h-5 text-white" />
              </div>
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-amber-900 dark:text-amber-300 block">
                  Delivery Verification Code
                </span>
                <p className="text-[11px] text-stone-600 dark:text-stone-400">
                  Give this 4-digit OTP to the rider only after receiving food
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xl sm:text-2xl font-black font-mono tracking-[0.25em] bg-white dark:bg-stone-900 px-3.5 py-1.5 rounded-xl border border-amber-400 text-brand-900 dark:text-amber-300 shadow-xs">
                {deliveryOtp}
              </span>
            </div>
          </div>
        )}

        {/* Both Ends Live Location Action: Customer Calibrate Doorstep GPS */}
        <div className="flex items-center justify-between pt-1 text-xs">
          <button
            type="button"
            onClick={() => handleCalibrateCustomerLocation(false)}
            disabled={calibratingGps}
            className="inline-flex items-center gap-1.5 text-[11px] font-bold text-brand-700 hover:text-brand-900 dark:text-amber-400 hover:underline cursor-pointer disabled:opacity-50"
          >
            <LocateFixed className={`w-3.5 h-3.5 ${calibratingGps ? "animate-spin" : ""}`} />
            <span>
              {calibratingGps
                ? "Calibrating your live phone GPS..."
                : "📍 Calibrate to My Exact Doorstep GPS"}
            </span>
          </button>

          <span className="text-[10px] text-stone-400 font-medium">
            Source: UPAHAR Kitchen (1-1 Sangivalasa)
          </span>
        </div>
      </div>
    </div>
  );
}
