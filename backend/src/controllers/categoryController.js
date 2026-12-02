const { prisma } = require("../config/db");
const { getAdminSession } = require("../middleware/auth");
const { FALLBACK_CATEGORIES } = require("../services/fallbackMenu");
const { getDivisionForCategorySlug, isValidDivisionKey } = require("../services/storeHours");
const { ensureSubsitesInitialized, clearSubsitesCache } = require("../services/subsiteData");

async function getCategories(req, res) {
  try {
    await ensureSubsitesInitialized();
    const divisionParam = req.query.division;

    const categories = await prisma.category.findMany({
      where: {
        isActive: true,
        ...(divisionParam && isValidDivisionKey(divisionParam) ? { division: String(divisionParam) } : {}),
      },
      include: { _count: { select: { items: true } } },
      orderBy: { displayOrder: "asc" },
    });

    if (!categories || categories.length === 0) {
      const filteredFallback =
        divisionParam && isValidDivisionKey(divisionParam)
          ? FALLBACK_CATEGORIES.filter((c) => c.division === divisionParam)
          : FALLBACK_CATEGORIES;
      return res.json({ categories: filteredFallback });
    }

    return res.json({ categories });
  } catch (error) {
    console.error("Error fetching categories, using fallback:", error);
    return res.json({ categories: FALLBACK_CATEGORIES });
  }
}

async function createCategory(req, res) {
  const session = await getAdminSession(req);
  if (!session) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    const { name, description, icon, image, division, displayOrder = 0 } = req.body || {};
    if (!name) {
      return res.status(400).json({ error: "Name is required" });
    }

    const slug = String(name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");

    const resolvedDivision = isValidDivisionKey(division) ? division : getDivisionForCategorySlug(slug);

    const category = await prisma.category.create({
      data: {
        name,
        slug,
        division: resolvedDivision,
        image: image ? String(image).trim() : null,
        description: description || "",
        icon: icon || "Utensils",
        displayOrder: Number(displayOrder),
      },
    });

    clearSubsitesCache();
    return res.status(201).json({ category });
  } catch (error) {
    console.error("Error creating category:", error);
    return res.status(500).json({ error: "Failed to create category" });
  }
}

async function updateCategory(req, res) {
  const session = await getAdminSession(req);
  if (!session) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    const { id } = req.params;
    const body = req.body || {};

    const category = await prisma.category.update({
      where: { id },
      data: {
        ...(body.name && { name: body.name }),
        ...(body.description !== undefined && { description: body.description }),
        ...(body.division !== undefined && isValidDivisionKey(body.division) && { division: body.division }),
        ...(body.image !== undefined && { image: body.image ? String(body.image).trim() : null }),
        ...(body.icon && { icon: body.icon }),
        ...(body.displayOrder !== undefined && { displayOrder: parseInt(body.displayOrder, 10) }),
        ...(body.isActive !== undefined && { isActive: Boolean(body.isActive) }),
      },
    });

    clearSubsitesCache();
    return res.json({ category });
  } catch (error) {
    console.error("Error updating category:", error);
    return res.status(500).json({ error: "Failed to update category" });
  }
}

async function deleteCategory(req, res) {
  const session = await getAdminSession(req);
  if (!session) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    const { id } = req.params;
    await prisma.category.delete({ where: { id } });
    clearSubsitesCache();
    return res.json({ success: true });
  } catch (error) {
    console.error("Error deleting category:", error);
    return res.status(500).json({ error: "Failed to delete category" });
  }
}

module.exports = {
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory,
};
