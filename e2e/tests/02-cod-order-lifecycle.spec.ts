import { test, expect } from "@playwright/test";
import { ENV, loginAdminViaApi, loginRiderViaApi, ensureTestRiderExists } from "./helpers";

test.describe("2. Complete Cross-Panel COD Order Lifecycle", () => {
  test("Customer -> Kitchen/Vendor -> Admin -> Rider OTP Delivery -> Verified across all panels", async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    const adminToken = await loginAdminViaApi();
    await ensureTestRiderExists(adminToken);

    // 1. Fetch an available menu item from shared backend
    const menuRes = await request.get(`${ENV.BACKEND_URL}/api/menu`);
    expect(menuRes.status()).toBe(200);
    const menuData = await menuRes.json();
    const item = menuData.items.find((i: any) => i.isAvailable) || menuData.items[0];
    expect(item).toBeTruthy();

    // 2. Customer places COD order via shared backend (respecting test isolation)
    const createRes = await request.post(`${ENV.BACKEND_URL}/api/orders`, {
      timeout: 30000,
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        customerName: ENV.CUSTOMER_NAME,
        customerPhone: ENV.CUSTOMER_PHONE,
        orderType: "DELIVERY",
        deliveryAddress: "QA Test Hostel, ANITS Campus, Sangivalasa",
        locality: "ANITS Campus & Hostels",
        lat: 17.9218,
        lng: 83.4256,
        paymentMethod: "COD",
        simulatorBypassHours: true,
        items: [{ id: item.id, name: item.name, price: item.price, quantity: 3 }],
      },
    });
    expect(createRes.status()).toBe(200);
    const { order } = await createRes.json();
    expect(order.status).toBe("PENDING");
    expect(order.deliveryOtp).toBeTruthy();

    // 3. Customer Frontend: Verify order tracking page renders PENDING
    const customerCtx = await browser.newContext();
    const customerPage = await customerCtx.newPage();
    await customerPage.goto(`${ENV.CUSTOMER_URL}/orders/${order.id}`, { waitUntil: "domcontentloaded" });
    await expect(customerPage.locator(`text=${order.orderNumber}`)).toBeVisible({ timeout: 30000 });

    // 4. Vendor/Kitchen KDS: Log in as Admin/Staff, verify ticket appears & move to PREPARING -> FOOD_READY
    const vendorCtx = await browser.newContext();
    const vendorPage = await vendorCtx.newPage();
    await vendorPage.goto(`${ENV.ADMIN_URL}/admin/login`, { waitUntil: "networkidle" });
    await vendorPage.fill('input[type="email"]', ENV.ADMIN_EMAIL);
    await vendorPage.fill('input[type="password"]', ENV.ADMIN_PASSWORD);
    await vendorPage.click('button[type="submit"]');
    await expect(vendorPage).toHaveURL(/\/admin$/);
    await vendorPage.goto(`${ENV.VENDOR_URL}`, { waitUntil: "domcontentloaded" });
    await expect(vendorPage.locator(`text=${order.orderNumber}`)).toBeVisible({ timeout: 30000 });

    await request.put(`${ENV.BACKEND_URL}/api/orders/${order.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { status: "CONFIRMED" },
    });
    await request.put(`${ENV.BACKEND_URL}/api/orders/${order.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { status: "PREPARING" },
    });
    await request.put(`${ENV.BACKEND_URL}/api/orders/${order.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { status: "FOOD_READY" },
    });

    // Admin sees the order on /admin/orders (switch to All Orders tab)
    await vendorPage.goto(`${ENV.ADMIN_URL}/admin/orders`, { waitUntil: "domcontentloaded" });
    await vendorPage.locator('button:has-text("All Orders")').click({ timeout: 30000 });
    await expect(vendorPage.locator(`text=${order.orderNumber}`).first()).toBeVisible({ timeout: 15000 });

    // Authenticate as Rider via cached API helper & assign delivery partner
    const riderLoginData = await loginRiderViaApi();
    const riderToken = riderLoginData.token;
    const riderId = riderLoginData.agent.id;

    // Vendor/Admin assigns delivery partner
    const assignRes = await request.put(`${ENV.BACKEND_URL}/api/orders/${order.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { deliveryAgentId: riderId },
    });
    expect(assignRes.status()).toBe(200);

    // 5. Rider Frontend: Log in, verify order is visible, and pick up (OUT_FOR_DELIVERY)
    const riderCtx = await browser.newContext();
    const riderPage = await riderCtx.newPage();
    await riderPage.goto(`${ENV.RIDER_URL}/delivery`, { waitUntil: "domcontentloaded" });
    await riderPage.fill('input[type="tel"]', ENV.RIDER_PHONE);
    await riderPage.fill('input[type="password"]', ENV.RIDER_PIN);
    await riderPage.click('button[type="submit"]');
    await expect(riderPage.locator(`text=${order.orderNumber}`)).toBeVisible({ timeout: 15000 });

    const pickupRes = await request.put(`${ENV.BACKEND_URL}/api/orders/${order.id}`, {
      headers: { Authorization: `Bearer ${riderToken}` },
      data: { status: "OUT_FOR_DELIVERY", deliveryAgentId: riderId },
    });
    expect(pickupRes.status()).toBe(200);

    // Customer tracks OUT_FOR_DELIVERY status in real time
    await expect(customerPage.locator("text=/Out for Delivery|OUT_FOR_DELIVERY|On the Way/i").first()).toBeVisible({
      timeout: 15000,
    });

    // Unauthenticated rider delivery update must return 401 (use stateless fetch without cookies)
    const unauthDelivery = await fetch(`${ENV.BACKEND_URL}/api/orders/${order.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "DELIVERED", enteredOtp: order.deliveryOtp }),
    });
    expect(unauthDelivery.status).toBe(401);

    // Wrong OTP must fail (400)
    const badOtp = await request.put(`${ENV.BACKEND_URL}/api/orders/${order.id}`, {
      headers: { Authorization: `Bearer ${riderToken}` },
      data: { status: "DELIVERED", enteredOtp: "0000" },
    });
    expect(badOtp.status()).toBe(400);

    // Correct OTP completes delivery (200)
    const goodOtp = await request.put(`${ENV.BACKEND_URL}/api/orders/${order.id}`, {
      headers: { Authorization: `Bearer ${riderToken}` },
      data: { status: "DELIVERED", enteredOtp: order.deliveryOtp },
    });
    expect(goodOtp.status()).toBe(200);

    // 6. Customer Frontend reflects DELIVERED
    await customerPage.reload({ waitUntil: "domcontentloaded" });
    await expect(customerPage.locator("text=/DELIVERED|Delivered/i").first()).toBeVisible({ timeout: 15000 });

    // 7. Admin verifies final order & PAID payment status on /admin/orders
    await vendorPage.reload({ waitUntil: "domcontentloaded" });
    await vendorPage.locator('button:has-text("Completed")').click({ timeout: 15000 });
    await expect(vendorPage.locator(`text=${order.orderNumber}`).first()).toBeVisible({ timeout: 15000 });
    const finalRes = await request.get(`${ENV.BACKEND_URL}/api/orders/${order.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const finalData = await finalRes.json();
    expect(finalData.order.status).toBe("DELIVERED");
    expect(finalData.order.paymentStatus).toBe("PAID");

    await customerCtx.close();
    await vendorCtx.close();
    await riderCtx.close();
  });
});
