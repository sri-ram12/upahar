const PICKLE_CATEGORY_SLUGS = ["pickles"];
const MORNING_ONLY_CATEGORY_SLUGS = ["tiffins", "dosa"];
const BIRYANI_CATEGORY_SLUGS = ["biryanis"];
const FAST_FOOD_CATEGORY_SLUGS = [
  "roti-curries",
  "noodles",
  "veg-noodles",
  "nonveg-noodles",
  "fried-rice",
  "veg-rice",
  "nonveg-rice",
  "starters",
  "veg-starters",
  "nonveg-starters",
  "evening-specials",
  "fast-food",
];

const UPAHAR_DIVISIONS = {
  tiffins: {
    key: "tiffins",
    route: "/tiffins",
    number: "01",
    title: "UPAHAR TIFFINS",
    shortTitle: "Upahar Tiffins",
    badgeName: "UPAHAR TIFFINS",
    tagline: "Morning & Evening Hot Tiffins",
    timingText: "6:00 AM – 10:30 AM & 5:00 PM – 10:30 PM",
    shortTiming: "6–10:30 AM & 5–10:30 PM",
    timeWindows: [
      { start: "06:00", end: "10:30" },
      { start: "17:00", end: "22:30" },
    ],
    quote:
      "Sunrise & twilight call for steaming soft idlys, golden ghee karam dosas, and crisp medu wadas ladled hot straight off the iron tawa.",
    description:
      "Hand-fermented coastal Andhra batter, pure cow ghee, roasted peanut-coconut chutneys & sizzling dosa classics served fresh morning & evening.",
    heroImage: "/ghee-karam-dosa.jpg",
    theme: "tiffins-green",
    categorySlugs: ["tiffins", "dosa"],
    accentHex: "#153B10",
    surfaceHex: "#F4F8F2",
    alwaysOpen: false,
    openSessions: ["MORNING", "EVENING"],
  },
  biryanis: {
    key: "biryanis",
    route: "/biryanis",
    number: "02",
    title: "UPAHAR BIRYANIS",
    shortTitle: "Upahar Biryanis",
    badgeName: "UPAHAR BIRYANIS",
    tagline: "Royal Copper Handi Dum Biryanis",
    timingText: "12:00 PM – 10:30 PM",
    shortTiming: "12:00 PM – 10:30 PM",
    timeWindows: [{ start: "12:00", end: "22:30" }],
    quote:
      "Aged saffron basmati layered with hand-pounded coastal spices, slow-sealed on aromatic dum until every grain glistens.",
    description:
      "Signature Hyderabadi Chicken Dum Biryani, fiery Andhra Fry-Piece Biryani & aromatic egg dum handis prepared fresh from 12:00 PM – 10:30 PM.",
    heroImage: "/images/biryani-hero.jpg",
    theme: "biryanis-maroon",
    categorySlugs: ["biryanis"],
    accentHex: "#580D1A",
    surfaceHex: "#FAF7F2",
    alwaysOpen: false,
    openSessions: ["EVENING"],
  },
  "fast-food": {
    key: "fast-food",
    route: "/fast-food",
    number: "03",
    title: "UPAHAR FAST FOODS",
    shortTitle: "Upahar Fast Foods",
    badgeName: "UPAHAR FAST FOODS",
    tagline: "High-Flame Wok Noodles, Fried Rice & Starters",
    timingText: "5:00 PM – 10:30 PM",
    shortTiming: "5:00 PM – 10:30 PM",
    timeWindows: [{ start: "17:00", end: "22:30" }],
    quote:
      "Roaring high-flame wok noodles, smoky basmati fried rice, flaky layered parottas & crispy Manchurian tossed fresh every evening.",
    description:
      "Sizzling Street-Style Schezwan Noodles, Chicken & Paneer Fried Rice, Crispy Manchurian Starters & Hot Parottas served fresh 5:00 PM – 10:30 PM.",
    heroImage: "/chicken-fried-rice.jpg",
    theme: "fastfood-gold",
    categorySlugs: FAST_FOOD_CATEGORY_SLUGS,
    accentHex: "#D97706",
    surfaceHex: "#FFFBEB",
    alwaysOpen: false,
    openSessions: ["EVENING"],
  },
  pickles: {
    key: "pickles",
    route: "/pickles",
    number: "04",
    title: "UPAHAR PICKLES",
    shortTitle: "Upahar Pickles",
    badgeName: "UPAHAR PICKLES",
    tagline: "Authentic Andhra Homemade Pickle Jars",
    timingText: "Open 24×7 Anytime",
    shortTiming: "24×7 Anytime",
    timeWindows: [{ start: "00:00", end: "24:00" }],
    quote:
      "Sun-matured Guntur red chilli, raw farm mangoes & cold-pressed gingelly oil blended in earthen barnis — authentic Andhra spice in every spoon.",
    description:
      "Authentic homemade Avakaya Mango, Gongura Red Chilli, Tomato Nilva, Garlic Karam & Andhra Chicken Pickle jars — available to order 24×7 anytime!",
    heroImage: "/images/dishes/pickles-hero.jpg",
    theme: "pickles-red",
    categorySlugs: ["pickles"],
    accentHex: "#E10000",
    surfaceHex: "#FFF5F5",
    alwaysOpen: true,
    openSessions: ["MORNING", "EVENING", "CLOSED"],
  },
};

