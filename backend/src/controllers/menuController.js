const { prisma } = require("../config/db");
const { getAdminSession } = require("../middleware/auth");
const { broadcastRealtimeEvent } = require("../sockets");
const { FALLBACK_MENU_ITEMS } = require("../services/fallbackMenu");
const {
  getCategorySessionPriority,
  getDivisionForCategory,
  getEffectiveSessionType,
  getItemSessionAvailability,
  isValidDivisionKey,
} = require("../services/storeHours");
const { ensureSubsitesInitialized, getSubsitesAndSettings, clearSubsitesCache } = require("../services/subsiteData");

function filterFallbackItems(query) {
  const { category, division, search, vegOnly, bestsellerOnly, signatureOnly, sort } = query;
  let filtered = [...FALLBACK_MENU_ITEMS];

  if (division && isValidDivisionKey(division)) {
    filtered = filtered.filter(
      (item) => getDivisionForCategory(item.category || item.categoryId) === division
    );
  }
  if (category && category !== "all") {
    filtered = filtered.filter((item) => item.category?.slug === category || item.categoryId === category);
  }
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    filtered = filtered.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.ingredients && item.ingredients.toLowerCase().includes(q))
    );
  }
  if (vegOnly === "true") filtered = filtered.filter((item) => item.isVeg);
  if (bestsellerOnly === "true") filtered = filtered.filter((item) => item.isBestseller);
  if (signatureOnly === "true") filtered = filtered.filter((item) => item.isSignature);

  if (sort === "price-asc") filtered.sort((a, b) => a.price - b.price);
  else if (sort === "price-desc") filtered.sort((a, b) => b.price - a.price);
  else if (sort === "name") filtered.sort((a, b) => a.name.localeCompare(b.name));
  else filtered.sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));

  return filtered;
}

async function getMenuItems(req, res) {
  try {
    await ensureSubsitesInitialized();
    const {
      category,
      division,
      search,
      vegOnly,
      bestsellerOnly,
      signatureOnly,
      includeInactive,
      respectSession,
      includeLocked,
      previewSession,
      sort,
    } = req.query;

    const whereClause = {};
    if (includeInactive !== "true") {
      whereClause.isAvailable = true;
    }
    if (category && category !== "all") {
      whereClause.category = { slug: String(category) };
    } else if (division && isValidDivisionKey(division)) {
      whereClause.category = { division: String(division) };
    }
    if (search && String(search).trim()) {
      const s = String(search).trim();
      whereClause.OR = [
        { name: { contains: s } },
        { description: { contains: s } },
        { ingredients: { contains: s } },
      ];
    }
    if (vegOnly === "true") whereClause.isVeg = true;
    if (bestsellerOnly === "true") whereClause.isBestseller = true;
    if (signatureOnly === "true") whereClause.isSignature = true;

    let orderBy = [{ displayOrder: "asc" }, { isSignature: "desc" }, { isBestseller: "desc" }];
    if (sort === "price-asc") orderBy = [{ price: "asc" }];
    else if (sort === "price-desc") orderBy = [{ price: "desc" }];
    else if (sort === "name") orderBy = [{ name: "asc" }];

    const items = await prisma.foodItem.findMany({
      where: whereClause,
      include: {
        category: {
          select: { id: true, name: true, slug: true, division: true, image: true },
        },
      },
      orderBy,
    });

    if (!items || items.length === 0) {
      const hasSearchOrAttrFilter = Boolean(search || vegOnly === "true" || bestsellerOnly === "true" || signatureOnly === "true");
      if (!hasSearchOrAttrFilter) {
        const dbScopeCount = await prisma.foodItem.count({
          where:
            category && category !== "all"
              ? { category: { slug: String(category) } }
              : division && isValidDivisionKey(division)
              ? { category: { division: String(division) } }
              : undefined,
        });
        if (dbScopeCount === 0) {
          return res.json({ items: filterFallbackItems(req.query) });
        }
      }
      return res.json({ items: [] });
    }

    if (respectSession === "true" && includeInactive !== "true") {
      const { settings, storeStatus, subsiteMap } = await getSubsitesAndSettings();
      const enforceHours = settings?.enforceStoreHours !== false;
      const effectiveSession = getEffectiveSessionType(storeStatus.sessionType, previewSession);

      const enriched = items.map((it) => {
        const availability = getItemSessionAvailability(
          it.category?.slug,
          effectiveSession,
          enforceHours,
          it.category?.division,
          subsiteMap,
          Boolean(settings?.isEmergencyClosed)
        );
        return {
          ...it,
          isSessionLocked: availability.isLocked,
          lockReason: availability.lockMessage,
          availableAtText: availability.availableAtText,
        };
      });

      const visible = includeLocked !== "false" ? enriched : enriched.filter((it) => !it.isSessionLocked);

      if (!sort || sort === "popular") {
        visible.sort((a, b) => {
          if (Boolean(a.isSessionLocked) !== Boolean(b.isSessionLocked)) {
            return a.isSessionLocked ? 1 : -1;
          }
          const pa = getCategorySessionPriority(a.category?.slug, effectiveSession);
          const pb = getCategorySessionPriority(b.category?.slug, effectiveSession);
          if (pa !== pb) return pa - pb;
          return (a.displayOrder || 0) - (b.displayOrder || 0);
        });
      }

      return res.json({ items: visible });
    }

    return res.json({ items });
  } catch (error) {
    console.error("Error fetching menu items, using fallback:", error);
    return res.json({ items: filterFallbackItems(req.query) });
  }
}

