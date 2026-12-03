const crypto = require("crypto");
const { prisma } = require("../config/db");
const { broadcastRealtimeEvent } = require("../sockets");
const { getAdminSession, getAuthenticatedCustomer, getDeliverySession } = require("../middleware/auth");
const {
  verifyGatewaySignature,
  verifyWebhookSignature,
  recordPaymentTransaction,
  recordPaymentAudit,
} = require("../services/paymentService");

async function createPaymentOrder(req, res) {
  try {
    const { orderId, gateway = "SANDBOX" } = req.body || {};
    if (!orderId) {
      return res.status(400).json({ error: "orderId is required" });
    }

    const order = await prisma.order.findFirst({
      where: { OR: [{ id: String(orderId) }, { orderNumber: String(orderId) }] },
    });
    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    const [adminSession, authCustomer] = await Promise.all([
      getAdminSession(req),
      getAuthenticatedCustomer(req),
    ]);
    if (!adminSession && authCustomer && order.customerId && order.customerId !== authCustomer.id) {
      return res.status(403).json({ error: "Forbidden: Cannot initiate payment for another customer's order" });
    }

    if (order.paymentStatus === "PAID") {
      return res.status(409).json({ error: "Order is already paid" });
    }
    if (order.status === "CANCELLED") {
      return res.status(400).json({ error: "Cannot pay for a cancelled order" });
    }

    // Idempotent: reuse existing gatewayOrderId if already created
    const gatewayOrderId = order.gatewayOrderId || `order_${crypto.randomBytes(8).toString("hex")}`;
    if (!order.gatewayOrderId) {
      await prisma.order.update({
        where: { id: order.id },
        data: {
          gatewayOrderId,
          paymentGateway: String(gateway).toUpperCase(),
        },
      });

      await recordPaymentAudit({
        orderId: order.id,
        orderNumber: order.orderNumber,
        action: "PAYMENT_ORDER_CREATED",
        previousStatus: order.paymentStatus,
        newStatus: order.paymentStatus,
        amount: order.totalAmount,
        actorRole: adminSession ? adminSession.role : authCustomer ? "CUSTOMER" : "GUEST",
        actorId: adminSession?.id || authCustomer?.id || null,
        details: `Gateway order ${gatewayOrderId} (${gateway})`,
      });
    }

    return res.json({
      success: true,
      gatewayOrderId,
      amount: order.totalAmount,
      amountPaise: Math.round(order.totalAmount * 100),
      currency: "INR",
      orderId: order.id,
      orderNumber: order.orderNumber,
    });
  } catch (error) {
    console.error("Error creating payment order:", error);
    return res.status(500).json({ error: "Failed to create payment order" });
  }
}

