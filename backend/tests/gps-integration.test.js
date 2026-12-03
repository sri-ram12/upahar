const assert = require("assert");
const { io } = require("../../frontend/customer/node_modules/socket.io-client");

const BASE_URL = process.env.BACKEND_URL || "http://localhost:5000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "admin@upahar.com";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin123";

async function req(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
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

  // 1. Road Route & Caching (/api/location/route)
  try {
    const r1 = await req(
      "/api/location/route?originLat=17.9254&originLng=83.4246&destLat=17.9218&destLng=83.4256"
    );
    assert.strictEqual(r1.status, 200);
    assert.ok(Array.isArray(r1.data.coordinates) && r1.data.coordinates.length >= 2);
    assert.ok(r1.data.etaMinutes >= 1);
    assert.ok(r1.data.distanceKm >= 0);

    const r2 = await req(
      "/api/location/route?originLat=17.9254&originLng=83.4246&destLat=17.9218&destLng=83.4256"
    );
    assert.strictEqual(r2.status, 200);
    assert.strictEqual(r2.data.cached, true);
    pass("1. Road routing (/api/location/route) returns polyline, ETA, steps & caches");
  } catch (e) {
    fail("1. Road routing (/api/location/route) returns polyline, ETA, steps & caches", e);
  }

  // 2. Geocoding (/api/location/geocode)
  try {
    const rev = await req("/api/location/geocode?lat=17.9254&lng=83.4246");
    assert.strictEqual(rev.status, 200);
    assert.ok(typeof rev.data.address === "string");
    pass("2. Reverse geocoding (/api/location/geocode) responds cleanly");
  } catch (e) {
    fail("2. Reverse geocoding (/api/location/geocode) responds cleanly", e);
  }

  // 3. GPS Telemetry Validation, Out-of-Order Check, Proximity Arrival & Terminal Privacy
  let socket;
  try {
    const loginRes = await req("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const adminToken = loginRes.data.token;

    const menuRes = await req("/api/menu");
    const item = menuRes.data.items.find((i) => i.isAvailable);

    const createOrd = await req("/api/orders", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        customerName: "GPS Test Customer",
        customerPhone: "9999977777",
        orderType: "DELIVERY",
        deliveryAddress: "Flat 204, Sri Sai Residency, ANITS Road",
        locality: "ANITS Campus & Hostels",
        lat: 17.9218,
        lng: 83.4256,
        paymentMethod: "COD",
        simulatorBypassHours: true,
        items: [{ id: item.id, name: item.name, price: item.price, quantity: 3 }],
      }),
    });
    const order = createOrd.data.order;

    // Move to OUT_FOR_DELIVERY
    await req(`/api/orders/${order.id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: "OUT_FOR_DELIVERY" }),
    });

    // Unauthenticated GPS update -> 401
    const unauthGps = await req(`/api/orders/${order.id}`, {
      method: "PUT",
      body: JSON.stringify({ action: "UPDATE_RIDER_LOCATION", riderLat: 17.923, riderLng: 83.425 }),
    });
    assert.strictEqual(unauthGps.status, 401);

    // Invalid coordinates -> 400
    const badCoords = await req(`/api/orders/${order.id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action: "UPDATE_RIDER_LOCATION", riderLat: 999, riderLng: 83.425 }),
    });
    assert.strictEqual(badCoords.status, 400);

    // Listen on Socket.IO for RIDER_LOCATION_UPDATED
    let socketGps = null;
    socket = io(BASE_URL, { transports: ["websocket"] });
    await new Promise((resolve) => socket.on("connect", resolve));
    socket.on("RIDER_LOCATION_UPDATED", (p) => {
      if (p.orderId === order.id) socketGps = p;
    });

    // Valid GPS update near destination (<= 80m) with heading & accuracy
    const goodGps = await req(`/api/orders/${order.id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        action: "UPDATE_RIDER_LOCATION",
        riderLat: 17.9218,
        riderLng: 83.4256,
        riderHeading: 145,
        riderSpeed: 6.5,
        riderAccuracy: 8,
        clientTimestamp: new Date().toISOString(),
      }),
    });
    assert.strictEqual(goodGps.status, 200);
    assert.strictEqual(goodGps.data.nearDestination, true);

    await new Promise((r) => setTimeout(r, 250));
    assert.ok(socketGps, "Socket.IO did not emit RIDER_LOCATION_UPDATED");
    assert.strictEqual(socketGps.riderHeading, 145);

    // Out-of-order older timestamp -> ignoredOutOfOrder
    const staleGps = await req(`/api/orders/${order.id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        action: "UPDATE_RIDER_LOCATION",
        riderLat: 17.925,
        riderLng: 83.425,
        clientTimestamp: new Date(Date.now() - 60_000).toISOString(),
      }),
    });
    assert.strictEqual(staleGps.status, 200);
    assert.strictEqual(staleGps.data.ignoredOutOfOrder, true);

    // Complete delivery -> tracking stops & non-admin GET strips live rider coordinates
    await req(`/api/orders/${order.id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: "DELIVERED", enteredOtp: order.deliveryOtp }),
    });

    const postDelivGps = await req(`/api/orders/${order.id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action: "UPDATE_RIDER_LOCATION", riderLat: 17.92, riderLng: 83.42 }),
    });
    assert.strictEqual(postDelivGps.status, 400);

    const guestView = await req(`/api/orders/${order.id}`);
    assert.strictEqual(guestView.status, 200);
    assert.strictEqual(guestView.data.order.riderLat, null);

    pass("3. GPS validation, Socket.IO broadcast, proximity detection, out-of-order guard & post-delivery privacy");
  } catch (e) {
    fail("3. GPS validation, Socket.IO broadcast, proximity detection, out-of-order guard & post-delivery privacy", e);
  } finally {
    if (socket) socket.disconnect();
  }

  console.log(`\nGPS Integration Summary: ${passed}/${passed + failed} passed.`);
  process.exit(failed > 0 ? 1 : 0);
}

runTests();
