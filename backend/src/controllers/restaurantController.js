const QRCode = require("qrcode");
const { prisma } = require("../config/db");
const { getAdminSession } = require("../middleware/auth");
const { rateLimit, getClientIp } = require("../middleware/rateLimit");
const { broadcastRealtimeEvent } = require("../sockets");
const { calculateCouponDiscount } = require("../services/coupons");
const {
  calculateStoreStatus,
  formatTimeWindowsLabel,
  getDiningSessions,
  isValidDivisionKey,
  parseTimeWindows,
  UPAHAR_DIVISIONS,
} = require("../services/storeHours");
const { getSubsitesAndSettings, clearSubsitesCache } = require("../services/subsiteData");

async function getRestaurantSettings(req, res) {
  try {
    const { settings: syncedSettings, storeStatus, subsites } = await getSubsitesAndSettings();
    let settings = syncedSettings;
    if (!settings) {
      settings = await prisma.restaurantSetting.create({
        data: { id: "default", deliveryRadiusKm: 7.0 },
      });
    }
    const diningSessions = getDiningSessions();
    return res.json({ settings, storeStatus, diningSessions, subsites });
  } catch (error) {
    console.error("Error fetching restaurant settings:", error);
    return res.status(500).json({ error: "Failed to fetch restaurant settings" });
  }
}

async function updateRestaurantSettings(req, res) {
  try {
    const session = await getAdminSession(req);
    if (!session) {
      return res.status(401).json({ error: "Unauthorized: Admin session required" });
    }

    const body = req.body || {};
    const settings = await prisma.restaurantSetting.upsert({
      where: { id: "default" },
      update: {
        ...(body.restaurantName && { restaurantName: body.restaurantName }),
        ...(body.tagline && { tagline: body.tagline }),
        ...(body.heroHeadline && { heroHeadline: body.heroHeadline }),
        ...(body.heroSubheadline && { heroSubheadline: body.heroSubheadline }),
        ...(body.storyTitle && { storyTitle: body.storyTitle }),
        ...(body.storyText && { storyText: body.storyText }),
        ...(body.phone && { phone: body.phone }),
        ...(body.email && { email: body.email }),
        ...(body.whatsappNumber && { whatsappNumber: body.whatsappNumber }),
        ...(body.address && { address: body.address }),
        ...(body.landmark && { landmark: body.landmark }),
        ...(body.googleMapsUrl && { googleMapsUrl: body.googleMapsUrl }),
        ...(body.openingTime && { openingTime: body.openingTime }),
        ...(body.closingTime && { closingTime: body.closingTime }),
        ...(body.breakfastHours && { breakfastHours: body.breakfastHours }),
        ...(body.lunchHours && { lunchHours: body.lunchHours }),
        ...(body.eveningHours && { eveningHours: body.eveningHours }),
        ...(body.dinnerHours && { dinnerHours: body.dinnerHours }),
        ...(body.isEmergencyClosed !== undefined && { isEmergencyClosed: Boolean(body.isEmergencyClosed) }),
        ...(body.isEmergencyWebsiteStopped !== undefined && { isEmergencyWebsiteStopped: Boolean(body.isEmergencyWebsiteStopped) }),
        ...(body.emergencyStopMessage && { emergencyStopMessage: String(body.emergencyStopMessage) }),
        ...(body.isOnlineOrderingEnabled !== undefined && { isOnlineOrderingEnabled: Boolean(body.isOnlineOrderingEnabled) }),
        ...(body.isOnlinePaymentEnabled !== undefined && { isOnlinePaymentEnabled: Boolean(body.isOnlinePaymentEnabled) }),
        ...(body.isQrPaymentEnabled !== undefined && { isQrPaymentEnabled: Boolean(body.isQrPaymentEnabled) }),
        ...(body.enforceStoreHours !== undefined && { enforceStoreHours: Boolean(body.enforceStoreHours) }),
        ...(body.deliveryRadiusKm !== undefined && { deliveryRadiusKm: Number(body.deliveryRadiusKm) }),
        ...(body.deliveryBaseFee !== undefined && { deliveryBaseFee: Number(body.deliveryBaseFee) }),
        ...(body.minOrderFreeDelivery !== undefined && { minOrderFreeDelivery: Number(body.minOrderFreeDelivery) }),
        ...(body.minDeliveryOrderAmount !== undefined && { minDeliveryOrderAmount: Number(body.minDeliveryOrderAmount) }),
        ...(body.packagingFee !== undefined && { packagingFee: Number(body.packagingFee) }),
        ...(body.upiId && { upiId: body.upiId }),
        ...(body.upiMerchantName && { upiMerchantName: body.upiMerchantName }),
        ...(body.paymentQrUrl && { paymentQrUrl: body.paymentQrUrl }),
        ...(body.cancelFeePendingPercent !== undefined && { cancelFeePendingPercent: Number(body.cancelFeePendingPercent) }),
        ...(body.cancelFeeConfirmedPercent !== undefined && { cancelFeeConfirmedPercent: Number(body.cancelFeeConfirmedPercent) }),
        ...(body.cancelFeePreparingPercent !== undefined && { cancelFeePreparingPercent: Number(body.cancelFeePreparingPercent) }),
        ...(body.cancelFeeOutForDeliveryPercent !== undefined && { cancelFeeOutForDeliveryPercent: Number(body.cancelFeeOutForDeliveryPercent) }),
        ...(body.allowCancelAfterConfirm !== undefined && { allowCancelAfterConfirm: Boolean(body.allowCancelAfterConfirm) }),
        ...(body.fssaiNumber !== undefined && { fssaiNumber: body.fssaiNumber || null }),
        ...(body.instagramUrl && { instagramUrl: body.instagramUrl }),
        ...(body.pureVegPledge && { pureVegPledge: body.pureVegPledge }),
      },
      create: { id: "default", ...body },
    });

    const storeStatus = calculateStoreStatus(settings.openingTime, settings.closingTime, settings.isEmergencyClosed);
    broadcastRealtimeEvent("EMERGENCY_STOP_CHANGED", {
      isEmergencyWebsiteStopped: settings.isEmergencyWebsiteStopped,
      emergencyStopMessage: settings.emergencyStopMessage,
      isEmergencyClosed: settings.isEmergencyClosed,
      isOnlineOrderingEnabled: settings.isOnlineOrderingEnabled,
    });

    clearSubsitesCache();
    return res.json({ settings, storeStatus });
  } catch (error) {
    console.error("Error updating restaurant settings:", error);
    return res.status(500).json({ error: "Failed to update restaurant settings" });
  }
}

