import {
  UPAHAR_DIVISIONS,
  UPAHAR_DIVISION_LIST,
  calculateStoreStatus,
  evaluateDivisionStatus,
  getDivisionForCategory,
  mergeDivisionConfig,
  type DivisionKey,
} from "@/lib/store-hours";
import { FALLBACK_CATEGORIES, FALLBACK_MENU_ITEMS } from "@/lib/fallback-menu";

const BACKEND_URL = (
  process.env.BACKEND_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://localhost:5000"
).replace(/\/+$/, "");

export async function getSubsitesAndSettings() {
  try {
    const res = await fetch(`${BACKEND_URL}/api/websites`, { cache: "no-store" });
    if (res.ok) {
      return await res.json();
    }
  } catch (err) {
    console.error("Backend /api/websites fetch fallback:", err);
  }

  const storeStatus = calculateStoreStatus("06:00", "22:30", false);
  const subsites = UPAHAR_DIVISION_LIST.map((baseDiv, idx) => ({
    ...mergeDivisionConfig(baseDiv.key, null),
    id: baseDiv.key,
    displayOrder: idx + 1,
    timeWindowsJson: JSON.stringify(baseDiv.timeWindows),
    scheduleLabel: baseDiv.timingText,
    itemCount: FALLBACK_MENU_ITEMS.filter(
      (it) => getDivisionForCategory(it.category || it.categoryId) === baseDiv.key
    ).length,
    status: evaluateDivisionStatus(baseDiv.key, { enforceStoreHours: true }),
  }));

  return { settings: null, storeStatus, subsites };
}

export async function getSubsitePageData(divisionKey: DivisionKey) {
  const { settings, storeStatus, subsites } = await getSubsitesAndSettings();
  const division = subsites.find((s: any) => s.key === divisionKey) || {
    ...mergeDivisionConfig(divisionKey, null),
    status: evaluateDivisionStatus(divisionKey, { enforceStoreHours: true }),
  };

  let categories = FALLBACK_CATEGORIES.filter((c) => getDivisionForCategory(c) === divisionKey);
  let items = FALLBACK_MENU_ITEMS.filter(
    (it) => getDivisionForCategory(it.category || it.categoryId) === divisionKey
  );

  try {
    const [catRes, menuRes] = await Promise.all([
      fetch(`${BACKEND_URL}/api/categories?division=${divisionKey}`, { cache: "no-store" }),
      fetch(`${BACKEND_URL}/api/menu?division=${divisionKey}&respectSession=true&includeLocked=true`, {
        cache: "no-store",
      }),
    ]);
    if (catRes.ok) {
      const cData = await catRes.json();
      if (Array.isArray(cData.categories) && cData.categories.length > 0) {
        categories = cData.categories;
      }
    }
    if (menuRes.ok) {
      const mData = await menuRes.json();
      if (Array.isArray(mData.items) && mData.items.length > 0) {
        items = mData.items;
      }
    }
  } catch (err) {
    console.error("Backend subsite data fetch fallback:", err);
  }

  return {
    settings,
    storeStatus,
    subsites,
    allSubsites: subsites,
    isEmergencyWebsiteStopped: Boolean(settings?.isEmergencyWebsiteStopped),
    emergencyStopMessage: settings?.emergencyStopMessage || "",
    division,
    categories,
    items,
  };
}

export async function getMenuItemByIdOrSlug(id: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/menu/${encodeURIComponent(id)}`, {
      cache: "no-store",
    });
    if (res.ok) {
      return await res.json();
    }
  } catch (err) {
    console.error("Backend /api/menu/:id fetch fallback:", err);
  }

  const item = FALLBACK_MENU_ITEMS.find((i) => i.id === id || i.slug === id) || null;
  const related = item
    ? FALLBACK_MENU_ITEMS.filter((i) => i.categoryId === item.categoryId && i.id !== item.id).slice(0, 4)
    : [];
  return { item, related };
}