const UPAHAR_DIVISION_LIST = [
  UPAHAR_DIVISIONS.tiffins,
  UPAHAR_DIVISIONS.biryanis,
  UPAHAR_DIVISIONS["fast-food"],
  UPAHAR_DIVISIONS.pickles,
];

function isValidDivisionKey(val) {
  return val === "tiffins" || val === "biryanis" || val === "fast-food" || val === "pickles";
}

function getDivisionForCategorySlug(categorySlug) {
  const slug = (categorySlug || "").toLowerCase().trim();
  if (PICKLE_CATEGORY_SLUGS.includes(slug) || slug.includes("pickle")) return "pickles";
  if (MORNING_ONLY_CATEGORY_SLUGS.includes(slug) || slug.includes("tiffin") || slug.includes("dosa") || slug.includes("idly")) {
    return "tiffins";
  }
  if (BIRYANI_CATEGORY_SLUGS.includes(slug) || slug.includes("biryani")) return "biryanis";
  return "fast-food";
}

function getDivisionForCategory(category) {
  if (!category) return "fast-food";
  if (typeof category === "string") {
    return isValidDivisionKey(category) ? category : getDivisionForCategorySlug(category);
  }
  if (isValidDivisionKey(category.division)) {
    return category.division;
  }
  return getDivisionForCategorySlug(category.slug);
}

function getCurrentIstMinutes(now = new Date()) {
  const istOffset = 5.5 * 60 * 60 * 1000;
  const istDate = new Date(now.getTime() + now.getTimezoneOffset() * 60 * 1000 + istOffset);
  return istDate.getHours() * 60 + istDate.getMinutes();
}

function parseTimeToMinutes(hhmm) {
  const parts = (hhmm || "").split(":");
  const h = parseInt(parts[0] || "0", 10);
  const m = parseInt(parts[1] || "0", 10);
  return (isNaN(h) ? 0 : h) * 60 + (isNaN(m) ? 0 : m);
}

function parseTimeWindows(raw, fallback = []) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter((w) => w && typeof w.start === "string" && typeof w.end === "string");
      }
    } catch {}
  }
  return fallback;
}

function formatTimeString(time24) {
  if (!time24 || !time24.includes(":")) return time24;
  const [hStr, mStr] = time24.split(":");
  let h = parseInt(hStr, 10);
  const m = mStr.padStart(2, "0");
  if (h === 24 && m === "00") return "12:00 AM";
  const period = h >= 12 && h < 24 ? "PM" : "AM";
  if (h === 0) h = 12;
  else if (h > 12) h -= 12;
  return `${h}:${m} ${period}`;
}