async function getWebsites(req, res) {
  try {
    const { subsites, settings, storeStatus } = await getSubsitesAndSettings();
    return res.json({ subsites, settings, storeStatus });
  } catch (error) {
    console.error("Error fetching subsites:", error);
    return res.status(500).json({ error: "Failed to fetch sub-websites" });
  }
}

async function updateWebsite(req, res) {
  const session = await getAdminSession(req);
  if (!session) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    const body = req.body || {};
    const id = body.id;
    if (!isValidDivisionKey(id)) {
      return res.status(400).json({ error: "Invalid sub-website key" });
    }

    const defaults = UPAHAR_DIVISIONS[id];
    const existing = await prisma.subsiteConfig.findUnique({ where: { id } });

    const nextAlwaysOpen =
      body.alwaysOpen !== undefined ? Boolean(body.alwaysOpen) : existing?.alwaysOpen ?? Boolean(defaults.alwaysOpen);

    let nextWindowsJson = existing?.timeWindowsJson || JSON.stringify(defaults.timeWindows);
    if (body.timeWindowsJson !== undefined) {
      const parsed = parseTimeWindows(body.timeWindowsJson, defaults.timeWindows);
      nextWindowsJson = JSON.stringify(parsed);
    } else if (Array.isArray(body.timeWindows)) {
      const parsed = parseTimeWindows(body.timeWindows, defaults.timeWindows);
      nextWindowsJson = JSON.stringify(parsed);
    }

    const parsedWindows = parseTimeWindows(nextWindowsJson, defaults.timeWindows);
    const computedScheduleLabel =
      body.scheduleLabel !== undefined && String(body.scheduleLabel).trim()
        ? String(body.scheduleLabel).trim()
        : formatTimeWindowsLabel(parsedWindows, nextAlwaysOpen);

    let nextOverride;
    if (body.isOpenOverride !== undefined) {
      if (body.isOpenOverride === true || body.isOpenOverride === "true") nextOverride = true;
      else if (body.isOpenOverride === false || body.isOpenOverride === "false") nextOverride = false;
      else nextOverride = null;
    }

    const updated = await prisma.subsiteConfig.upsert({
      where: { id },
      update: {
        ...(body.title !== undefined && { title: String(body.title).trim() || defaults.title }),
        ...(body.shortTitle !== undefined && { shortTitle: String(body.shortTitle).trim() || defaults.shortTitle }),
        ...(body.tagline !== undefined && { tagline: String(body.tagline).trim() }),
        ...(body.quote !== undefined && { quote: String(body.quote).trim() }),
        ...(body.description !== undefined && { description: String(body.description).trim() }),
        ...(body.heroImage !== undefined && { heroImage: String(body.heroImage).trim() || defaults.heroImage }),
        ...(body.isActive !== undefined && { isActive: Boolean(body.isActive) }),
        ...(body.pausedMessage !== undefined && { pausedMessage: body.pausedMessage ? String(body.pausedMessage) : null }),
        ...(nextOverride !== undefined && { isOpenOverride: nextOverride }),
        alwaysOpen: nextAlwaysOpen,
        timeWindowsJson: nextWindowsJson,
        scheduleLabel: computedScheduleLabel,
      },
      create: {
        id,
        title: String(body.title || defaults.title),
        shortTitle: String(body.shortTitle || defaults.shortTitle),
        tagline: String(body.tagline || defaults.tagline),
        quote: String(body.quote || defaults.quote),
        description: String(body.description || defaults.description),
        heroImage: String(body.heroImage || defaults.heroImage),
        theme: defaults.theme,
        scheduleLabel: computedScheduleLabel,
        timeWindowsJson: nextWindowsJson,
        alwaysOpen: nextAlwaysOpen,
        isOpenOverride: nextOverride ?? null,
        isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
        pausedMessage: body.pausedMessage || null,
        displayOrder: Number(defaults.number) || 1,
      },
    });

    broadcastRealtimeEvent("SUBSITE_UPDATED", { id: updated.id, subsite: updated });
    clearSubsitesCache();
    const { subsites } = await getSubsitesAndSettings();
    return res.json({ success: true, subsite: updated, subsites });
  } catch (error) {
    console.error("Error updating subsite config:", error);
    return res.status(500).json({ error: "Failed to update sub-website" });
  }
}

