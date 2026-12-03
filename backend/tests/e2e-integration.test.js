const assert = require("assert");
const { io } = require("../../frontend/customer/node_modules/socket.io-client");

const BASE_URL = process.env.BACKEND_URL || "http://localhost:5000";

async function req(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  let data = null;
  const text = await res.text();
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}

async function runTests() {
  const results = [];
  const pass = (name) => {
    console.log(`✅ PASS: ${name}`);
    results.push({ name, ok: true });
  };
  const fail = (name, err) => {
    console.error(`❌ FAIL: ${name} ->`, err?.message || err);
    results.push({ name, ok: false, error: err?.message || String(err) });
  };

  let adminToken = "";
  let firstMenuItem = null;
  let testOrderId = "";
  let testOrderOtp = "";

  // 1. Health & Shared DB
  try {
    const r = await req("/health");
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.status, "ok");
    assert.strictEqual(r.data.database, "connected");
    pass("1. Backend /health & Supabase PostgreSQL connectivity");
  } catch (e) {
    fail("1. Backend /health & Supabase PostgreSQL connectivity", e);
  }

  // 2. Public Catalog
  try {
    const [w, c, m] = await Promise.all([
      req("/api/websites"),
      req("/api/categories"),
      req("/api/menu"),
    ]);
    assert.strictEqual(w.status, 200);
    assert.ok(Array.isArray(w.data.subsites) && w.data.subsites.length === 4);
    assert.strictEqual(c.status, 200);
    assert.strictEqual(m.status, 200);
    assert.ok(Array.isArray(m.data.items) && m.data.items.length > 0);
    firstMenuItem = m.data.items.find((i) => i.isAvailable) || m.data.items[0];
    pass("2. Public catalog (/api/websites, /api/categories, /api/menu)");
  } catch (e) {
    fail("2. Public catalog (/api/websites, /api/categories, /api/menu)", e);
  }

  // 3. RBAC & Unauthorized Access Checks
  try {
    const [statsRes, menuPostRes, restPutRes, contactGetRes] = await Promise.all([
      req("/api/orders?stats=true"),
      req("/api/menu", { method: "POST", body: JSON.stringify({ name: "Hack", price: 1 }) }),
      req("/api/restaurant", { method: "PUT", body: JSON.stringify({ isEmergencyClosed: true }) }),
      req("/api/contact"),
    ]);
    assert.strictEqual(statsRes.status, 401);
    assert.strictEqual(menuPostRes.status, 401);
    assert.strictEqual(restPutRes.status, 401);
    assert.strictEqual(contactGetRes.status, 401);
    pass("3. RBAC blocks unauthenticated admin/financial endpoints (401)");
  } catch (e) {
    fail("3. RBAC blocks unauthenticated admin/financial endpoints (401)", e);
  }

  // 4. Admin Login
  try {
    const r = await req("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: process.env.ADMIN_EMAIL || "admin@upahar.com",
        password: process.env.ADMIN_PASSWORD || "admin123",
      }),
    });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.data.success, true);
    assert.ok(r.data.token);
    adminToken = r.data.token;
    pass("4. Admin authentication & JWT token issuance");
  } catch (e) {
    fail("4. Admin authentication & JWT token issuance", e);
  }

  // 5. Validation: Out-of-radius (>7km) & Empty Cart
  try {
    const emptyRes = await req("/api/orders", {
      method: "POST",
      body: JSON.stringify({ customerName: "Test", customerPhone: "9876543210", items: [] }),
    });
    assert.strictEqual(emptyRes.status, 400);

    const farRes = await req("/api/orders", {
      method: "POST",
      body: JSON.stringify({
        customerName: "Far User",
        customerPhone: "9876543210",
        orderType: "DELIVERY",
        deliveryAddress: "Far away",
        lat: 18.2,
        lng: 83.8,
        simulatorBypassHours: true,
        items: [{ id: firstMenuItem.id, name: firstMenuItem.name, price: firstMenuItem.price, quantity: 3 }],
      }),
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.strictEqual(farRes.status, 400);
    pass("5. Order validation rejects empty cart & >7km delivery radius");
  } catch (e) {
    fail("5. Order validation rejects empty cart & >7km delivery radius", e);
  }

  // 6. Socket.IO Realtime + Full Order Lifecycle (Create -> UPI -> Cook -> Deliver -> Review)
  let socket = null;
  let receivedOrderCreated = false;
  try {
    socket = io(BASE_URL, {
      query: { panel: "admin" },
      transports: ["websocket", "polling"],
    });
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("Socket.IO connect timeout")), 4000);
      socket.on("connect", () => {
        clearTimeout(t);
        resolve();
      });
    });
    socket.on("ORDER_CREATED", (payload) => {
      if (payload?.orderNumber) receivedOrderCreated = true;
    });

    const createRes = await req("/api/orders", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        customerName: "E2E Test Customer",
        customerPhone: "9999988888",
        orderType: "DELIVERY",
        deliveryAddress: "ANITS Hostel Block 1",
        locality: "ANITS Campus & Hostels",
        lat: 17.9218,
        lng: 83.4256,
        paymentMethod: "COD",
        simulatorBypassHours: true,
        items: [{ id: firstMenuItem.id, name: firstMenuItem.name, price: firstMenuItem.price, quantity: 3 }],
      }),
    });
    assert.strictEqual(createRes.status, 200);
    assert.strictEqual(createRes.data.success, true);
    testOrderId = createRes.data.order.id;
    testOrderOtp = createRes.data.order.deliveryOtp;

    await new Promise((r) => setTimeout(r, 300));
    assert.strictEqual(receivedOrderCreated, true, "Socket.IO did not receive ORDER_CREATED");

    // Submit UPI UTR
    const upiRes = await req(`/api/orders/${testOrderId}`, {
      method: "PUT",
      body: JSON.stringify({ action: "SUBMIT_UPI_PAYMENT", upiTransactionId: "431592817264" }),
    });
    assert.strictEqual(upiRes.status, 200);
    assert.strictEqual(upiRes.data.order.paymentStatus, "VERIFICATION_PENDING");

    // Unauthenticated delivery update must be blocked (401)
    const unauthDeliverRes = await req(`/api/orders/${testOrderId}`, {
      method: "PUT",
      body: JSON.stringify({ status: "DELIVERED", enteredOtp: testOrderOtp }),
    });
    assert.strictEqual(unauthDeliverRes.status, 401);

    // Wrong OTP should be blocked (400)
    const badOtpRes = await req(`/api/orders/${testOrderId}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: "DELIVERED", enteredOtp: "0000" }),
    });
    assert.strictEqual(badOtpRes.status, 400);

    // Correct OTP completes delivery (200)
    const deliverRes = await req(`/api/orders/${testOrderId}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: "DELIVERED", enteredOtp: testOrderOtp }),
    });
    assert.strictEqual(deliverRes.status, 200);
    assert.strictEqual(deliverRes.data.order.status, "DELIVERED");
    assert.strictEqual(deliverRes.data.order.paymentStatus, "PAID");

    // Submit Review
    const revRes = await req(`/api/orders/${testOrderId}`, {
      method: "PUT",
      body: JSON.stringify({ action: "SUBMIT_REVIEW", rating: 5, deliveryRating: 5, reviewComment: "Great!" }),
    });
    assert.strictEqual(revRes.status, 200);
    assert.strictEqual(revRes.data.order.rating, 5);

    pass("6. Full Order Lifecycle + Socket.IO ORDER_CREATED + UPI + OTP Delivery + Review");
  } catch (e) {
    fail("6. Full Order Lifecycle + Socket.IO ORDER_CREATED + UPI + OTP Delivery + Review", e);
  } finally {
    if (socket) socket.disconnect();
  }

  // 7. Cancellation Workflow
  try {
    const cOrder = await req("/api/orders", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        customerName: "Cancel Test",
        customerPhone: "9999977777",
        orderType: "TAKEAWAY",
        simulatorBypassHours: true,
        items: [{ id: firstMenuItem.id, name: firstMenuItem.name, price: firstMenuItem.price, quantity: 1 }],
      }),
    });
    assert.strictEqual(cOrder.status, 200);
    const cid = cOrder.data.order.id;

    const cancelRes = await req(`/api/orders/${cid}`, {
      method: "PUT",
      body: JSON.stringify({ action: "CUSTOMER_CANCEL" }),
    });
    assert.strictEqual(cancelRes.status, 200);
    assert.strictEqual(cancelRes.data.order.status, "CANCELLED");
    pass("7. Customer self-cancellation while PENDING");
  } catch (e) {
    fail("7. Customer self-cancellation while PENDING", e);
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
  if (failed.length > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