function formatTimeWindowsLabel(windows, alwaysOpen = false) {
  if (alwaysOpen) return "Open 24×7 Anytime";
  if (!windows || windows.length === 0) return "Scheduled Hours";
  return windows.map((w) => `${formatTimeString(w.start)} – ${formatTimeString(w.end)}`).join(" & ");
}

function isWithinTimeWindows(windows, istMinutes) {
  if (!windows || windows.length === 0) return false;
  return windows.some((w) => {
    const startMins = parseTimeToMinutes(w.start);
    const endMins = parseTimeToMinutes(w.end);
    if (endMins <= startMins) {
      return istMinutes >= startMins || istMinutes < endMins;
    }
    return istMinutes >= startMins && istMinutes < endMins;
  });
}

function mergeDivisionConfig(divisionKey, dbConfig) {
  const base = UPAHAR_DIVISIONS[divisionKey];
  const timeWindows = parseTimeWindows(dbConfig?.timeWindowsJson, base.timeWindows);
  const alwaysOpen = dbConfig?.alwaysOpen ?? Boolean(base.alwaysOpen);
  const timingText =
    dbConfig?.scheduleLabel?.trim() ||
    (alwaysOpen ? "Open 24×7 Anytime" : formatTimeWindowsLabel(timeWindows, alwaysOpen));

  return {
    ...base,
    title: dbConfig?.title?.trim() || base.title,
    shortTitle: dbConfig?.shortTitle?.trim() || base.shortTitle,
    tagline: dbConfig?.tagline?.trim() || base.tagline,
    quote: dbConfig?.quote?.trim() || base.quote,
    description: dbConfig?.description?.trim() || base.description,
    heroImage: dbConfig?.heroImage?.trim() || base.heroImage,
    timeWindows,
    alwaysOpen,
    timingText,
    shortTiming: alwaysOpen ? "24×7 Anytime" : timingText,
    isActive: dbConfig?.isActive !== false,
    isOpenOverride:
      dbConfig?.isOpenOverride === true
        ? true
        : dbConfig?.isOpenOverride === false
        ? false
        : null,
    pausedMessage: dbConfig?.pausedMessage || null,
  };
}

function evaluateDivisionStatus(divisionKey, options = {}) {
  const merged = mergeDivisionConfig(divisionKey, options.dbConfig);
  const istMinutes = options.istMinutes ?? getCurrentIstMinutes();
  const enforceStoreHours = options.enforceStoreHours !== false;

  if (options.isEmergencyClosed) {
    return {
      isOpen: false,
      isLocked: true,
      statusLabel: "CLOSED TODAY",
      timingText: merged.timingText,
      lockBanner: "Restaurant is temporarily closed today. Please check back soon.",
    };
  }

  if (!merged.isActive) {
    return {
      isOpen: false,
      isLocked: true,
      statusLabel: "PAUSED BY ADMIN",
      timingText: merged.timingText,
      lockBanner:
        merged.pausedMessage ||
        `${merged.title} is temporarily paused by restaurant management. Check back soon or explore our other open Upahar kitchens!`,
    };
  }

  if (merged.isOpenOverride === false) {
    return {
      isOpen: false,
      isLocked: true,
      statusLabel: "CLOSED BY ADMIN",
      timingText: merged.timingText,
      lockBanner:
        merged.pausedMessage ||
        `${merged.title} is currently closed by restaurant management. Normal hours: ${merged.timingText}.`,
    };
  }

  if (merged.isOpenOverride === true || merged.alwaysOpen || options.previewUnlocked || !enforceStoreHours) {
    return {
      isOpen: true,
      isLocked: false,
      statusLabel: merged.alwaysOpen ? "OPEN 24×7" : "OPEN NOW",
      timingText: merged.timingText,
      lockBanner: null,
    };
  }

  const openNow = isWithinTimeWindows(merged.timeWindows, istMinutes);
  if (openNow) {
    return {
      isOpen: true,
      isLocked: false,
      statusLabel: "OPEN NOW",
      timingText: merged.timingText,
      lockBanner: null,
    };
  }

  return {
    isOpen: false,
    isLocked: true,
    statusLabel: `OPENS ${merged.shortTiming}`,
    timingText: merged.timingText,
    lockBanner: `${merged.title} is currently closed. Ordering is open strictly during ${merged.timingText} IST. Upahar Pickles is open 24×7 anytime!`,
  };
}