async function getCoupons(req, res) {
  try {
    const includeInactive = req.query.all === "true";
    const coupons = await prisma.coupon.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: { createdAt: "desc" },
    });
    return res.json({ coupons });
  } catch (error) {
    return res.status(500).json({ error: "Failed to load coupons" });
  }
}

async function postCoupons(req, res) {
  try {
    const body = req.body || {};
    if (body.action === "validate") {
      const code = String(body.code || "").trim().toUpperCase();
      const subtotal = Number(body.subtotal || 0);
      if (!code) return res.status(400).json({ error: "Please enter a promo code" });

      const coupon = await prisma.coupon.findUnique({ where: { code } });
      if (!coupon || !coupon.isActive) {
        return res.status(404).json({ error: `Promo code "${code}" is invalid or expired.` });
      }

      const check = calculateCouponDiscount(coupon, subtotal);
      if (!check.valid) return res.status(400).json({ error: check.reason });

      return res.json({
        success: true,
        coupon,
        discountAmount: check.discountAmount,
        message: `Coupon ${coupon.code} applied! You saved ₹${check.discountAmount}.`,
      });
    }

    const session = await getAdminSession(req);
    if (!session) return res.status(401).json({ error: "Unauthorized" });

    const code = String(body.code || "").trim().toUpperCase();
    if (!code || !body.discountValue) {
      return res.status(400).json({ error: "Coupon code and discount value are required" });
    }

    const coupon = await prisma.coupon.create({
      data: {
        code,
        description: body.description || `${code} Special Offer`,
        discountType: body.discountType === "PERCENT" ? "PERCENT" : "FLAT",
        discountValue: Number(body.discountValue),
        minOrderAmount: Number(body.minOrderAmount || 0),
        maxDiscount: body.maxDiscount ? Number(body.maxDiscount) : null,
        isActive: true,
      },
    });

    return res.json({ success: true, coupon });
  } catch (error) {
    return res.status(500).json({ error: "Coupon operation failed" });
  }
}

async function updateCoupon(req, res) {
  const session = await getAdminSession(req);
  if (!session) return res.status(401).json({ error: "Unauthorized" });

  try {
    const { id, isActive } = req.body || {};
    if (!id) return res.status(400).json({ error: "Coupon ID required" });
    const coupon = await prisma.coupon.update({ where: { id }, data: { isActive: Boolean(isActive) } });
    return res.json({ success: true, coupon });
  } catch (error) {
    return res.status(500).json({ error: "Failed to update coupon" });
  }
}

async function getGallery(req, res) {
  try {
    const { category, ambianceOnly, dishesOnly } = req.query;
    const whereClause = {};
    if (category && category !== "All") whereClause.category = String(category);
    if (ambianceOnly === "true") whereClause.isAmbiance = true;
    if (dishesOnly === "true") whereClause.isAmbiance = false;

    const images = await prisma.galleryImage.findMany({
      where: whereClause,
      orderBy: { displayOrder: "asc" },
    });
    return res.json({ images });
  } catch (error) {
    return res.status(500).json({ error: "Failed to fetch gallery images" });
  }
}