async function verifyOnlinePayment(req, res) {
  try {
    const { orderId, gatewayOrderId, gatewayPaymentId, signature, gateway = "SANDBOX" } = req.body || {};
    if (!orderId || !gatewayOrderId || !gatewayPaymentId || !signature) {
      return res.status(400).json({ error: "orderId, gatewayOrderId, gatewayPaymentId, and signature are required" });
    }

    const order = await prisma.order.findFirst({
      where: { OR: [{ id: String(orderId) }, { orderNumber: String(orderId) }] },
    });
    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    // Prevent duplicate payment capture
    const existingTx = await prisma.paymentTransaction.findUnique({
      where: { gatewayPaymentId: String(gatewayPaymentId) },
    });
    if (existingTx || order.paymentStatus === "PAID") {
      return res.status(409).json({ error: "Duplicate payment: transaction already verified or order already paid" });
    }

    const isValid = verifyGatewaySignature({ gatewayOrderId, gatewayPaymentId, signature });
    if (!isValid) {
      await recordPaymentTransaction({
        orderId: order.id,
        orderNumber: order.orderNumber,
        amount: order.totalAmount,
        paymentMethod: "ONLINE",
        gateway: String(gateway).toUpperCase(),
        gatewayOrderId: String(gatewayOrderId),
        gatewayPaymentId: `${gatewayPaymentId}_invalid_${Date.now()}`,
        type: "PAYMENT",
        status: "FAILED",
        failureReason: "Invalid HMAC signature",
        performedBy: "GATEWAY_VERIFY",
      });
      await prisma.order.update({
        where: { id: order.id },
        data: { paymentStatus: "FAILED" },
      });
      await recordPaymentAudit({
        orderId: order.id,
        orderNumber: order.orderNumber,
        action: "PAYMENT_SIGNATURE_FAILED",
        previousStatus: order.paymentStatus,
        newStatus: "FAILED",
        amount: order.totalAmount,
        actorRole: "SYSTEM",
        details: `Invalid signature for ${gatewayPaymentId}`,
      });
      broadcastRealtimeEvent("ORDER_UPDATED", {
        orderId: order.id,
        orderNumber: order.orderNumber,
        paymentStatus: "FAILED",
      });
      return res.status(400).json({ error: "Invalid payment signature" });
    }

    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        paymentMethod: "ONLINE",
        paymentStatus: "PAID",
        paymentGateway: String(gateway).toUpperCase(),
        gatewayOrderId: String(gatewayOrderId),
        gatewayPaymentId: String(gatewayPaymentId),
        paymentConfirmedBy: "GATEWAY_HMAC",
        paymentCollectedAt: new Date(),
      },
      include: { items: true, deliveryAgent: true },
    });

    await recordPaymentTransaction({
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      amount: updated.totalAmount,
      paymentMethod: "ONLINE",
      gateway: String(gateway).toUpperCase(),
      gatewayOrderId: String(gatewayOrderId),
      gatewayPaymentId: String(gatewayPaymentId),
      type: "PAYMENT",
      status: "PAID",
      performedBy: "GATEWAY_HMAC",
    });

    await recordPaymentAudit({
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      action: "PAYMENT_VERIFIED",
      previousStatus: order.paymentStatus,
      newStatus: "PAID",
      amount: updated.totalAmount,
      actorRole: "GATEWAY",
      actorId: String(gatewayPaymentId),
      details: `Verified online payment ${gatewayPaymentId}`,
    });

    broadcastRealtimeEvent("ORDER_UPDATED", {
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      paymentMethod: updated.paymentMethod,
      paymentStatus: updated.paymentStatus,
      gatewayPaymentId: updated.gatewayPaymentId,
    });

    return res.json({ success: true, order: updated });
  } catch (error) {
    console.error("Error verifying payment:", error);
    return res.status(500).json({ error: "Failed to verify payment" });
  }
}

