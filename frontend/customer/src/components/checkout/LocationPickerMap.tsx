"use client";

import React, { useEffect, useRef, useState } from "react";
import { MapPin, Search, Crosshair, Loader2 } from "lucide-react";
import "leaflet/dist/leaflet.css";
import { UPAHAR_COORDINATES } from "@/lib/delivery-zones";

interface LocationPickerMapProps {
  lat: number;
  lng: number;
  onChange: (coords: { lat: number; lng: number; address?: string }) => void;
}

interface SearchResult {
  displayName: string;
  lat: number;
  lng: number;
}

export default function LocationPickerMap({ lat, lng, onChange }: LocationPickerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const markerRef = useRef<any>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [readableAddress, setReadableAddress] = useState<string>("");

  const reverseGeocode = async (targetLat: number, targetLng: number) => {
    setReverseLoading(true);
    try {
      const res = await fetch(`/api/location/geocode?lat=${targetLat}&lng=${targetLng}`);
      if (res.ok) {
        const data = await res.json();
        if (data.address) {
          setReadableAddress(data.address);
          onChange({ lat: targetLat, lng: targetLng, address: data.address });
          return;
        }
      }
    } catch {
      // Non-fatal: keep selected coordinates even if reverse geocode fails
    } finally {
      setReverseLoading(false);
    }
    onChange({ lat: targetLat, lng: targetLng });
  };

  useEffect(() => {
    if (typeof window === "undefined" || !containerRef.current) return;
    let active = true;

    async function init() {
      const L = (await import("leaflet")).default;
      if (!active || !containerRef.current) return;

      if (!mapRef.current) {
        const map = L.map(containerRef.current, {
          center: [lat || UPAHAR_COORDINATES.lat, lng || UPAHAR_COORDINATES.lng],
          zoom: 16,
          zoomControl: true,
          attributionControl: false,
        });

        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
        }).addTo(map);

        const pinIcon = L.divIcon({
          className: "custom-pin-picker",
          html: `
            <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
              <div style="background:#580D1A;color:#DFC17B;padding:2px 8px;border-radius:9999px;font-size:10px;font-weight:800;white-space:nowrap;box-shadow:0 4px 10px rgba(0,0,0,0.25);margin-bottom:3px;">
                Drag Pin to Doorstep
              </div>
              <div style="width:24px;height:24px;border-radius:9999px;background:#dc2626;border:3px solid #fff;box-shadow:0 4px 12px rgba(220,38,38,0.5);"></div>
            </div>
          `,
          iconSize: [0, 0],
        });

        const marker = L.marker([lat || UPAHAR_COORDINATES.lat, lng || UPAHAR_COORDINATES.lng], {
          icon: pinIcon,
          draggable: true,
        }).addTo(map);

        marker.on("dragend", () => {
          const pos = marker.getLatLng();
          reverseGeocode(pos.lat, pos.lng);
        });

        map.on("click", (e: any) => {
          const { lat: clickLat, lng: clickLng } = e.latlng;
          marker.setLatLng([clickLat, clickLng]);
          reverseGeocode(clickLat, clickLng);
        });

        mapRef.current = map;
        markerRef.current = marker;
      } else {
        markerRef.current?.setLatLng([lat, lng]);
        mapRef.current.panTo([lat, lng], { animate: true });
      }
    }

    init();
    return () => {
      active = false;
    };
  }, [lat, lng]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
      }
    };
  }, []);

  const handleSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    try {
      const res = await fetch(`/api/location/geocode?q=${encodeURIComponent(q)}`);
      if (res.ok) {
        const data = await res.json();
        setResults(Array.isArray(data.results) ? data.results : []);
      }
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-2.5">
      {/* Address Search Bar */}
      <div className="relative flex gap-2">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleSearch();
              }
            }}
            placeholder="Search street, hostel, apartment or landmark..."
            className="w-full text-xs pl-8 pr-3 py-2 rounded-xl border border-brand-border bg-brand-cream text-stone-800 focus:outline-none focus:ring-1 focus:ring-brand-700"
          />
        </div>
        <button
          type="button"
          onClick={handleSearch}
          disabled={searching}
          className="px-3 py-2 rounded-xl bg-brand-700 text-[#DFC17B] text-xs font-bold hover:bg-brand-800 transition cursor-pointer shrink-0"
        >
          {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Search"}
        </button>
      </div>

      {results.length > 0 && (
        <div className="bg-white border border-brand-border rounded-xl shadow-md divide-y divide-stone-100 max-h-40 overflow-y-auto">
          {results.map((r, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                setResults([]);
                setReadableAddress(r.displayName);
                onChange({ lat: r.lat, lng: r.lng, address: r.displayName });
              }}
              className="w-full text-left px-3 py-2 text-[11px] hover:bg-brand-cream flex items-start gap-2 cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-brand-700 shrink-0 mt-0.5" />
              <span className="text-stone-700 line-clamp-2">{r.displayName}</span>
            </button>
          ))}
        </div>
      )}

      {/* Interactive Map */}
      <div className="relative w-full h-56 sm:h-64 rounded-2xl overflow-hidden border border-brand-border shadow-inner bg-stone-100">
        <div ref={containerRef} className="w-full h-full z-0" />
        <div className="absolute bottom-2 left-2 right-2 z-[400] bg-white/95 backdrop-blur-xs px-3 py-1.5 rounded-xl border border-stone-200 shadow-sm flex items-center justify-between gap-2 text-[10px]">
          <div className="truncate text-stone-700 font-semibold">
            {reverseLoading ? "Resolving address..." : readableAddress || "Tap map or drag pin to set exact doorstep"}
          </div>
          <span className="font-mono text-brand-700 font-bold shrink-0">
            {lat.toFixed(5)}, {lng.toFixed(5)}
          </span>
        </div>
      </div>
    </div>
  );
}
