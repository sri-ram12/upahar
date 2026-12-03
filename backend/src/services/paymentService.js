const crypto = require("crypto");
const { prisma } = require("../config/db");

function getGatewaySecret() {
  return (
    process.env.PAYMENT_GATEWAY_SECRET ||
    "upahar_sandbox_gateway_secret_2026"
  ).trim();
}

function getWebhookSecret() {
  return (
    process.env.PAYMENT_WEBHOOK_SECRET ||
    getGatewaySecret()
  ).trim();
}

function signGatewayPayload(gatewayOrderId, gatewayPaymentId) {
  return crypto
    .createHmac("sha256", getGatewaySecret())
    .update(`${gatewayOrderId}|${gatewayPaymentId}`)
    .digest("hex");
}

function verifyGatewaySignature({ gatewayOrderId, gatewayPaymentId, signature }) {
  if (!gatewayOrderId || !gatewayPaymentId || !signature) return false;
  const expected = signGatewayPayload(gatewayOrderId, gatewayPaymentId);
  const sigBuf = Buffer.from(String(signature), "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

function signWebhookBody(rawBody) {
  const payload = typeof rawBody === "string" ? rawBody : JSON.stringify(rawBody || {});
  return crypto.createHmac("sha256", getWebhookSecret()).update(payload).digest("hex");
}

function verifyWebhookSignature(rawBody, signature) {
  if (!signature) return false;
  const expected = signWebhookBody(rawBody);
  const sigBuf = Buffer.from(String(signature), "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

/**
 * Calculates cancellation eligibility, fee, and refund amount based on order status & admin policies.
 */
function calculateCancellationOutcome({ order, settings, reasonType }) {
  const totalAmount = Number(order.totalAmount || 0);
  const isOnlinePaid =
    order.paymentStatus === "PAID" &&
    ["UPI", "ONLINE", "QR_ON_DELIVERY"].includes(String(order.paymentMethod || "").toUpperCase());

  if (reasonType === "VENDOR_REJECT" || reasonType === "DELIVERY_FAILED") {
    return {
      allowed: true,
      cancellationFee: 0,
      refundAmount: isOnlinePaid ? totalAmount : 0,
      refundStatus: isOnlinePaid ? "REFUND_PENDING" : "NONE",
      paymentStatus: isOnlinePaid ? "REFUND_PENDING" : order.paymentStatus,
    };
  }

  if (reasonType === "CUSTOMER_REFUSED") {
    const pct = Number(settings?.cancelFeeOutForDeliveryPercent ?? 100);
    const fee = Math.round(((totalAmount * Math.min(100, Math.max(0, pct))) / 100) * 100) / 100;
    const refundAmount = isOnlinePaid ? Math.max(0, Math.round((totalAmount - fee) * 100) / 100) : 0;
    return {
      allowed: true,
      cancellationFee: fee,
      refundAmount,
      refundStatus: isOnlinePaid && refundAmount > 0 ? "REFUND_PENDING" : "NONE",
      paymentStatus: isOnlinePaid && refundAmount > 0 ? "REFUND_PENDING" : order.paymentStatus,
    };
  }

  // CUSTOMER_CANCEL
  const st = String(order.status || "PENDING").toUpperCase();
  if (st === "CANCELLED" || st === "DELIVERED" || st === "OUT_FOR_DELIVERY" || st === "ARRIVED" || st === "DELIVERY_FAILED") {
    return {
      allowed: false,
      error:
        st === "CANCELLED"
          ? "Order is already cancelled."
          : "Order is already out for delivery or completed and cannot be cancelled.",
    };
  }

  if (st !== "PENDING" && !settings?.allowCancelAfterConfirm) {
    return {
      allowed: false,
      error: "Kitchen has already accepted or started cooking this order. Please call +91 9885455342 to request cancellation.",
    };
  }

  let pct = Number(settings?.cancelFeePendingPercent ?? 0);
  if (st === "CONFIRMED") pct = Number(settings?.cancelFeeConfirmedPercent ?? 25);
  if (st === "PREPARING" || st === "FOOD_READY") pct = Number(settings?.cancelFeePreparingPercent ?? 50);

  const fee = Math.round(((totalAmount * Math.min(100, Math.max(0, pct))) / 100) * 100) / 100;
  const refundAmount = isOnlinePaid ? Math.max(0, Math.round((totalAmount - fee) * 100) / 100) : 0;

  return {
    allowed: true,
    cancellationFee: fee,
    refundAmount,
    refundStatus: isOnlinePaid && refundAmount > 0 ? "REFUND_PENDING" : "NONE",
    paymentStatus: isOnlinePaid && refundAmount > 0 ? "REFUND_PENDING" : order.paymentStatus,
  };
}

async function recordPaymentTransaction({
  orderId,
  orderNumber,
  amount,
  paymentMethod,
  gateway = "SANDBOX",
  gatewayOrderId = null,
  gatewayPaymentId = null,
  idempotencyKey = null,
  type = "PAYMENT",
  status = "PENDING",
  failureReason = null,
  rawPayload = null,
  performedBy = null,
}) {
  return prisma.paymentTransaction.create({
    data: {
      orderId,
      orderNumber,
      amount: Number(amount || 0),
      paymentMethod: paymentMethod || "COD",
      gateway,
      gatewayOrderId,
      gatewayPaymentId,
      idempotencyKey,
      type,
      status,
      failureReason,
      rawPayload: rawPayload ? JSON.stringify(rawPayload) : null,
      performedBy,
    },
  });
}

async function recordPaymentAudit({
  orderId,
  orderNumber,
  action,
  previousStatus = null,
  newStatus = null,
  amount = null,
  actorRole = "SYSTEM",
  actorId = null,
  details = null,
}) {
  return prisma.paymentAuditLog.create({
    data: {
      orderId,
      orderNumber,
      action,
      previousStatus,
      newStatus,
      amount: amount !== null && amount !== undefined ? Number(amount) : null,
      actorRole,
      actorId,
      details,
    },
  });
}

module.exports = {
  getGatewaySecret,
  getWebhookSecret,
  signGatewayPayload,
  verifyGatewaySignature,
  signWebhookBody,
  verifyWebhookSignature,
  calculateCancellationOutcome,
  recordPaymentTransaction,
  recordPaymentAudit,
};