async function handlePaymentWebhook(req, res) {
  try {
    const signature = req.headers["x-upahar-signature"];
    if (!verifyWebhookSignature(req.body, signature)) {
      return res.status(401).json({ error: "Invalid webhook signature" });
    }

    const { event, orderId, gatewayOrderId, gatewayPaymentId, refundId, failureReason, amount } = req.body || {};
    const order = await prisma.order.findFirst({
      where: orderId
        ? { OR: [{ id: String(orderId) }, { orderNumber: String(orderId) }] }
        : { gatewayOrderId: String(gatewayOrderId || "") },
    });

    if (!order) {
      return res.status(404).json({ error: "Order not found for webhook" });
    }

    if (event === "payment.captured") {
      if (order.paymentStatus === "PAID") {
        return res.json({ success: true, deduplicated: true, order });
      }
      const updated = await prisma.order.update({
        where: { id: order.id },
        data: {
          paymentMethod: "ONLINE",
          paymentStatus: "PAID",
          gatewayOrderId: gatewayOrderId ? String(gatewayOrderId) : order.gatewayOrderId,
          gatewayPaymentId: gatewayPaymentId ? String(gatewayPaymentId) : order.gatewayPaymentId,
          paymentConfirmedBy: "GATEWAY_WEBHOOK",
          paymentCollectedAt: new Date(),
        },
      });
      await recordPaymentTransaction({
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        amount: amount || updated.totalAmount,
        paymentMethod: "ONLINE",
        gateway: "WEBHOOK",
        gatewayOrderId: updated.gatewayOrderId,
        gatewayPaymentId: updated.gatewayPaymentId || `wh_${Date.now()}`,
        type: "PAYMENT",
        status: "PAID",
        rawPayload: req.body,
        performedBy: "WEBHOOK",
      }).catch(() => {});
      await recordPaymentAudit({
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        action: "WEBHOOK_PAYMENT_CAPTURED",
        previousStatus: order.paymentStatus,
        newStatus: "PAID",
        amount: amount || updated.totalAmount,
        actorRole: "WEBHOOK",
      });
      broadcastRealtimeEvent("ORDER_UPDATED", {
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        paymentStatus: "PAID",
      });
      return res.json({ success: true, order: updated });
    }

    if (event === "payment.failed") {
      const updated = await prisma.order.update({
        where: { id: order.id },
        data: { paymentStatus: "FAILED" },
      });
      await recordPaymentTransaction({
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        amount: amount || updated.totalAmount,
        paymentMethod: "ONLINE",
        gateway: "WEBHOOK",
        gatewayOrderId: gatewayOrderId || order.gatewayOrderId,
        gatewayPaymentId: gatewayPaymentId ? `${gatewayPaymentId}_fail_${Date.now()}` : `wh_fail_${Date.now()}`,
        type: "PAYMENT",
        status: "FAILED",
        failureReason: failureReason || "Gateway payment failed",
        rawPayload: req.body,
        performedBy: "WEBHOOK",
      });
      await recordPaymentAudit({
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        action: "WEBHOOK_PAYMENT_FAILED",
        previousStatus: order.paymentStatus,
        newStatus: "FAILED",
        amount: amount || updated.totalAmount,
        actorRole: "WEBHOOK",
        details: failureReason || "Payment failed",
      });
      broadcastRealtimeEvent("ORDER_UPDATED", {
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        paymentStatus: "FAILED",
      });
      return res.json({ success: true, order: updated });
    }

    if (event === "refund.processed") {
      if (order.paymentStatus === "REFUNDED") {
        return res.json({ success: true, deduplicated: true, order });
      }
      const refAmt = Number(amount || order.refundAmount || order.totalAmount);
      const updated = await prisma.order.update({
        where: { id: order.id },
        data: {
          paymentStatus: "REFUNDED",
          refundStatus: "REFUNDED",
          refundAmount: refAmt,
          refundId: refundId ? String(refundId) : `rfnd_${Date.now()}`,
          refundedAt: new Date(),
        },
      });
      await recordPaymentAudit({
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        action: "WEBHOOK_REFUND_PROCESSED",
        previousStatus: order.paymentStatus,
        newStatus: "REFUNDED",
        amount: refAmt,
        actorRole: "WEBHOOK",
        details: updated.refundId,
      });
      broadcastRealtimeEvent("ORDER_UPDATED", {
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        paymentStatus: "REFUNDED",
        refundStatus: "REFUNDED",
        refundAmount: updated.refundAmount,
      });
      return res.json({ success: true, order: updated });
    }

    return res.json({ success: true, ignored: true, event });
  } catch (error) {
    console.error("Webhook error:", error);
    return res.status(500).json({ error: "Webhook processing failed" });
  }
}