function getEffectiveSessionType(liveSession = "EVENING", themeOverride) {
  const normalized = themeOverride?.toLowerCase().trim();
  if (normalized === "morning" || normalized === "green" || normalized === "tiffins") return "MORNING";
  if (
    normalized === "evening" ||
    normalized === "maroon" ||
    normalized === "biryanis" ||
    normalized === "fast-food" ||
    normalized === "gold"
  ) {
    return "EVENING";
  }
  return liveSession;
}

function getCategorySessionPriority(categorySlug, sessionType) {
  const slug = (categorySlug || "").toLowerCase();
  if (sessionType === "MORNING") {
    const morningOrder = {
      tiffins: 0,
      dosa: 1,
      pickles: 2,
      biryanis: 3,
      "roti-curries": 4,
      "fried-rice": 5,
      noodles: 6,
      starters: 7,
      "evening-specials": 8,
    };
    return morningOrder[slug] ?? 9;
  }
  const afternoonOrder = {
    biryanis: 0,
    "roti-curries": 1,
    "fried-rice": 2,
    noodles: 3,
    starters: 4,
    "evening-specials": 5,
    pickles: 6,
    dosa: 7,
    tiffins: 8,
  };
  return afternoonOrder[slug] ?? 9;
}

function getItemSessionAvailability(
  categorySlug,
  _sessionType,
  enforceStoreHours = true,
  categoryDivision,
  subsiteMap,
  isEmergencyClosed = false
) {
  const divKey = getDivisionForCategory({ slug: categorySlug, division: categoryDivision });
  const evalResult = evaluateDivisionStatus(divKey, {
    isEmergencyClosed,
    enforceStoreHours,
    dbConfig: subsiteMap?.[divKey],
  });

  if (!evalResult.isLocked) {
    return {
      isLocked: false,
      availableAtText: divKey === "pickles" ? "Open 24×7 Anytime" : null,
      lockMessage: null,
    };
  }

  return {
    isLocked: true,
    availableAtText: evalResult.timingText,
    lockMessage: evalResult.lockBanner,
  };
}

function getDiningSessions() {
  return [
    {
      name: "Upahar Tiffins",
      timeRange: "6:00 AM – 10:30 AM & 5:00 PM – 10:30 PM",
      startH: 6,
      startM: 0,
      endH: 10,
      endM: 30,
      description: "Fresh hot idlys, ghee karam dosas, medu wada, tatte idly & bonda.",
      badge: "Tiffins Green",
    },
    {
      name: "Upahar Biryanis",
      timeRange: "12:00 PM – 10:30 PM",
      startH: 12,
      startM: 0,
      endH: 22,
      endM: 30,
      description: "Hyderabadi Chicken Dum Biryani, Fry Piece Biryani & Egg Dum Handi.",
      badge: "Biryanis Maroon",
    },
    {
      name: "Upahar Fast Foods",
      timeRange: "5:00 PM – 10:30 PM",
      startH: 17,
      startM: 0,
      endH: 22,
      endM: 30,
      description: "Roaring high-flame wok noodles, fried rice, Manchurian & parottas.",
      badge: "Fast Foods Gold",
    },
    {
      name: "Upahar Pickles",
      timeRange: "Open 24×7 Anytime",
      startH: 0,
      startM: 0,
      endH: 24,
      endM: 0,
      description: "Authentic Andhra Avakaya Mango, Gongura, Tomato & Chicken pickle jars.",
      badge: "Always Open Red",
    },
  ];
}

