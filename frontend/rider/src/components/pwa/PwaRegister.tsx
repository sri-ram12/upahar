"use client";

import React, { useEffect, useState, createContext, useContext } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import Image from "next/image";
import {
  Download,
  Smartphone,
  X,
  Sparkles,
  CheckCircle2,
  FileDown,
  Bell,
  BellOff,
  Volume2,
  VolumeX,
} from "lucide-react";
import PwaInstallModal from "./PwaInstallModal";
import {
  isNotificationSupported,
  getNotificationPermission,
  requestNotificationPermission,
  isSoundEnabled,
  setSoundEnabled,
  playNotificationTone,
  sendPwaNotification,
} from "@/lib/pwa-notifications";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export interface PwaAppDefinition {
  id: string;
  name: string;
  shortName: string;
  role: string;
  scope: string;
  startUrl: string;
  manifestUrl: string;
  iconSrc: string;
  themeColor: string;
  accentBg: string;
  description: string;
}

export const UPAHAR_PWA_APPS: PwaAppDefinition[] = [
  {
    id: "customer",
    name: "UPAHAR Food & Pickles",
    shortName: "UPAHAR Food",
    role: "Customer Ordering Portal",
    scope: "/",
    startUrl: "/",
    manifestUrl: "/manifest.json",
    iconSrc: "/icons/customer-192.png",
    themeColor: "#580D1A",
    accentBg: "from-amber-600 to-red-800",
    description: "Browse authentic South Indian tiffins, Andhra homemade pickles & royal biryanis with live GPS delivery tracking.",
  },
  {
    id: "admin",
    name: "UPAHAR Admin Panel",
    shortName: "UPAHAR Admin",
    role: "Admin & Operations",
    scope: "/admin",
    startUrl: "/admin",
    manifestUrl: "/manifest-admin.json",
    iconSrc: "/icons/admin-192.png",
    themeColor: "#1E293B",
    accentBg: "from-sky-700 to-indigo-900",
    description: "Live order queue, real-time analytics, rider allocations, menu pricing, and customer support switchboard.",
  },
  {
    id: "kitchen",
    name: "UPAHAR Kitchen Display",
    shortName: "UPAHAR Kitchen",
    role: "Kitchen KDS",
    scope: "/kitchen",
    startUrl: "/kitchen",
    manifestUrl: "/manifest-kitchen.json",
    iconSrc: "/icons/kitchen-192.png",
    themeColor: "#EA580C",
    accentBg: "from-orange-600 to-amber-800",
    description: "Chef order tickets, preparation timer, real-time sound chimes, and 1-tap food ready dispatch.",
  },
  {
    id: "rider",
    name: "UPAHAR Delivery Rider",
    shortName: "UPAHAR Rider",
    role: "Rider Logistics",
    scope: "/delivery",
    startUrl: "/delivery",
    manifestUrl: "/manifest-rider.json",
    iconSrc: "/icons/rider-192.png",
    themeColor: "#DC2626",
    accentBg: "from-red-600 to-rose-900",
    description: "Order pickup alerts, customer doorstep GPS navigation, customer phone connect, and delivery OTP confirmation.",
  },
  {
    id: "portal",
    name: "UPAHAR Developer Console",
    shortName: "UPAHAR Dev",
    role: "Developer Master Hub",
    scope: "/portal",
    startUrl: "/portal",
    manifestUrl: "/manifest-dev.json",
    iconSrc: "/icons/dev-192.png",
    themeColor: "#1E1B4B",
    accentBg: "from-indigo-700 to-purple-950",
    description: "Master multi-panel switcher, SSE realtime event stream inspector, and end-to-end automated order test simulator.",
  },
];

export function getActivePwaApp(pathname: string | null): PwaAppDefinition {
  const p = (pathname || "/").toLowerCase();
  if (p.startsWith("/admin")) return UPAHAR_PWA_APPS[1];
  if (p.startsWith("/kitchen")) return UPAHAR_PWA_APPS[2];
  if (p.startsWith("/delivery")) return UPAHAR_PWA_APPS[3];
  if (p.startsWith("/portal") || p.startsWith("/dev")) return UPAHAR_PWA_APPS[4];
  return UPAHAR_PWA_APPS[0];
}

