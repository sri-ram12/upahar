const crypto = require("crypto");
const { prisma } = require("../config/db");
const { broadcastRealtimeEvent } = require("../sockets");
const { getAdminSession, getAuthenticatedCustomer, getDeliverySession } = require("../middleware/auth");
const { getDeliveryFee, calculateDistanceKm, UPAHAR_COORDINATES } = require("../services/deliveryZones");
const { calculateCouponDiscount } = require("../services/coupons");
const { evaluateDivisionStatus, getDivisionForCategory } = require("../services/storeHours");
const { getSubsitesAndSettings } = require("../services/subsiteData");
const { sendOrderConfirmationEmail } = require("../services/mailer");
const { rateLimit, getClientIp } = require("../middleware/rateLimit");
const {
  calculateCancellationOutcome,
  recordPaymentTransaction,
  recordPaymentAudit,
} = require("../services/paymentService");

async function getOrders(req, res) {
  try {
    const { status, phone, customerId, orderNumbers, stats, limit: limitParam } = req.query;
    const includeStats = stats === "true";
    const limit = Math.min(100, Math.max(1, parseInt(String(limitParam || "50"), 10)));

    const [adminSession, deliverySession, authCustomer] = await Promise.all([
      getAdminSession(req),
      getDeliverySession(req),
      getAuthenticatedCustomer(req),
    ]);

    if (includeStats && !adminSession) {
      if (deliverySession || authCustomer) {
        return res.status(403).json({ error: "Forbidden: Admin role required to view financial statistics" });
      }
      return res.status(401).json({ error: "Unauthorized: Admin session required to view financial statistics" });
    }

    const where = { isArchived: false };
    if (status && status !== "ALL") {
      where.status = String(status);
    }

    const cleanQueryPhone = phone ? String(phone).replace(/\D/g, "") : "";
    const queryOrderNums = orderNumbers
      ? String(orderNumbers)
          .split(",")
          .map((n) => n.trim())
          .filter(Boolean)
      : [];

    if (adminSession) {
      const customerFilters = [];
      if (cleanQueryPhone) customerFilters.push({ customerPhone: cleanQueryPhone });
      if (customerId) customerFilters.push({ customerId: String(customerId) });
      if (queryOrderNums.length > 0) customerFilters.push({ orderNumber: { in: queryOrderNums } });
      if (customerFilters.length === 1) Object.assign(where, customerFilters[0]);
      else if (customerFilters.length > 1) where.OR = customerFilters;
    } else if (deliverySession) {
      where.OR = [
        { deliveryAgentId: deliverySession.id },
        {
          orderType: "DELIVERY",
          deliveryAgentId: null,
          status: { in: ["CONFIRMED", "PREPARING", "FOOD_READY"] },
        },
      ];
    } else if (authCustomer) {
      if (customerId && String(customerId) !== authCustomer.id) {
        return res.status(403).json({ error: "Forbidden: Cannot view another customer's orders" });
      }
      if (cleanQueryPhone && authCustomer.phone && cleanQueryPhone !== authCustomer.phone) {
        return res.status(403).json({ error: "Forbidden: Cannot view orders for another phone number" });
      }
      where.OR = [
        { customerId: authCustomer.id },
        ...(authCustomer.phone ? [{ customerPhone: authCustomer.phone }] : []),
      ];
    } else {
      if (cleanQueryPhone || customerId) {
        return res.status(401).json({ error: "Unauthorized: Sign in required to query customer orders" });
      }
      if (queryOrderNums.length > 0) {
        where.orderNumber = { in: queryOrderNums };
      } else {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
        return res.json({ orders: [] });
      }
    }

    const orders = await prisma.order.findMany({
      where,
      include: {
        items: true,
        deliveryAgent: {
          select: { id: true, name: true, phone: true, vehicleNumber: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    if (!includeStats) {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      return res.json({ orders });
    }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [allDelivered, todayDelivered, codDelivered, upiDelivered, ratingAgg, totalOrdersCount] =
      await Promise.all([
        prisma.order.aggregate({
          where: { status: "DELIVERED" },
          _sum: { totalAmount: true },
          _count: { id: true },
        }),
        prisma.order.aggregate({
          where: { status: "DELIVERED", createdAt: { gte: startOfToday } },
          _sum: { totalAmount: true },
          _count: { id: true },
        }),
        prisma.order.aggregate({
          where: { status: "DELIVERED", paymentMethod: "COD" },
          _sum: { totalAmount: true },
        }),
        prisma.order.aggregate({
          where: { status: "DELIVERED", paymentMethod: { in: ["UPI", "QR_ON_DELIVERY", "ONLINE"] } },
          _sum: { totalAmount: true },
        }),
        prisma.order.aggregate({
          where: { rating: { not: null } },
          _avg: { rating: true },
          _count: { rating: true },
        }),
        prisma.order.count(),
      ]);

    const totalRevenue = allDelivered._sum.totalAmount || 0;
    const todayRevenue = todayDelivered._sum.totalAmount || 0;

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    return res.json({
      orders,
      stats: {
        totalRevenue,
        todayRevenue,
        platformShare15Percent: Math.round(totalRevenue * 0.15 * 100) / 100,
        ownerPayout85Percent: Math.round(totalRevenue * 0.85 * 100) / 100,
        todayPlatformShare15Percent: Math.round(todayRevenue * 0.15 * 100) / 100,
        todayOwnerPayout85Percent: Math.round(todayRevenue * 0.85 * 100) / 100,
        platformShare13Percent: Math.round(totalRevenue * 0.15 * 100) / 100,
        ownerPayout87Percent: Math.round(totalRevenue * 0.85 * 100) / 100,
        todayPlatformShare13Percent: Math.round(todayRevenue * 0.15 * 100) / 100,
        todayOwnerPayout87Percent: Math.round(todayRevenue * 0.85 * 100) / 100,
        totalDeliveredCount: allDelivered._count.id || 0,
        todayDeliveredCount: todayDelivered._count.id || 0,
        codRevenue: codDelivered._sum.totalAmount || 0,
        upiRevenue: upiDelivered._sum.totalAmount || 0,
        avgRating: ratingAgg._avg.rating ? Number(ratingAgg._avg.rating.toFixed(1)) : null,
        ratingCount: ratingAgg._count.rating || 0,
        totalOrdersCount,
      },
    });
  } catch (error) {
    console.error("Error fetching orders:", error);
    return res.status(500).json({ error: "Failed to fetch orders" });
  }
}

async function createOrder(req, res) {
  try {
    const clientIp = getClientIp(req);
    const rl = rateLimit(clientIp, {
      intervalMs: 5 * 60 * 1000,
      maxRequests: 15,
      prefix: "create_order",
    });

    if (!rl.success) {
      res.setHeader("Retry-After", String(rl.resetSeconds));
      return res.status(429).json({
        error: `Too many order requests. Please wait ${rl.resetSeconds} seconds.`,
      });
    }

    const settings = await prisma.restaurantSetting.findUnique({ where: { id: "default" } });
    if (settings?.isEmergencyWebsiteStopped) {
      return res.status(403).json({
        error:
          settings.emergencyStopMessage ||
          "Emergency Stop: Online food orders are temporarily suspended by the restaurant administration.",
      });
    }

    if (settings && settings.isOnlineOrderingEnabled === false) {
      return res.status(403).json({
        error: "Online food ordering is currently paused by the restaurant. Please try again later or call +91 9885455342.",
      });
    }

    const body = req.body || {};
    const {
      customerId,
      customerName,
      customerPhone,
      orderType = "DELIVERY",
      tableNumber,
      deliveryAddress,
      landmark,
      locality,
      lat,
      lng,
      distanceKm: reportedDistance,
      specialInstructions,
      paymentMethod = "COD",
      couponCode,
      upiTransactionId,
      idempotencyKey: bodyIdempotencyKey,
      simulatorBypassHours: requestedBypass = false,
      items,
    } = body;

    const idempotencyKey = bodyIdempotencyKey || req.headers["x-idempotency-key"] || null;
    if (idempotencyKey) {
      const existingOrder = await prisma.order.findUnique({
        where: { idempotencyKey: String(idempotencyKey) },
        include: { items: true, deliveryAgent: true },
      });
      if (existingOrder) {
        return res.json({
          success: true,
          deduplicated: true,
          order: existingOrder,
          message: "Order already processed (idempotent replay).",
        });
      }
    }

    const adminUser = await getAdminSession(req);
    const simulatorBypassHours = Boolean(requestedBypass && adminUser);

    const { storeStatus, subsiteMap } = await getSubsitesAndSettings();
    if (settings?.isEmergencyClosed && !simulatorBypassHours) {
      return res.status(403).json({
        error: `Kitchen is currently closed (${storeStatus.statusText}). ${storeStatus.subText}`,
      });
    }

    if (!customerName || !customerPhone) {
      return res.status(400).json({ error: "Customer name and phone number are required" });
    }

    const cleanPhone = String(customerPhone).replace(/\D/g, "");
    if (cleanPhone.length < 10) {
      return res.status(400).json({ error: "Please enter a valid 10-digit mobile number" });
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "Your order bag is empty" });
    }

    const foodIds = items.map((it) => it.foodItemId || it.id).filter(Boolean);
    const dbItems =
      foodIds.length > 0
        ? await prisma.foodItem.findMany({
            where: { id: { in: foodIds } },
            include: { category: { select: { slug: true, name: true, division: true } } },
          })
        : [];
    const dbItemMap = new Map(dbItems.map((d) => [d.id, d]));

    const soldOutItem = dbItems.find((d) => !d.isAvailable);
    if (soldOutItem) {
      return res.status(400).json({
        error: `"${soldOutItem.name}" is currently Not Available. Please remove it from your bag.`,
      });
    }

    const enforceHours = settings?.enforceStoreHours !== false && !simulatorBypassHours;
    if (enforceHours) {
      for (const it of items) {
        const dbMatch = dbItemMap.get(it.foodItemId || it.id);
        let divKey;
        if (dbMatch?.category) {
          divKey = getDivisionForCategory(dbMatch.category);
        } else {
          const itemName = String(it.name || "").toLowerCase();
          if (itemName.includes("pickle") || itemName.includes("avakaya") || itemName.includes("gongura") || itemName.includes("magaya")) {
            divKey = "pickles";
          } else if (itemName.includes("biryani")) {
            divKey = "biryanis";
          } else if (
            itemName.includes("noodle") ||
            itemName.includes("rice") ||
            itemName.includes("manchurian") ||
            itemName.includes("chilli") ||
            itemName.includes("mughlai") ||
            itemName.includes("parotta") ||
            itemName.includes("chapati") ||
            itemName.includes("roti")
          ) {
            divKey = "fast-food";
          } else {
            divKey = "tiffins";
          }
        }

        const divEval = evaluateDivisionStatus(divKey, {
          isEmergencyClosed: Boolean(settings?.isEmergencyClosed),
          enforceStoreHours: true,
          dbConfig: subsiteMap[divKey],
        });

        if (!divEval.isOpen) {
          return res.status(403).json({
            error: divEval.lockBanner || `"${it.name}" is only available during ${divEval.timingText}.`,
          });
        }
      }
    }

    const normalizedItems = items.map((it) => {
      const dbMatch = dbItemMap.get(it.foodItemId || it.id);
      const quantity = Math.max(1, Math.floor(Number(it.quantity) || 1));
      const unitPrice = dbMatch ? Number(dbMatch.price) : Number(it.price);
      return {
        foodItemId: dbMatch?.id || it.foodItemId || it.id || null,
        name: dbMatch ? dbMatch.name : String(it.name || "Upahar Dish"),
        price: unitPrice,
        quantity,
        portionSize: dbMatch?.portionSize ?? it.portionSize ?? null,
      };
    });

    const subtotal = normalizedItems.reduce((sum, it) => sum + it.price * it.quantity, 0);
    const minDeliveryOrderAmount = settings?.minDeliveryOrderAmount ?? 60;
    if (orderType === "DELIVERY" && subtotal < minDeliveryOrderAmount) {
      return res.status(400).json({
        error: `Minimum order for doorstep delivery is ₹${minDeliveryOrderAmount}. Please add ₹${Math.ceil(
          minDeliveryOrderAmount - subtotal
        )} more or select Self-Pickup.`,
      });
    }

    const maxRadiusKm = settings?.deliveryRadiusKm ?? 7.0;
    let calculatedDistance = reportedDistance ? Number(reportedDistance) : 0;
    let deliveryFee = 0;

    if (orderType === "DELIVERY") {
      if (lat && lng) {
        calculatedDistance = calculateDistanceKm(
          UPAHAR_COORDINATES.lat,
          UPAHAR_COORDINATES.lng,
          Number(lat),
          Number(lng)
        );
      }

      if (calculatedDistance > maxRadiusKm) {
        return res.status(400).json({
          error: `Sorry, this location is ${calculatedDistance}km away. We currently deliver only within ${maxRadiusKm}km of Tagarapuvalasa / Sangivalasa.`,
        });
      }

      const feeCalc = getDeliveryFee(calculatedDistance, subtotal, {
        maxRadiusKm,
        baseFee: settings?.deliveryBaseFee,
        freeAbove: settings?.minOrderFreeDelivery,
      });
      deliveryFee = feeCalc.fee;
    }

    let appliedCouponCode = null;
    let discountAmount = 0;

    if (couponCode && String(couponCode).trim()) {
      const normalizedCode = String(couponCode).trim().toUpperCase();
      const coupon = await prisma.coupon.findUnique({ where: { code: normalizedCode } });
      if (!coupon || !coupon.isActive) {
        return res.status(400).json({ error: `Promo code "${normalizedCode}" is invalid or inactive.` });
      }
      const check = calculateCouponDiscount(coupon, subtotal);
      if (!check.valid) {
        return res.status(400).json({ error: check.reason });
      }
      appliedCouponCode = coupon.code;
      discountAmount = check.discountAmount;
      await prisma.coupon.update({
        where: { id: coupon.id },
        data: { usageCount: { increment: 1 } },
      });
    }

    const packagingFee = orderType === "DINE_IN" ? 0 : settings?.packagingFee ?? 10;
    const totalAmount = Math.max(0, subtotal + packagingFee + deliveryFee - discountAmount);

    let orderNumber = "";
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = `UPH-${crypto.randomInt(1000, 10000)}`;
      const existing = await prisma.order.findUnique({
        where: { orderNumber: candidate },
        select: { id: true },
      });
      if (!existing) {
        orderNumber = candidate;
        break;
      }
    }
    if (!orderNumber) {
      orderNumber = `UPH-${Date.now().toString().slice(-4)}${crypto.randomInt(10, 99)}`;
    }
    const deliveryOtp = crypto.randomInt(1000, 10000).toString();

    const cleanUtr = upiTransactionId ? String(upiTransactionId).trim() : null;
    const normalizedPaymentMethod =
      paymentMethod === "QR_ON_DELIVERY"
        ? "QR_ON_DELIVERY"
        : paymentMethod === "UPI"
        ? "UPI"
        : paymentMethod === "ONLINE"
        ? "ONLINE"
        : "COD";

    if (
      (normalizedPaymentMethod === "UPI" || normalizedPaymentMethod === "ONLINE") &&
      settings?.isOnlinePaymentEnabled === false
    ) {
      return res.status(403).json({
        error:
          "Online / UPI QR payment is currently disabled by the restaurant. Please choose Cash on Delivery or another available option.",
      });
    }
    if (normalizedPaymentMethod === "QR_ON_DELIVERY" && settings?.isQrPaymentEnabled === false) {
      return res.status(403).json({
        error:
          "Pay QR on Delivery is currently disabled by the restaurant. Please choose Cash on Delivery or another available option.",
      });
    }

    const initialPaymentStatus = cleanUtr ? "VERIFICATION_PENDING" : "PENDING";

    const authenticatedCustomer = await getAuthenticatedCustomer(req);
    const resolvedCustomerId = authenticatedCustomer?.id || (adminUser && customerId ? String(customerId) : null);

    const order = await prisma.order.create({
      data: {
        orderNumber,
        customerId: resolvedCustomerId,
        customerName: String(customerName).trim(),
        customerPhone: cleanPhone,
        orderType,
        tableNumber: tableNumber ? String(tableNumber) : null,
        deliveryAddress: deliveryAddress ? String(deliveryAddress).trim() : null,
        landmark: landmark ? String(landmark).trim() : null,
        locality: locality ? String(locality).trim() : null,
        lat: lat ? Number(lat) : null,
        lng: lng ? Number(lng) : null,
        distanceKm: calculatedDistance || null,
        deliveryFee,
        packagingFee,
        couponCode: appliedCouponCode,
        discountAmount,
        subtotal,
        totalAmount,
        specialInstructions: specialInstructions ? String(specialInstructions).trim() : null,
        paymentMethod: normalizedPaymentMethod,
        paymentStatus: initialPaymentStatus,
        upiTransactionId: cleanUtr,
        idempotencyKey: idempotencyKey ? String(idempotencyKey) : null,
        paymentGateway: normalizedPaymentMethod === "ONLINE" ? "SANDBOX" : normalizedPaymentMethod,
        paymentConfirmedBy: cleanUtr ? "CUSTOMER_UTR" : null,
        status: "PENDING",
        deliveryOtp,
        estimatedTime: orderType === "DELIVERY" ? "25-35 mins" : "15-20 mins",
        items: {
          create: normalizedItems.map((it) => ({
            foodItemId: it.foodItemId,
            name: it.name,
            price: it.price,
            quantity: it.quantity,
            portionSize: it.portionSize,
          })),
        },
      },
      include: { items: true, deliveryAgent: true },
    });

    if (authenticatedCustomer && !authenticatedCustomer.phone) {
      const existingByPhone = await prisma.customerUser.findUnique({ where: { phone: cleanPhone } });
      if (!existingByPhone) {
        await prisma.customerUser.update({
          where: { id: authenticatedCustomer.id },
          data: { phone: cleanPhone },
        }).catch(() => {});
      }
    }

    const notifyEmail =
      authenticatedCustomer?.email || (body.customerEmail ? String(body.customerEmail).trim().toLowerCase() : null);
    if (notifyEmail) {
      sendOrderConfirmationEmail({
        to: notifyEmail,
        order: {
          orderNumber: order.orderNumber,
          customerName: order.customerName,
          orderType: order.orderType,
          totalAmount: order.totalAmount,
          deliveryOtp: order.deliveryOtp,
          paymentMethod: order.paymentMethod,
          deliveryAddress: order.deliveryAddress,
          items: order.items,
        },
      }).catch(() => {});
    }

    broadcastRealtimeEvent("ORDER_CREATED", {
      orderId: order.id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      orderType: order.orderType,
      status: order.status,
      totalAmount: order.totalAmount,
      deliveryAddress: order.deliveryAddress,
      deliveryOtp: order.deliveryOtp,
      itemsCount: order.items.length,
    });

    return res.json({ success: true, order, message: "Order placed successfully!" });
  } catch (error) {
    console.error("Error creating order:", error);
    return res.status(500).json({ error: "Failed to place order: " + (error?.message || "Unknown error") });
  }
}

async function getOrderById(req, res) {
  try {
    const { id } = req.params;
    const order = await prisma.order.findFirst({
      where: { OR: [{ id }, { orderNumber: id }] },
      include: {
        items: true,
        deliveryAgent: {
          select: { id: true, name: true, phone: true, vehicleNumber: true },
        },
      },
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    const [adminSession, deliverySession, authCustomer] = await Promise.all([
      getAdminSession(req),
      getDeliverySession(req),
      getAuthenticatedCustomer(req),
    ]);

    if (!adminSession) {
      if (deliverySession) {
        const isAssignedToRider = order.deliveryAgentId === deliverySession.id;
        const isAvailableRun =
          order.orderType === "DELIVERY" &&
          !order.deliveryAgentId &&
          ["CONFIRMED", "PREPARING", "FOOD_READY"].includes(order.status);
        if (!isAssignedToRider && !isAvailableRun) {
          return res.status(403).json({ error: "Forbidden: Order is not assigned to this delivery partner" });
        }
      } else if (authCustomer) {
        const ownsById = order.customerId && order.customerId === authCustomer.id;
        const ownsByPhone = authCustomer.phone && order.customerPhone === authCustomer.phone;
        if (order.customerId && !ownsById && !ownsByPhone) {
          return res.status(403).json({ error: "Forbidden: You cannot view another customer's order" });
        }
      }
    }

    const isTerminal = ["DELIVERED", "CANCELLED", "DELIVERY_FAILED"].includes(order.status);
    const sanitizedOrder =
      !adminSession && isTerminal
        ? { ...order, riderLat: null, riderLng: null, riderAccuracy: null, riderHeading: null, riderSpeed: null }
        : order;

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    return res.json({ order: sanitizedOrder });
  } catch (error) {
    console.error("Error fetching order:", error);
    return res.status(500).json({ error: "Failed to fetch order details" });
  }
}

async function updateOrder(req, res) {
  try {
    const { id } = req.params;
    const body = req.body || {};
    const {
      action,
      status,
      paymentMethod,
      paymentStatus,
      upiTransactionId,
      paymentConfirmedBy,
      estimatedTime,
      rejectionReason,
      enteredOtp,
      deliveryAgentId,
      adminOverride,
      riderLat,
      riderLng,
      rating,
      deliveryRating,
      reviewComment,
    } = body;

    const existing = await prisma.order.findFirst({
      where: { OR: [{ id }, { orderNumber: id }] },
    });

    if (!existing) {
      return res.status(404).json({ error: "Order not found" });
    }

    const [adminSession, deliverySession, authCustomer] = await Promise.all([
      getAdminSession(req),
      getDeliverySession(req),
      getAuthenticatedCustomer(req),
    ]);

    if (adminOverride && !adminSession) {
      if (deliverySession || authCustomer) {
        return res.status(403).json({ error: "Forbidden: Admin role required for adminOverride." });
      }
      return res.status(401).json({ error: "Unauthorized: Admin session required for adminOverride." });
    }

    if (status === "CANCELLED" && action !== "CUSTOMER_CANCEL" && !adminSession) {
      if (deliverySession || authCustomer) {
        return res.status(403).json({ error: "Forbidden: Admin role required to cancel order." });
      }
      return res.status(401).json({ error: "Unauthorized: Admin session required to cancel order." });
    }

    const isCustomerAction = ["CUSTOMER_CANCEL", "SUBMIT_UPI_PAYMENT", "SUBMIT_REVIEW", "UPDATE_CUSTOMER_LOCATION"].includes(action);
    if (isCustomerAction) {
      if (deliverySession && !adminSession) {
        return res.status(403).json({ error: "Forbidden: Delivery partners cannot perform customer actions." });
      }
      if (authCustomer && !adminSession && existing.customerId) {
        const ownsById = existing.customerId === authCustomer.id;
        const ownsByPhone = authCustomer.phone && existing.customerPhone === authCustomer.phone;
        if (!ownsById && !ownsByPhone) {
          return res.status(403).json({ error: "Forbidden: You cannot modify another customer's order." });
        }
      }
    }

    if (action === "CUSTOMER_CANCEL") {
      const settings = await prisma.restaurantSetting.findUnique({ where: { id: "default" } });
      const outcome = calculateCancellationOutcome({
        order: existing,
        settings,
        reasonType: "CUSTOMER_CANCEL",
      });
      if (!outcome.allowed) {
        return res.status(400).json({ error: outcome.error });
      }

      const cancelled = await prisma.order.update({
        where: { id: existing.id },
        data: {
          status: "CANCELLED",
          cancelledBy: "CUSTOMER",
          cancelledAt: new Date(),
          rejectionReason: rejectionReason || "Cancelled by customer",
          cancellationFee: outcome.cancellationFee,
          refundAmount: outcome.refundAmount,
          refundStatus: outcome.refundStatus,
          paymentStatus: outcome.paymentStatus,
        },
        include: { items: true, deliveryAgent: true },
      });

      await recordPaymentAudit({
        orderId: cancelled.id,
        orderNumber: cancelled.orderNumber,
        action: "CUSTOMER_CANCELLED",
        previousStatus: existing.paymentStatus,
        newStatus: cancelled.paymentStatus,
        amount: cancelled.refundAmount,
        actorRole: authCustomer ? "CUSTOMER" : "GUEST",
        actorId: authCustomer?.id || null,
        details: `Fee: ₹${outcome.cancellationFee}, Refund: ₹${outcome.refundAmount} (${outcome.refundStatus})`,
      });

      broadcastRealtimeEvent("ORDER_UPDATED", {
        orderId: cancelled.id,
        orderNumber: cancelled.orderNumber,
        status: cancelled.status,
        cancelledBy: "CUSTOMER",
        cancellationFee: cancelled.cancellationFee,
        refundAmount: cancelled.refundAmount,
        refundStatus: cancelled.refundStatus,
        paymentStatus: cancelled.paymentStatus,
      });

      return res.json({ success: true, order: cancelled });
    }

    if (action === "SUBMIT_UPI_PAYMENT") {
      const updatedPayment = await prisma.order.update({
        where: { id: existing.id },
        data: {
          paymentMethod: "UPI",
          paymentStatus: "VERIFICATION_PENDING",
          upiTransactionId: upiTransactionId ? String(upiTransactionId).trim() : "QR_SCANNED",
          paymentConfirmedBy: "CUSTOMER_UTR",
        },
        include: { items: true, deliveryAgent: true },
      });

      broadcastRealtimeEvent("ORDER_UPDATED", {
        orderId: updatedPayment.id,
        orderNumber: updatedPayment.orderNumber,
        paymentMethod: updatedPayment.paymentMethod,
        paymentStatus: updatedPayment.paymentStatus,
        upiTransactionId: updatedPayment.upiTransactionId,
      });

      return res.json({ success: true, order: updatedPayment });
    }

    if (action === "SUBMIT_REVIEW") {
      if (existing.status !== "DELIVERED") {
        return res.status(400).json({ error: "You can submit a rating once the order is delivered." });
      }
      const foodScore = Math.min(5, Math.max(1, Number(rating || 5)));
      const riderScore = deliveryRating ? Math.min(5, Math.max(1, Number(deliveryRating))) : foodScore;

      const reviewed = await prisma.order.update({
        where: { id: existing.id },
        data: {
          rating: foodScore,
          deliveryRating: riderScore,
          reviewComment: reviewComment ? String(reviewComment).trim() : null,
          reviewedAt: new Date(),
        },
        include: { items: true, deliveryAgent: true },
      });

      broadcastRealtimeEvent("ORDER_UPDATED", {
        orderId: reviewed.id,
        orderNumber: reviewed.orderNumber,
        rating: reviewed.rating,
      });

      return res.json({ success: true, order: reviewed });
    }

    if (action === "UPDATE_RIDER_LOCATION" && riderLat !== undefined && riderLng !== undefined) {
      if (!adminSession && !deliverySession) {
        if (authCustomer) {
          return res.status(403).json({ error: "Forbidden: Rider or Admin role required to update rider location." });
        }
        return res.status(401).json({ error: "Unauthorized: Rider or Admin session required." });
      }
      if (deliverySession && !adminSession && existing.deliveryAgentId && existing.deliveryAgentId !== deliverySession.id) {
        return res.status(403).json({ error: "Forbidden: Order is assigned to another delivery partner." });
      }
      if (["DELIVERED", "CANCELLED", "DELIVERY_FAILED"].includes(existing.status)) {
        return res.status(400).json({ error: "Delivery tracking has stopped because this order is no longer active." });
      }

      const latNum = Number(riderLat);
      const lngNum = Number(riderLng);
      if (Number.isNaN(latNum) || Number.isNaN(lngNum) || Math.abs(latNum) > 90 || Math.abs(lngNum) > 180) {
        return res.status(400).json({ error: "Invalid GPS coordinates." });
      }

      if (body.clientTimestamp && existing.riderLocationUpdatedAt) {
        const clientTime = new Date(body.clientTimestamp).getTime();
        if (!Number.isNaN(clientTime) && clientTime < new Date(existing.riderLocationUpdatedAt).getTime()) {
          return res.json({ success: true, ignoredOutOfOrder: true });
        }
      }

      const accuracyNum = body.riderAccuracy !== undefined && body.riderAccuracy !== null ? Number(body.riderAccuracy) : null;
      const headingNum = body.riderHeading !== undefined && body.riderHeading !== null ? Number(body.riderHeading) : null;
      const speedNum = body.riderSpeed !== undefined && body.riderSpeed !== null ? Number(body.riderSpeed) : null;

      const locUpdated = await prisma.order.update({
        where: { id: existing.id },
        data: {
          riderLat: latNum,
          riderLng: lngNum,
          ...(accuracyNum !== null && !Number.isNaN(accuracyNum) && { riderAccuracy: accuracyNum }),
          ...(headingNum !== null && !Number.isNaN(headingNum) && { riderHeading: headingNum }),
          ...(speedNum !== null && !Number.isNaN(speedNum) && { riderSpeed: speedNum }),
          riderLocationUpdatedAt: new Date(),
        },
      });

      const nearDestination =
        existing.status === "OUT_FOR_DELIVERY" &&
        existing.lat &&
        existing.lng &&
        calculateDistanceKm(latNum, lngNum, existing.lat, existing.lng) <= 0.08;

      broadcastRealtimeEvent("RIDER_LOCATION_UPDATED", {
        orderId: locUpdated.id,
        orderNumber: locUpdated.orderNumber,
        riderLat: locUpdated.riderLat,
        riderLng: locUpdated.riderLng,
        riderAccuracy: locUpdated.riderAccuracy,
        riderHeading: locUpdated.riderHeading,
        riderSpeed: locUpdated.riderSpeed,
        riderLocationUpdatedAt: locUpdated.riderLocationUpdatedAt,
        nearDestination: Boolean(nearDestination),
      });

      return res.json({ success: true, nearDestination: Boolean(nearDestination) });
    }

    if (action === "UPDATE_CUSTOMER_LOCATION" && body.customerLat !== undefined && body.customerLng !== undefined) {
      const cLat = Number(body.customerLat);
      const cLng = Number(body.customerLng);
      const realDistanceKm = calculateDistanceKm(
        UPAHAR_COORDINATES.lat,
        UPAHAR_COORDINATES.lng,
        cLat,
        cLng
      );

      const custUpdated = await prisma.order.update({
        where: { id: existing.id },
        data: {
          lat: cLat,
          lng: cLng,
          distanceKm: realDistanceKm,
        },
      });

      broadcastRealtimeEvent("ORDER_UPDATED", {
        orderId: custUpdated.id,
        orderNumber: custUpdated.orderNumber,
        customerLat: custUpdated.lat,
        customerLng: custUpdated.lng,
        distanceKm: custUpdated.distanceKm,
      });

      return res.json({ success: true, order: custUpdated, distanceKm: realDistanceKm });
    }

    // Strict RBAC for status & fulfillment updates
    const isCustomerRefused = action === "CUSTOMER_REFUSED";
    const isRiderDeliveryStatus =
      ["OUT_FOR_DELIVERY", "ARRIVED", "DELIVERED", "DELIVERY_FAILED"].includes(status) || isCustomerRefused;
    if (!adminSession) {
      if (!deliverySession) {
        if (authCustomer) {
          return res.status(403).json({ error: "Forbidden: Staff or Delivery Partner role required to update order status." });
        }
        return res.status(401).json({ error: "Unauthorized: Authentication required to update order." });
      }
      if (!isRiderDeliveryStatus) {
        return res.status(403).json({ error: "Forbidden: Only Admin/Kitchen can perform this order transition." });
      }
      if (existing.deliveryAgentId && existing.deliveryAgentId !== deliverySession.id) {
        return res.status(status === "OUT_FOR_DELIVERY" ? 409 : 403).json({
          error: "Forbidden: This delivery run is assigned to another rider.",
        });
      }
    }

    if (
      status === "OUT_FOR_DELIVERY" &&
      deliveryAgentId &&
      !adminOverride &&
      existing.deliveryAgentId &&
      existing.deliveryAgentId !== deliveryAgentId
    ) {
      return res.status(409).json({ error: "This delivery run was already claimed by another rider." });
    }

    if (status === "DELIVERED" && existing.orderType === "DELIVERY" && !adminOverride) {
      if (!enteredOtp) {
        return res.status(400).json({ error: "Delivery OTP is required to complete this order." });
      }
      if (String(enteredOtp).trim() !== existing.deliveryOtp.trim()) {
        return res.status(400).json({
          error: "Incorrect Delivery OTP! Please check the 4-digit OTP shown on the customer's phone.",
        });
      }
    }

    const updateData = {};
    if (status !== undefined) updateData.status = status;
    if (paymentMethod !== undefined) updateData.paymentMethod = paymentMethod;
    if (paymentStatus !== undefined) updateData.paymentStatus = paymentStatus;
    if (upiTransactionId !== undefined) updateData.upiTransactionId = upiTransactionId;
    if (paymentConfirmedBy !== undefined) updateData.paymentConfirmedBy = paymentConfirmedBy;
    if (estimatedTime !== undefined) updateData.estimatedTime = estimatedTime;
    if (rejectionReason !== undefined) updateData.rejectionReason = rejectionReason;
    const effectiveDeliveryAgentId =
      !adminSession && deliverySession ? deliverySession.id : deliveryAgentId;
    if (effectiveDeliveryAgentId !== undefined) {
      updateData.deliveryAgentId =
        effectiveDeliveryAgentId && String(effectiveDeliveryAgentId).trim() !== ""
          ? String(effectiveDeliveryAgentId).trim()
          : null;
    }

    if (status === "CANCELLED" || status === "DELIVERY_FAILED" || isCustomerRefused) {
      const settings = await prisma.restaurantSetting.findUnique({ where: { id: "default" } });
      const reasonType = isCustomerRefused
        ? "CUSTOMER_REFUSED"
        : status === "DELIVERY_FAILED"
        ? "DELIVERY_FAILED"
        : "VENDOR_REJECT";
      const outcome = calculateCancellationOutcome({ order: existing, settings, reasonType });
      updateData.status = status === "DELIVERY_FAILED" || isCustomerRefused ? "DELIVERY_FAILED" : "CANCELLED";
      updateData.cancelledAt = new Date();
      updateData.cancelledBy = isCustomerRefused ? "CUSTOMER_REFUSED" : status === "DELIVERY_FAILED" ? "RIDER" : "ADMIN";
      updateData.cancellationFee = outcome.cancellationFee;
      updateData.refundAmount = outcome.refundAmount;
      updateData.refundStatus = outcome.refundStatus;
      updateData.paymentStatus = outcome.paymentStatus;
      if (body.deliveryFailureReason || rejectionReason) {
        updateData.deliveryFailureReason = body.deliveryFailureReason || rejectionReason;
      }
    }

    if (status === "OUT_FOR_DELIVERY" && !existing.pickedUpAt) {
      updateData.pickedUpAt = new Date();
    }
    if (status === "ARRIVED" && !existing.arrivedAt) {
      updateData.arrivedAt = new Date();
    }

    if (status === "DELIVERED") {
      updateData.deliveredAt = new Date();
      updateData.paymentCollectedAt = new Date();
      updateData.paymentStatus = "PAID";
      if (!updateData.paymentConfirmedBy && !existing.paymentConfirmedBy) {
        updateData.paymentConfirmedBy =
          (paymentMethod || existing.paymentMethod) === "COD" ? "COD_CASH" : "RIDER_QR";
      }
    }

    const updated = await prisma.order.update({
      where: { id: existing.id },
      data: updateData,
      include: { items: true, deliveryAgent: true },
    });

    if (status === "CANCELLED" || status === "DELIVERY_FAILED" || isCustomerRefused) {
      await recordPaymentAudit({
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        action: isCustomerRefused ? "CUSTOMER_REFUSED_DELIVERY" : status === "DELIVERY_FAILED" ? "DELIVERY_FAILED" : "VENDOR_REJECTED",
        previousStatus: existing.paymentStatus,
        newStatus: updated.paymentStatus,
        amount: updated.refundAmount,
        actorRole: adminSession ? adminSession.role : "DELIVERY_AGENT",
        actorId: adminSession?.id || deliverySession?.id || null,
        details: `Fee: ₹${updated.cancellationFee}, Refund: ₹${updated.refundAmount} (${updated.refundStatus})`,
      });
      if (updated.deliveryAgentId && (status === "DELIVERY_FAILED" || isCustomerRefused)) {
        await prisma.deliveryAgent
          .update({ where: { id: updated.deliveryAgentId }, data: { status: "ACTIVE" } })
          .catch(() => null);
      }
    }

    if (status === "DELIVERED" && existing.status !== "DELIVERED") {
      await recordPaymentTransaction({
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        amount: updated.totalAmount,
        paymentMethod: updated.paymentMethod,
        gateway: updated.paymentMethod === "COD" ? "COD" : updated.paymentGateway || "UPI",
        gatewayPaymentId: `deliv_${updated.id}_${Date.now()}`,
        type: updated.paymentMethod === "COD" ? "COD_COLLECTION" : "PAYMENT",
        status: "PAID",
        performedBy: deliverySession?.id || adminSession?.email || "SYSTEM",
      }).catch(() => {});
      await recordPaymentAudit({
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        action: updated.paymentMethod === "COD" ? "COD_COLLECTED" : "ORDER_DELIVERED_PAID",
        previousStatus: existing.paymentStatus,
        newStatus: "PAID",
        amount: updated.totalAmount,
        actorRole: deliverySession ? "DELIVERY_AGENT" : adminSession?.role || "SYSTEM",
        actorId: deliverySession?.id || adminSession?.id || null,
      });
    }

    broadcastRealtimeEvent("ORDER_UPDATED", {
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      status: updated.status,
      estimatedTime: updated.estimatedTime,
      deliveryAgentId: updated.deliveryAgentId,
      deliveryAgent: updated.deliveryAgent,
      paymentMethod: updated.paymentMethod,
      paymentStatus: updated.paymentStatus,
      cancellationFee: updated.cancellationFee,
      refundAmount: updated.refundAmount,
      refundStatus: updated.refundStatus,
      totalAmount: updated.totalAmount,
    });

    if (status === "OUT_FOR_DELIVERY" && updated.deliveryAgentId) {
      const activeAgent = await prisma.deliveryAgent
        .update({
          where: { id: updated.deliveryAgentId },
          data: { status: "ON_DELIVERY" },
        })
        .catch(() => null);
      if (activeAgent) {
        broadcastRealtimeEvent("RIDER_STATUS_CHANGED", {
          agent: activeAgent,
          deliveryAgentId: activeAgent.id,
          cashInHand: activeAgent.cashInHand,
          totalDeliveries: activeAgent.totalDeliveries,
          totalEarnings: activeAgent.totalEarnings,
        });
      }
    }

    if (status === "OUT_FOR_DELIVERY" && !existing.pickedUpAt) {
      updateData.pickedUpAt = new Date();
    }
    if (status === "ARRIVED" && !existing.arrivedAt) {
      updateData.arrivedAt = new Date();
    }

    if (status === "DELIVERED") {
      broadcastRealtimeEvent("ORDER_DELIVERED", {
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        totalAmount: updated.totalAmount,
        paymentMethod: updated.paymentMethod,
        customerName: updated.customerName,
      });
    }

    const effectiveAgentId = deliveryAgentId || existing.deliveryAgentId;
    const finalPaymentMethod = updated.paymentMethod;
    if (status === "DELIVERED" && existing.status !== "DELIVERED" && effectiveAgentId) {
      const updatedAgent = await prisma.deliveryAgent.update({
        where: { id: effectiveAgentId },
        data: {
          totalDeliveries: { increment: 1 },
          totalEarnings: { increment: Math.max(20, updated.deliveryFee || 25) },
          ...(finalPaymentMethod === "COD" && {
            cashInHand: { increment: updated.totalAmount },
          }),
          status: "ACTIVE",
        },
      });

      broadcastRealtimeEvent("RIDER_STATUS_CHANGED", {
        agent: updatedAgent,
        deliveryAgentId: effectiveAgentId,
        cashInHand: updatedAgent.cashInHand,
        totalDeliveries: updatedAgent.totalDeliveries,
        totalEarnings: updatedAgent.totalEarnings,
      });
    }

    return res.json({ success: true, order: updated });
  } catch (error) {
    console.error("Error updating order:", error);
    return res.status(500).json({ error: "Failed to update order" });
  }
}

async function deleteOrder(req, res) {
  try {
    const [adminSession, deliverySession, authCustomer] = await Promise.all([
      getAdminSession(req),
      getDeliverySession(req),
      getAuthenticatedCustomer(req),
    ]);
    if (!adminSession) {
      if (deliverySession || authCustomer) {
        return res.status(403).json({ error: "Forbidden: Admin role required to delete orders" });
      }
      return res.status(401).json({ error: "Unauthorized: Admin session required" });
    }

    const { id } = req.params;
    const force = req.query.force === "true";
    const existing = await prisma.order.findFirst({
      where: { OR: [{ id: String(id) }, { orderNumber: String(id) }] },
    });
    if (!existing) {
      return res.status(404).json({ error: "Order not found" });
    }

    if (!force && !["CANCELLED", "DELIVERY_FAILED"].includes(existing.status)) {
      return res.status(400).json({ error: "Only rejected or cancelled orders can be deleted directly." });
    }

    await recordPaymentAudit({
      orderId: existing.id,
      orderNumber: existing.orderNumber,
      action: "ADMIN_ORDER_DELETED",
      previousStatus: existing.status,
      newStatus: "DELETED",
      amount: existing.totalAmount,
      actorRole: adminSession.role,
      actorId: adminSession.id,
      details: `Deleted rejected/cancelled order #${existing.orderNumber}`,
    }).catch(() => {});

    await prisma.order.delete({ where: { id: existing.id } });

    broadcastRealtimeEvent("ORDER_UPDATED", {
      orderId: existing.id,
      orderNumber: existing.orderNumber,
      isDeleted: true,
    });

    return res.json({ success: true, deletedId: existing.id });
  } catch (error) {
    console.error("Error deleting order:", error);
    return res.status(500).json({ error: "Failed to delete order" });
  }
}

async function clearTodayOrders(req, res) {
  try {
    const [adminSession, deliverySession, authCustomer] = await Promise.all([
      getAdminSession(req),
      getDeliverySession(req),
      getAuthenticatedCustomer(req),
    ]);
    if (!adminSession) {
      if (deliverySession || authCustomer) {
        return res.status(403).json({ error: "Forbidden: Admin role required to clear today's orders" });
      }
      return res.status(401).json({ error: "Unauthorized: Admin session required" });
    }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const result = await prisma.order.updateMany({
      where: { createdAt: { gte: startOfToday }, isArchived: false },
      data: { isArchived: true, archivedAt: new Date() },
    });

    broadcastRealtimeEvent("ORDER_UPDATED", {
      clearedToday: true,
      archivedCount: result.count,
    });

    return res.json({ success: true, archivedCount: result.count });
  } catch (error) {
    console.error("Error clearing today orders:", error);
    return res.status(500).json({ error: "Failed to clear today's orders" });
  }
}

async function getOrderHistory(req, res) {
  try {
    const [adminSession, deliverySession, authCustomer] = await Promise.all([
      getAdminSession(req),
      getDeliverySession(req),
      getAuthenticatedCustomer(req),
    ]);
    if (!adminSession) {
      if (deliverySession || authCustomer) {
        return res.status(403).json({ error: "Forbidden: Admin role required to view order history" });
      }
      return res.status(401).json({ error: "Unauthorized: Admin session required" });
    }

    const dateParam = req.query.date ? String(req.query.date).trim() : new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    const dayStart = new Date(`${dateParam}T00:00:00+05:30`);
    if (Number.isNaN(dayStart.getTime())) {
      return res.status(400).json({ error: "Invalid date format. Use YYYY-MM-DD." });
    }

    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    oneYearAgo.setHours(0, 0, 0, 0);
    if (dayStart < oneYearAgo) {
      return res.status(400).json({ error: "History is available for up to 1 year." });
    }

    const dayEnd = new Date(`${dateParam}T23:59:59.999+05:30`);

    const historyOrders = await prisma.order.findMany({
      where: {
        createdAt: { gte: dayStart, lte: dayEnd },
      },
      select: {
        id: true,
        orderNumber: true,
        customerName: true,
        customerPhone: true,
        orderType: true,
        status: true,
        paymentMethod: true,
        paymentStatus: true,
        totalAmount: true,
        isArchived: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    });

    const delivered = historyOrders.filter((o) => o.status === "DELIVERED");
    const deliveredRevenue = delivered.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    return res.json({
      date: dateParam,
      orders: historyOrders,
      summary: {
        totalOrders: historyOrders.length,
        deliveredCount: delivered.length,
        deliveredRevenue: Math.round(deliveredRevenue * 100) / 100,
        share15: Math.round(deliveredRevenue * 0.15 * 100) / 100,
        payout85: Math.round(deliveredRevenue * 0.85 * 100) / 100,
        share13: Math.round(deliveredRevenue * 0.15 * 100) / 100,
        payout87: Math.round(deliveredRevenue * 0.85 * 100) / 100,
      },
    });
  } catch (error) {
    console.error("Error fetching order history:", error);
    return res.status(500).json({ error: "Failed to fetch order history" });
  }
}

module.exports = {
  getOrders,
  createOrder,
  getOrderById,
  updateOrder,
  deleteOrder,
  clearTodayOrders,
  getOrderHistory,
};