async function createMenuItem(req, res) {
  const session = await getAdminSession(req);
  if (!session) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    const {
      name,
      description,
      price,
      image,
      categoryId,
      isVeg = true,
      isSpicy = false,
      isBestseller = false,
      isSignature = false,
      isAvailable = true,
      prepTime = "10-15 mins",
      portionSize,
      ingredients,
      displayOrder = 0,
    } = req.body || {};

    if (!name || !price || !categoryId) {
      return res.status(400).json({ error: "Name, price, and category are required" });
    }

    const slug =
      String(name)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "") + `-${Date.now().toString().slice(-4)}`;

    const item = await prisma.foodItem.create({
      data: {
        name,
        slug,
        description: description || "",
        price: parseFloat(price),
        image: image || "/butter-masala-dosa.jpg",
        categoryId,
        isVeg: Boolean(isVeg),
        isSpicy: Boolean(isSpicy),
        isBestseller: Boolean(isBestseller),
        isSignature: Boolean(isSignature),
        isAvailable: Boolean(isAvailable),
        prepTime: prepTime || "10-15 mins",
        portionSize: portionSize || null,
        ingredients: ingredients || null,
        displayOrder: parseInt(displayOrder, 10) || 0,
      },
    });

    broadcastRealtimeEvent("MENU_ITEM_UPDATED", {
      action: "CREATED",
      itemId: item.id,
      name: item.name,
      isAvailable: item.isAvailable,
      price: item.price,
    });

    clearSubsitesCache();
    return res.status(201).json({ item });
  } catch (error) {
    console.error("Error creating food item:", error);
    return res.status(500).json({ error: "Failed to create food item" });
  }
}

async function getMenuItemById(req, res) {
  try {
    const { id } = req.params;
    const item = await prisma.foodItem.findFirst({
      where: { OR: [{ id }, { slug: id }] },
      include: { category: true },
    });

    if (!item) {
      return res.status(404).json({ error: "Dish not found" });
    }

    const related = await prisma.foodItem.findMany({
      where: {
        categoryId: item.categoryId,
        id: { not: item.id },
        isAvailable: true,
      },
      take: 4,
    });

    return res.json({ item, related });
  } catch (error) {
    console.error("Error fetching dish details:", error);
    return res.status(500).json({ error: "Failed to fetch dish details" });
  }
}

async function updateMenuItem(req, res) {
  try {
    const { id } = req.params;
    const body = req.body || {};
    const session = await getAdminSession(req);
    if (!session) {
      return res.status(401).json({ error: "Unauthorized: Admin session required" });
    }

    const item = await prisma.foodItem.update({
      where: { id },
      data: {
        ...(body.name && { name: body.name }),
        ...(body.description !== undefined && { description: body.description }),
        ...(body.price !== undefined && { price: parseFloat(body.price) }),
        ...(body.image && { image: body.image }),
        ...(body.categoryId && { categoryId: body.categoryId }),
        ...(body.isVeg !== undefined && { isVeg: Boolean(body.isVeg) }),
        ...(body.isSpicy !== undefined && { isSpicy: Boolean(body.isSpicy) }),
        ...(body.isBestseller !== undefined && { isBestseller: Boolean(body.isBestseller) }),
        ...(body.isSignature !== undefined && { isSignature: Boolean(body.isSignature) }),
        ...(body.isAvailable !== undefined && { isAvailable: Boolean(body.isAvailable) }),
        ...(body.prepTime && { prepTime: body.prepTime }),
        ...(body.portionSize !== undefined && { portionSize: body.portionSize }),
        ...(body.ingredients !== undefined && { ingredients: body.ingredients }),
        ...(body.displayOrder !== undefined && { displayOrder: parseInt(body.displayOrder, 10) }),
      },
    });

    broadcastRealtimeEvent("MENU_ITEM_UPDATED", {
      action: "UPDATED",
      itemId: item.id,
      name: item.name,
      isAvailable: item.isAvailable,
      price: item.price,
    });

    clearSubsitesCache();
    return res.json({ item });
  } catch (error) {
    console.error("Error updating food item:", error);
    return res.status(500).json({ error: "Failed to update food item" });
  }
}

async function deleteMenuItem(req, res) {
  const session = await getAdminSession(req);
  if (!session) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    const { id } = req.params;
    await prisma.foodItem.delete({ where: { id } });

    broadcastRealtimeEvent("MENU_ITEM_UPDATED", {
      action: "DELETED",
      itemId: id,
    });

    clearSubsitesCache();
    return res.json({ success: true });
  } catch (error) {
    console.error("Error deleting food item:", error);
    return res.status(500).json({ error: "Failed to delete food item" });
  }
}

module.exports = {
  getMenuItems,
  createMenuItem,
  getMenuItemById,
  updateMenuItem,
  deleteMenuItem,
};