async function createGalleryImage(req, res) {
  const session = await getAdminSession(req);
  if (!session) return res.status(401).json({ error: "Unauthorized" });

  try {
    const { title, category = "Dishes", imageUrl, caption, isAmbiance = false, displayOrder = 0 } = req.body || {};
    if (!title || !imageUrl) {
      return res.status(400).json({ error: "Title and Image URL are required" });
    }
    const image = await prisma.galleryImage.create({
      data: {
        title,
        category,
        imageUrl,
        caption: caption || null,
        isAmbiance: Boolean(isAmbiance),
        displayOrder: Number(displayOrder),
      },
    });
    return res.status(201).json({ image });
  } catch (error) {
    return res.status(500).json({ error: "Failed to add image" });
  }
}

async function deleteGalleryImage(req, res) {
  const session = await getAdminSession(req);
  if (!session) return res.status(401).json({ error: "Unauthorized" });

  try {
    const id = req.query.id;
    if (!id) return res.status(400).json({ error: "Image ID required" });
    await prisma.galleryImage.delete({ where: { id: String(id) } });
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ error: "Failed to delete image" });
  }
}

async function submitContactMessage(req, res) {
  try {
    const clientIp = getClientIp(req);
    const rl = rateLimit(clientIp, { intervalMs: 10 * 60 * 1000, maxRequests: 5, prefix: "contact_msg" });
    if (!rl.success) {
      res.setHeader("Retry-After", String(rl.resetSeconds));
      return res.status(429).json({ error: `Too many messages sent. Please wait ${rl.resetSeconds} seconds.` });
    }

    const { name, contact, email, subject, message } = req.body || {};
    if (!name || !contact || !message) {
      return res.status(400).json({ error: "Name, contact number, and message are required." });
    }

    await prisma.contactMessage.create({
      data: {
        name: String(name).trim(),
        contact: String(contact).trim(),
        email: email ? String(email).trim() : null,
        subject: subject ? String(subject).trim() : null,
        message: String(message).trim(),
      },
    });

    return res.status(201).json({ success: true, message: "Thank you! Your message has been received." });
  } catch (error) {
    return res.status(500).json({ error: "Failed to send message. Please try again." });
  }
}

async function getContactMessages(req, res) {
  const session = await getAdminSession(req);
  if (!session) return res.status(401).json({ error: "Unauthorized" });
  try {
    const messages = await prisma.contactMessage.findMany({ orderBy: { createdAt: "desc" } });
    return res.json({ messages });
  } catch (error) {
    return res.status(500).json({ error: "Failed to fetch contact messages" });
  }
}

async function updateContactMessage(req, res) {
  const session = await getAdminSession(req);
  if (!session) return res.status(401).json({ error: "Unauthorized" });
  try {
    const { id, isRead } = req.body || {};
    if (!id) return res.status(400).json({ error: "Message ID required" });
    const message = await prisma.contactMessage.update({ where: { id }, data: { isRead: Boolean(isRead) } });
    return res.json({ message });
  } catch (error) {
    return res.status(500).json({ error: "Failed to update message" });
  }
}

async function deleteContactMessage(req, res) {
  const session = await getAdminSession(req);
  if (!session) return res.status(401).json({ error: "Unauthorized" });
  try {
    const id = req.query.id;
    if (!id) return res.status(400).json({ error: "Message ID required" });
    await prisma.contactMessage.delete({ where: { id: String(id) } });
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ error: "Failed to delete message" });
  }
}

async function generateQrCode(req, res) {
  try {
    const targetUrl = String(req.query.url || process.env.CUSTOMER_FRONTEND_URL || "http://localhost:3000");
    const download = req.query.download === "true";
    const size = Math.min(Math.max(parseInt(String(req.query.size || "600"), 10), 100), 2000);
    const color = String(req.query.color || "#2B070E");

    const buffer = await QRCode.toBuffer(targetUrl, {
      width: size,
      margin: 2,
      errorCorrectionLevel: "H",
      color: { dark: color, light: "#FFFFFF" },
    });

    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=86400");
    if (download) {
      res.setHeader("Content-Disposition", 'attachment; filename="upahar-qr-code.png"');
    }
    return res.status(200).send(buffer);
  } catch (error) {
    console.error("Error generating QR code:", error);
    return res.status(500).json({ error: "Failed to generate QR code" });
  }
}

module.exports = {
  getRestaurantSettings,
  updateRestaurantSettings,
  getWebsites,
  updateWebsite,
  getCoupons,
  postCoupons,
  updateCoupon,
  getGallery,
  createGalleryImage,
  deleteGalleryImage,
  submitContactMessage,
  getContactMessages,
  updateContactMessage,
  deleteContactMessage,
  generateQrCode,
};