export function downloadWebShortcut(appName: string, urlPath: string, iconPath?: string) {
  if (typeof window === "undefined") return;
  const fullUrl = `${window.location.origin}${urlPath}`;
  const iconUrl = iconPath ? `${window.location.origin}${iconPath}` : undefined;
  const content = `[InternetShortcut]\r\nURL=${fullUrl}\r\nIconIndex=0\r\n${iconUrl ? `IconFile=${iconUrl}\r\n` : ""}`;
  const blob = new Blob([content], { type: "application/internet-shortcut" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${appName.replace(/[^a-zA-Z0-9_-]/g, "_")}.url`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function downloadAllPwaShortcuts() {
  UPAHAR_PWA_APPS.forEach((app, index) => {
    setTimeout(() => {
      downloadWebShortcut(app.name, app.startUrl, app.iconSrc);
    }, index * 250);
  });
}

interface PwaContextType {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  activeApp: PwaAppDefinition;
  isInstallModalOpen: boolean;
  setIsInstallModalOpen: (open: boolean) => void;
  installCurrentApp: () => Promise<boolean>;
  installApp: () => Promise<boolean>;
  openAppHub: () => void;
  notificationPermission: NotificationPermission;
  soundEnabled: boolean;
  requestNotifications: () => Promise<NotificationPermission>;
  toggleSound: () => void;
}

const PwaContext = createContext<PwaContextType>({
  deferredPrompt: null,
  isInstalled: false,
  activeApp: UPAHAR_PWA_APPS[0],
  isInstallModalOpen: false,
  setIsInstallModalOpen: () => {},
  installCurrentApp: async () => false,
  installApp: async () => false,
  openAppHub: () => {},
  notificationPermission: "default",
  soundEnabled: true,
  requestNotifications: async () => "default",
  toggleSound: () => {},
});

export function usePwa() {
  return useContext(PwaContext);
}

export function PwaProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isInstallModalOpen, setIsInstallModalOpen] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission>("default");
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(true);

  // Sync notification and sound state on client mount
  useEffect(() => {
    if (typeof window !== "undefined") {
      setNotificationPermission(getNotificationPermission());
      setSoundEnabledState(isSoundEnabled());
    }
  }, []);

  const requestNotifications = async (): Promise<NotificationPermission> => {
    const res = await requestNotificationPermission();
    setNotificationPermission(res);
    return res;
  };

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setSoundEnabledState(next);
    if (next) {
      playNotificationTone("order_update");
    }
  };

  const activeApp = getActivePwaApp(pathname);

  // 1. Dynamic Manifest Synchronization in Document Head
  // Re-creates the manifest link element so Chromium's manifest parser re-reads the new panel manifest
  useEffect(() => {
    if (typeof document === "undefined") return;

    const existing = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
    if (existing && existing.getAttribute("href") === activeApp.manifestUrl) {
      // already pointing to current active manifest
    } else {
      if (existing) existing.remove();
      const link = document.createElement("link");
      link.rel = "manifest";
      link.href = activeApp.manifestUrl;
      document.head.appendChild(link);
    }

    // Update theme-color meta tag
    let themeMeta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
    if (!themeMeta) {
      themeMeta = document.createElement("meta");
      themeMeta.name = "theme-color";
      document.head.appendChild(themeMeta);
    }
    themeMeta.content = activeApp.themeColor;
  }, [activeApp]);

  // 2. Service Worker Registration & Install Prompt Capture
  useEffect(() => {
    if (typeof window === "undefined") return;

    // Check standalone display mode
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    // Register Service Worker with auto-update on new deployments
    let updateInterval: ReturnType<typeof setInterval> | null = null;
    let handleVisibilityChange: (() => void) | null = null;
    let handleControllerChange: (() => void) | null = null;

    if ("serviceWorker" in navigator) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let refreshing = false;

      handleControllerChange = () => {
        if (!hadController || refreshing) return;
        refreshing = true;
        window.location.reload();
      };
      navigator.serviceWorker.addEventListener("controllerchange", handleControllerChange);

      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then((reg) => {
          reg.update().catch(() => {});
          updateInterval = setInterval(() => {
            reg.update().catch(() => {});
          }, 60_000);
          handleVisibilityChange = () => {
            if (document.visibilityState === "visible") {
              reg.update().catch(() => {});
            }
          };
          document.addEventListener("visibilitychange", handleVisibilityChange);
        })
        .catch((err) => {
          console.warn("UPAHAR PWA Service Worker registration warning:", err);
        });
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      if (updateInterval) clearInterval(updateInterval);
      if (handleVisibilityChange) document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (handleControllerChange && "serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("controllerchange", handleControllerChange);
      }
    };
  }, []);

  // 3. Auto-Trigger Install Prompt if URL has ?pwa=install or ?install=1
  useEffect(() => {
    if (!searchParams) return;
    const shouldInstall = searchParams.get("pwa") === "install" || searchParams.get("install") === "1";
    if (shouldInstall) {
      const timer = setTimeout(() => {
        if (deferredPrompt) {
          deferredPrompt.prompt();
        } else {
          setIsInstallModalOpen(true);
        }
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [searchParams, deferredPrompt]);

  const installCurrentApp = async (): Promise<boolean> => {
    if (!deferredPrompt) {
      setIsInstallModalOpen(true);
      return false;
    }

    try {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") {
        setDeferredPrompt(null);
        setIsInstalled(true);
        return true;
      }
    } catch (err) {
      console.warn("Install prompt error:", err);
      setIsInstallModalOpen(true);
    }
    return false;
  };

  const openAppHub = () => {
    setIsInstallModalOpen(true);
  };

  return (
    <PwaContext.Provider
      value={{
        deferredPrompt,
        isInstalled,
        activeApp,
        isInstallModalOpen,
        setIsInstallModalOpen,
        installCurrentApp,
        installApp: installCurrentApp,
        openAppHub,
        notificationPermission,
        soundEnabled,
        requestNotifications,
        toggleSound,
      }}
    >
      {children}
      <PwaInstallModal />
      <PwaNotificationBanner />
    </PwaContext.Provider>
  );
}

// Backward-compatible component for layouts that render <PwaRegister /> directly
export function PwaRegister() {
  return null;
}

export interface PwaPanelBannerProps {
  className?: string;
  variant?: "floating" | "banner";
}

export function PwaPanelBanner({ className = "", variant = "floating" }: PwaPanelBannerProps) {
  const { activeApp, deferredPrompt, installCurrentApp, openAppHub, isInstalled } = usePwa();
  const [dismissed, setDismissed] = useState(false);

  if (isInstalled || dismissed) return null;

  const handleInstallClick = () => {
    if (deferredPrompt) {
      installCurrentApp();
    } else {
      openAppHub();
    }
  };

  if (variant === "banner") {
    return (
      <div className={`p-3 bg-gradient-to-r from-amber-500/10 via-amber-500/20 to-amber-500/10 border-b border-amber-500/30 flex items-center justify-between gap-3 text-xs ${className}`}>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative w-8 h-8 rounded-xl overflow-hidden shrink-0 border border-stone-300 shadow-xs bg-white">
            <Image src={activeApp.iconSrc} alt={activeApp.name} fill className="object-cover" sizes="32px" />
          </div>
          <div className="min-w-0">
            <span className="font-black text-stone-900 truncate block">Install {activeApp.name} App</span>
            <span className="text-[10px] text-stone-600 truncate block">Add to Home Screen for fast 1-tap offline access</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleInstallClick}
            className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#A0CB2A] via-[#65B741] to-[#2E8B57] text-white text-[11px] font-black flex items-center gap-1 hover:brightness-110 cursor-pointer shadow-xs"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Install</span>
          </button>
          <button
            type="button"
            onClick={openAppHub}
            className="text-[11px] font-bold text-stone-600 hover:text-stone-900 underline cursor-pointer"
          >
            All 5 Apps
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="p-1 rounded text-stone-400 hover:text-stone-600 cursor-pointer"
            aria-label="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`fixed bottom-4 right-4 z-40 max-w-sm p-3 rounded-2xl bg-white/95 dark:bg-stone-900/95 border border-[#D4AF37]/50 shadow-2xl backdrop-blur-md flex items-center justify-between gap-3 animate-in slide-in-from-bottom duration-300 ${className}`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="relative w-10 h-10 rounded-xl overflow-hidden shrink-0 border border-stone-200 dark:border-stone-700 shadow-xs bg-white">
          <Image src={activeApp.iconSrc} alt={activeApp.name} fill className="object-cover" sizes="40px" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-black text-stone-900 dark:text-white truncate">
              {activeApp.name}
            </span>
            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              PWA
            </span>
          </div>
          <p className="text-[10px] text-stone-500 dark:text-stone-400 truncate">
            Install on phone or desktop for instant access
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={handleInstallClick}
          className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#A0CB2A] via-[#65B741] to-[#2E8B57] text-white text-[11px] font-black flex items-center gap-1.5 hover:brightness-110 active:scale-95 transition cursor-pointer shadow-xs"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install</span>
        </button>
        <button
          type="button"
          onClick={() => downloadWebShortcut(activeApp.name, activeApp.startUrl, activeApp.iconSrc)}
          className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300 cursor-pointer shadow-xs"
          title="Download ready-to-run Windows Desktop Shortcut (.url)"
          aria-label="Download Windows Shortcut"
        >
          <FileDown className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="p-1 rounded-lg text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 cursor-pointer"
          aria-label="Dismiss"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export function PwaInstallPill(props: { appName?: string; iconSrc?: string; badge?: string; className?: string }) {
  return <PwaPanelBanner className={props.className} />;
}

/**
 * Floating permission banner offering users 1-tap activation of order notifications and sound chimes.
 */
export function PwaNotificationBanner() {
  const { notificationPermission, requestNotifications } = usePwa();
  const [dismissed, setDismissed] = useState(false);
  const [enabling, setEnabling] = useState(false);

  // Hide if already granted, denied, unsupported, or dismissed in this browser session
  if (notificationPermission !== "default" || dismissed) return null;

  const handleEnable = async () => {
    setEnabling(true);
    await requestNotifications();
    setEnabling(false);
  };

  return (
    <div className="fixed bottom-4 left-4 z-40 max-w-sm p-3.5 rounded-2xl bg-white/95 dark:bg-stone-900/95 border border-brand-700/30 dark:border-amber-500/30 shadow-2xl backdrop-blur-md flex items-center justify-between gap-3 animate-in slide-in-from-bottom duration-300">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-brand-700 text-[#DFC17B] flex items-center justify-center shrink-0 shadow-xs">
          <Bell className="w-4 h-4 animate-bounce" />
        </div>
        <div className="min-w-0">
          <span className="text-xs font-black text-brand-950 dark:text-white block truncate">
            Enable Order Chimes & Alerts
          </span>
          <p className="text-[10px] text-stone-500 dark:text-stone-400 truncate">
            Get instant sound tones when food is cooked & en route
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={handleEnable}
          disabled={enabling}
          className="px-3 py-1.5 rounded-xl bg-brand-700 hover:bg-brand-800 text-[#DFC17B] text-[11px] font-black shrink-0 shadow-xs transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
        >
          <span>{enabling ? "Enabling..." : "Allow"}</span>
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="p-1 rounded-lg text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 cursor-pointer"
          aria-label="Dismiss"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

/**
 * Reusable audio & notification control button that can be embedded in any panel's navigation bar.
 */
export function PwaNotificationButton({ className = "" }: { className?: string }) {
  const { notificationPermission, soundEnabled, toggleSound, requestNotifications } = usePwa();

  const handleClick = async () => {
    if (notificationPermission === "default") {
      await requestNotifications();
    } else {
      toggleSound();
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`p-2 rounded-xl border transition flex items-center gap-1.5 text-xs font-bold shadow-xs cursor-pointer ${
        soundEnabled && notificationPermission === "granted"
          ? "bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-700"
          : soundEnabled
          ? "bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700"
          : "bg-stone-100 text-stone-500 border-stone-200 dark:bg-stone-800 dark:text-stone-400 dark:border-stone-700"
      } ${className}`}
      title={
        notificationPermission !== "granted"
          ? "Click to enable PWA order alerts & chimes"
          : soundEnabled
          ? "Mute order chimes"
          : "Unmute order chimes"
      }
    >
      {notificationPermission !== "granted" ? (
        <>
          <Bell className="w-4 h-4 text-amber-600 animate-pulse" />
          <span className="hidden sm:inline">Alerts: OFF</span>
        </>
      ) : soundEnabled ? (
        <>
          <Volume2 className="w-4 h-4 text-emerald-600" />
          <span className="hidden sm:inline">Sound: ON</span>
        </>
      ) : (
        <>
          <VolumeX className="w-4 h-4 text-stone-500" />
          <span className="hidden sm:inline">Sound: OFF</span>
        </>
      )}
    </button>
  );
}