function calculateStoreStatus(openingTime = "06:00", closingTime = "22:30", isEmergencyClosed = false) {
  if (isEmergencyClosed) {
    return {
      isOpen: false,
      sessionType: "CLOSED",
      statusText: "TEMPORARILY CLOSED TODAY",
      subText: "We are currently closed for maintenance.",
      currentSession: "Closed",
      openingTime,
      closingTime,
      isEmergencyClosed: true,
    };
  }

  const currentTotalMinutes = getCurrentIstMinutes();
  const tiffinsMorning = currentTotalMinutes >= 360 && currentTotalMinutes < 630;
  const biryanisOpen = currentTotalMinutes >= 720 && currentTotalMinutes < 1350;
  const eveningAllOpen = currentTotalMinutes >= 1020 && currentTotalMinutes < 1350;

  if (tiffinsMorning) {
    return {
      isOpen: true,
      sessionType: "MORNING",
      statusText: "OPEN NOW • UPAHAR TIFFINS & PICKLES",
      subText: "Tiffins (6–10:30 AM) & Pickles (24×7) open • Biryanis at 12 PM • Fast Foods at 5 PM",
      currentSession: "Upahar Tiffins (6:00 AM – 10:30 AM)",
      openingTime: "06:00",
      closingTime: "10:30",
      isEmergencyClosed: false,
    };
  }

  if (eveningAllOpen) {
    return {
      isOpen: true,
      sessionType: "EVENING",
      statusText: "ALL 4 WEBSITES OPEN NOW",
      subText: "Tiffins, Biryanis, Fast Foods (till 10:30 PM) & Pickles (24×7) accepting orders!",
      currentSession: "Evening Peak (5:00 PM – 10:30 PM)",
      openingTime: "17:00",
      closingTime: "22:30",
      isEmergencyClosed: false,
    };
  }

  if (biryanisOpen) {
    return {
      isOpen: true,
      sessionType: "EVENING",
      statusText: "OPEN NOW • UPAHAR BIRYANIS & PICKLES",
      subText: "Biryanis (12–10:30 PM) & Pickles (24×7) open • Tiffins & Fast Foods open at 5:00 PM",
      currentSession: "Afternoon Biryanis (12:00 PM – 5:00 PM)",
      openingTime: "12:00",
      closingTime: "22:30",
      isEmergencyClosed: false,
    };
  }

  if (currentTotalMinutes >= 630 && currentTotalMinutes < 720) {
    return {
      isOpen: false,
      sessionType: "CLOSED",
      statusText: "KITCHEN PREP BREAK • PICKLES OPEN 24×7",
      subText: "Biryanis open 12:00 PM • Tiffins & Fast Foods open 5:00 PM • Upahar Pickles 24×7!",
      currentSession: "Kitchen Prep Break (10:30 AM – 12:00 PM)",
      openingTime: "12:00",
      closingTime: "22:30",
      isEmergencyClosed: false,
    };
  }

  return {
    isOpen: false,
    sessionType: "CLOSED",
    statusText: "HOT KITCHENS CLOSED • PICKLES OPEN 24×7",
    subText: "Tiffins 6–10:30 AM & 5–10:30 PM • Biryanis 12–10:30 PM • Fast Foods 5–10:30 PM • Pickles 24×7",
    currentSession: "Overnight • Pickles Open 24×7",
    openingTime: "06:00",
    closingTime: "10:30",
    isEmergencyClosed: false,
  };
}

module.exports = {
  UPAHAR_DIVISIONS,
  UPAHAR_DIVISION_LIST,
  isValidDivisionKey,
  getDivisionForCategorySlug,
  getDivisionForCategory,
  parseTimeWindows,
  formatTimeWindowsLabel,
  mergeDivisionConfig,
  evaluateDivisionStatus,
  getEffectiveSessionType,
  getCategorySessionPriority,
  getItemSessionAvailability,
  getDiningSessions,
  calculateStoreStatus,
};