async function processRefund(req, res) {
  try {
    const [adminSession, deliverySession, authCustomer] = await Promise.all([
      getAdminSession(req),
      getDeliverySession(req),
      getAuthenticatedCustomer(req),
    ]);
    if (!adminSession) {
      if (deliverySession || authCustomer) {
        return res.status(403).json({ error: "Forbidden: Admin role required to process refunds" });
      }
      return res.status(401).json({ error: "Unauthorized: Admin session required" });
    }

    const { orderId, amount, reason } = req.body || {};
    if (!orderId) {
      return res.status(400).json({ error: "orderId is required" });
    }

    const order = await prisma.order.findFirst({
      where: { OR: [{ id: String(orderId) }, { orderNumber: String(orderId) }] },
    });
    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }
    if (order.paymentStatus === "REFUNDED") {
      return res.status(409).json({ error: "Refund already processed for this order" });
    }
    if (!["PAID", "REFUND_PENDING"].includes(order.paymentStatus)) {
      return res.status(400).json({ error: "Order has no paid online amount eligible for refund" });
    }

    const eligibleAmount =
      amount !== undefined
        ? Math.min(order.totalAmount, Math.max(0, Number(amount)))
        : order.refundAmount > 0
        ? order.refundAmount
        : Math.max(0, order.totalAmount - (order.cancellationFee || 0));

    const refundId = `rfnd_${crypto.randomBytes(6).toString("hex")}`;
    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: "REFUNDED",
        refundStatus: "REFUNDED",
        refundAmount: eligibleAmount,
        refundId,
        refundedAt: new Date(),
      },
      include: { items: true, deliveryAgent: true },
    });

    await recordPaymentTransaction({
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      amount: eligibleAmount,
      paymentMethod: updated.paymentMethod,
      gateway: updated.paymentGateway || "SANDBOX",
      gatewayOrderId: updated.gatewayOrderId,
      gatewayPaymentId: refundId,
      type: "REFUND",
      status: "REFUNDED",
      failureReason: reason || null,
      performedBy: adminSession.email,
    });

    await recordPaymentAudit({
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      action: "ADMIN_REFUND_PROCESSED",
      previousStatus: order.paymentStatus,
      newStatus: "REFUNDED",
      amount: eligibleAmount,
      actorRole: adminSession.role,
      actorId: adminSession.id,
      details: reason || `Refund ${refundId} processed`,
    });

    broadcastRealtimeEvent("ORDER_UPDATED", {
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      paymentStatus: "REFUNDED",
      refundStatus: "REFUNDED",
      refundAmount: eligibleAmount,
      refundId,
    });

    return res.json({ success: true, order: updated, refundId, refundAmount: eligibleAmount });
  } catch (error) {
    console.error("Refund error:", error);
    return res.status(500).json({ error: "Failed to process refund" });
  }
}

async function getTransactions(req, res) {
  try {
    const [adminSession, deliverySession, authCustomer] = await Promise.all([
      getAdminSession(req),
      getDeliverySession(req),
      getAuthenticatedCustomer(req),
    ]);

    if (!adminSession && !authCustomer) {
      if (deliverySession) {
        return res.status(403).json({ error: "Forbidden: Delivery partners cannot access financial ledgers" });
      }
      return res.status(401).json({ error: "Unauthorized: Authentication required" });
    }

    const { orderId } = req.query;
    const where = {};

    if (orderId) {
      const order = await prisma.order.findFirst({
        where: { OR: [{ id: String(orderId) }, { orderNumber: String(orderId) }] },
        select: { id: true, customerId: true },
      });
      if (!order) return res.status(404).json({ error: "Order not found" });
      if (!adminSession && authCustomer && order.customerId !== authCustomer.id) {
        return res.status(403).json({ error: "Forbidden: Cannot view another customer's transactions" });
      }
      where.orderId = order.id;
    } else if (!adminSession && authCustomer) {
      const custOrders = await prisma.order.findMany({
        where: { customerId: authCustomer.id },
        select: { id: true },
      });
      where.orderId = { in: custOrders.map((o) => o.id) };
    }

    const [transactions, auditLogs] = await Promise.all([
      prisma.paymentTransaction.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      adminSession
        ? prisma.paymentAuditLog.findMany({
            where,
            orderBy: { createdAt: "desc" },
            take: 100,
          })
        : Promise.resolve([]),
    ]);

    return res.json({ transactions, auditLogs });
  } catch (error) {
    console.error("Error fetching transactions:", error);
    return res.status(500).json({ error: "Failed to fetch transactions" });
  }
}

module.exports = {
  createPaymentOrder,
  verifyOnlinePayment,
  handlePaymentWebhook,
  processRefund,
  getTransactions,
};
