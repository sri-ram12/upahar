const assert = require("assert");
const { signGatewayPayload, signWebhookBody } = require("../src/services/paymentService");

const BASE_URL = process.env.BACKEND_URL || "http://localhost:5000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@upahar.com";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin123";

async function req(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

async function runTests() {
  let passed = 0;
  let failed = 0;
  const pass = (name) => {
    passed++;
    console.log(`✅ PASS: ${name}`);
  };
  const fail = (name, err) => {
    failed++;
    console.error(`❌ FAIL: ${name} -> ${err?.message || err}`);
  };

  // Setup: Admin login & first available menu item
  const loginRes = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  assert.strictEqual(loginRes.status, 200, "Admin login failed");
  const adminToken = loginRes.data.token;

  const menuRes = await req("/api/menu");
  const item = menuRes.data.items.find((i) => i.isAvailable);
  assert.ok(item, "No available menu item found");

  // 1. Duplicate Order Prevention via Idempotency Key
  try {
    const idemKey = `idem_${Date.now()}`;
    const payload = {
      customerName: "Payment Sandbox User",
      customerPhone: "9999912345",
      orderType: "DELIVERY",
      deliveryAddress: "ANITS Campus",
      locality: "ANITS Campus & Hostels",
      lat: 17.9218,
      lng: 83.4256,
      paymentMethod: "ONLINE",
      idempotencyKey: idemKey,
      simulatorBypassHours: true,
      items: [{ id: item.id, name: item.name, price: item.price, quantity: 3 }],
    };
    const r1 = await req("/api/orders", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify(payload),
    });
    const r2 = await req("/api/orders", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify(payload),
    });
    assert.strictEqual(r1.status, 200);
    assert.strictEqual(r2.status, 200);
    assert.strictEqual(r2.data.deduplicated, true);
    assert.strictEqual(r1.data.order.id, r2.data.order.id);
    pass("1. Duplicate order prevention via idempotencyKey");
  } catch (e) {
    fail("1. Duplicate order prevention via idempotencyKey", e);
  }

  // 2. Online Payment Order + HMAC Signature Verification + Duplicate Payment Block
  let onlineOrderId;
  try {
    const createOrd = await req("/api/orders", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        customerName: "Online Pay Sandbox",
        customerPhone: "9999912346",
        orderType: "DELIVERY",
        deliveryAddress: "ANITS Campus",
        locality: "ANITS Campus & Hostels",
        lat: 17.9218,
        lng: 83.4256,
        paymentMethod: "ONLINE",
        simulatorBypassHours: true,
        items: [{ id: item.id, name: item.name, price: item.price, quantity: 3 }],
      }),
    });
    onlineOrderId = createOrd.data.order.id;

    const gwRes = await req("/api/payments/create-order", {
      method: "POST",
      body: JSON.stringify({ orderId: onlineOrderId, gateway: "SANDBOX" }),
    });
    assert.strictEqual(gwRes.status, 200);
    const { gatewayOrderId } = gwRes.data;
    assert.ok(gatewayOrderId);

    // Invalid signature must fail (400) & mark FAILED
    const badVerify = await req("/api/payments/verify", {
      method: "POST",
      body: JSON.stringify({
        orderId: onlineOrderId,
        gatewayOrderId,
        gatewayPaymentId: `pay_bad_${Date.now()}`,
        signature: "invalid_sig",
      }),
    });
    assert.strictEqual(badVerify.status, 400);

    // Valid HMAC signature must succeed (200) -> PAID
    const gwPayId = `pay_ok_${Date.now()}`;
    const validSig = signGatewayPayload(gatewayOrderId, gwPayId);
    const goodVerify = await req("/api/payments/verify", {
      method: "POST",
      body: JSON.stringify({
        orderId: onlineOrderId,
        gatewayOrderId,
        gatewayPaymentId: gwPayId,
        signature: validSig,
      }),
    });
    assert.strictEqual(goodVerify.status, 200);
    assert.strictEqual(goodVerify.data.order.paymentStatus, "PAID");

    // Duplicate payment capture must return 409
    const dupVerify = await req("/api/payments/verify", {
      method: "POST",
      body: JSON.stringify({
        orderId: onlineOrderId,
        gatewayOrderId,
        gatewayPaymentId: gwPayId,
        signature: validSig,
      }),
    });
    assert.strictEqual(dupVerify.status, 409);

    pass("2. Online payment HMAC verification, failed signature (400), & duplicate block (409)");
  } catch (e) {
    fail("2. Online payment HMAC verification, failed signature (400), & duplicate block (409)", e);
  }

  // 3. Configurable Cancellation Fee + Refund Workflow + RBAC Protection
  try {
    // Enable cancellation after confirm with 20% fee
    await req("/api/restaurant", {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ allowCancelAfterConfirm: true, cancelFeeConfirmedPercent: 20 }),
    });

    await req(`/api/orders/${onlineOrderId}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: "CONFIRMED" }),
    });

    const cancelRes = await req(`/api/orders/${onlineOrderId}`, {
      method: "PUT",
      body: JSON.stringify({ action: "CUSTOMER_CANCEL", rejectionReason: "Sandbox cancel test" }),
    });
    assert.strictEqual(cancelRes.status, 200);
    assert.strictEqual(cancelRes.data.order.paymentStatus, "REFUND_PENDING");
    assert.strictEqual(cancelRes.data.order.refundStatus, "REFUND_PENDING");
    assert.ok(cancelRes.data.order.cancellationFee > 0);
    assert.ok(cancelRes.data.order.refundAmount > 0);

    // Unauthenticated refund must be 401
    const unauthRefund = await req("/api/payments/refund", {
      method: "POST",
      body: JSON.stringify({ orderId: onlineOrderId }),
    });
    assert.strictEqual(unauthRefund.status, 401);

    // Admin processes refund -> REFUNDED
    const refundRes = await req("/api/payments/refund", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ orderId: onlineOrderId, reason: "Customer cancelled after confirm" }),
    });
    assert.strictEqual(refundRes.status, 200);
    assert.strictEqual(refundRes.data.order.paymentStatus, "REFUNDED");
    assert.strictEqual(refundRes.data.order.refundStatus, "REFUNDED");

    // Duplicate refund -> 409
    const dupRefund = await req("/api/payments/refund", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ orderId: onlineOrderId }),
    });
    assert.strictEqual(dupRefund.status, 409);

    // Restore default policy
    await req("/api/restaurant", {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ allowCancelAfterConfirm: false }),
    });

    pass("3. Configurable cancellation fee (20%), REFUND_PENDING -> REFUNDED & RBAC (401/409)");
  } catch (e) {
    fail("3. Configurable cancellation fee (20%), REFUND_PENDING -> REFUNDED & RBAC (401/409)", e);
  }

  // 4. Webhook Signature Verification + Payment/Refund Events
  try {
    const whOrderRes = await req("/api/orders", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        customerName: "Webhook Sandbox",
        customerPhone: "9999912347",
        orderType: "DELIVERY",
        deliveryAddress: "ANITS Campus",
        locality: "ANITS Campus & Hostels",
        lat: 17.9218,
        lng: 83.4256,
        paymentMethod: "ONLINE",
        simulatorBypassHours: true,
        items: [{ id: item.id, name: item.name, price: item.price, quantity: 3 }],
      }),
    });
    const whOrderId = whOrderRes.data.order.id;

    // Invalid webhook signature -> 401
    const badWh = await req("/api/payments/webhook", {
      method: "POST",
      headers: { "x-upahar-signature": "bad" },
      body: JSON.stringify({ event: "payment.captured", orderId: whOrderId }),
    });
    assert.strictEqual(badWh.status, 401);

    // Valid webhook payment.captured -> PAID
    const capBody = { event: "payment.captured", orderId: whOrderId, gatewayPaymentId: `wh_pay_${Date.now()}` };
    const capRes = await req("/api/payments/webhook", {
      method: "POST",
      headers: { "x-upahar-signature": signWebhookBody(capBody) },
      body: JSON.stringify(capBody),
    });
    assert.strictEqual(capRes.status, 200);
    assert.strictEqual(capRes.data.order.paymentStatus, "PAID");

    // Valid webhook refund.processed -> REFUNDED
    const refBody = { event: "refund.processed", orderId: whOrderId, refundId: `rfnd_wh_${Date.now()}` };
    const refRes = await req("/api/payments/webhook", {
      method: "POST",
      headers: { "x-upahar-signature": signWebhookBody(refBody) },
      body: JSON.stringify(refBody),
    });
    assert.strictEqual(refRes.status, 200);
    assert.strictEqual(refRes.data.order.paymentStatus, "REFUNDED");

    pass("4. Webhook HMAC signature verification (401 on invalid) & payment.captured / refund.processed");
  } catch (e) {
    fail("4. Webhook HMAC signature verification (401 on invalid) & payment.captured / refund.processed", e);
  }

  // 5. Delivery Failure, Customer Refusal & Transaction Audit Ledger
  try {
    const dfOrderRes = await req("/api/orders", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        customerName: "Delivery Fail Sandbox",
        customerPhone: "9999912348",
        orderType: "DELIVERY",
        deliveryAddress: "ANITS Campus",
        locality: "ANITS Campus & Hostels",
        lat: 17.9218,
        lng: 83.4256,
        paymentMethod: "COD",
        simulatorBypassHours: true,
        items: [{ id: item.id, name: item.name, price: item.price, quantity: 3 }],
      }),
    });
    const dfOrderId = dfOrderRes.data.order.id;

    const refuseRes = await req(`/api/orders/${dfOrderId}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action: "CUSTOMER_REFUSED", deliveryFailureReason: "Customer refused at gate" }),
    });
    assert.strictEqual(refuseRes.status, 200);
    assert.strictEqual(refuseRes.data.order.status, "DELIVERY_FAILED");

    // Unauthenticated ledger access -> 401
    const unauthTx = await req("/api/payments/transactions");
    assert.strictEqual(unauthTx.status, 401);

    // Admin ledger access -> 200 with transactions & auditLogs
    const adminTx = await req(`/api/payments/transactions?orderId=${onlineOrderId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.strictEqual(adminTx.status, 200);
    assert.ok(adminTx.data.transactions.length >= 2);
    assert.ok(adminTx.data.auditLogs.length >= 3);

    pass("5. Delivery failure / Customer refusal & Transaction + Audit Log ledger");
  } catch (e) {
    fail("5. Delivery failure / Customer refusal & Transaction + Audit Log ledger", e);
  }

  console.log(`\nPayment Integration Summary: ${passed}/${passed + failed} passed.`);
  process.exit(failed > 0 ? 1 : 0);
}

runTests();
