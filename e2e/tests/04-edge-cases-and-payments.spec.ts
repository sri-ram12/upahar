import { test, expect } from "@playwright/test";
import { ENV, loginAdminViaApi, loginRiderViaApi, ensureTestRiderExists } from "./helpers";

test.describe("4. Edge Cases: Rejections, UPI Payments, Unavailable Riders & Duplicates", () => {
  test("Vendor/Admin can reject an order and Customer sees CANCELLED status", async ({ browser, request }) => {
    const adminToken = await loginAdminViaApi();
    const menuRes = await request.get(`${ENV.BACKEND_URL}/api/menu`);
    const menuData = await menuRes.json();
    const item = menuData.items.find((i: any) => i.isAvailable);

    const createRes = await request.post(`${ENV.BACKEND_URL}/api/orders`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        customerName: "QA Reject Order",
        customerPhone: ENV.CUSTOMER_PHONE,
        orderType: "DELIVERY",
        deliveryAddress: "ANITS Campus Gate",
        locality: "ANITS Campus & Hostels",
        lat: 17.9218,
        lng: 83.4256,
        paymentMethod: "COD",
        simulatorBypassHours: true,
        items: [{ id: item.id, name: item.name, price: item.price, quantity: 3 }],
      },
    });
    const { order } = await createRes.json();

    // Vendor/Admin rejects the order
    const rejectRes = await request.put(`${ENV.BACKEND_URL}/api/orders/${order.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { status: "CANCELLED", rejectionReason: "Item out of stock in kitchen" },
    });
    expect(rejectRes.status()).toBe(200);
    const rejectedData = await rejectRes.json();
    expect(rejectedData.order.status).toBe("CANCELLED");

    // Duplicate customer cancel on already cancelled order must return 400
    const dupCancel = await request.put(`${ENV.BACKEND_URL}/api/orders/${order.id}`, {
      data: { action: "CUSTOMER_CANCEL" },
    });
    expect(dupCancel.status()).toBe(400);

    // Customer frontend displays Cancelled
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(`${ENV.CUSTOMER_URL}/orders/${order.id}`, { waitUntil: "domcontentloaded" });
    await expect(page.locator("text=/Cancelled|CANCELLED/i").first()).toBeVisible({ timeout: 30000 });
    await ctx.close();
  });

  test("UPI payment submission, failed validation, unavailable rider & duplicate claim", async ({ request }) => {
    const adminToken = await loginAdminViaApi();
    await ensureTestRiderExists(adminToken);

    const menuRes = await request.get(`${ENV.BACKEND_URL}/api/menu`);
    const menuData = await menuRes.json();
    const item = menuData.items.find((i: any) => i.isAvailable);

    // 1. Invalid/empty order request returns 400
    const emptyOrderRes = await request.post(`${ENV.BACKEND_URL}/api/orders`, {
      data: { customerName: "Bad Order", customerPhone: "9999900001", items: [] },
    });
    expect(emptyOrderRes.status()).toBe(400);

    // 2. Place UPI order & submit UTR
    const createRes = await request.post(`${ENV.BACKEND_URL}/api/orders`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        customerName: "QA UPI Customer",
        customerPhone: ENV.CUSTOMER_PHONE,
        orderType: "DELIVERY",
        deliveryAddress: "ANITS Hostel Block 3",
        locality: "ANITS Campus & Hostels",
        lat: 17.9218,
        lng: 83.4256,
        paymentMethod: "UPI",
        simulatorBypassHours: true,
        items: [{ id: item.id, name: item.name, price: item.price, quantity: 3 }],
      },
    });
    const { order } = await createRes.json();

    const upiRes = await request.put(`${ENV.BACKEND_URL}/api/orders/${order.id}`, {
      data: { action: "SUBMIT_UPI_PAYMENT", upiTransactionId: "UPI9988776655" },
    });
    expect(upiRes.status()).toBe(200);
    const upiData = await upiRes.json();
    expect(upiData.order.paymentStatus).toBe("VERIFICATION_PENDING");

    // 3. Unavailable/unapproved rider self-signup cannot log in (403)
    const unavailPhone = `91${String(Date.now()).slice(-8)}`;
    const applyRes = await request.post(`${ENV.BACKEND_URL}/api/delivery/agents`, {
      data: {
        action: "apply",
        name: "Pending Rider",
        phone: unavailPhone,
        vehicleNumber: "AP31ZZ9999",
        pin: "4321",
      },
    });
    expect(applyRes.status()).toBe(200);
    const applyData = await applyRes.json();
    const pendingRiderId = applyData.agent.id;

    const pendingLogin = await request.post(`${ENV.BACKEND_URL}/api/delivery/auth`, {
      data: { phone: unavailPhone, pin: "4321" },
    });
    expect(pendingLogin.status()).toBe(403);

    // 4. Duplicate delivery claim conflict (409) when order is already claimed by test rider
    const { token: riderToken, agent: testRider } = await loginRiderViaApi();

    const claim1 = await request.put(`${ENV.BACKEND_URL}/api/orders/${order.id}`, {
      headers: { Authorization: `Bearer ${riderToken}` },
      data: { status: "OUT_FOR_DELIVERY", deliveryAgentId: testRider.id },
    });
    expect(claim1.status()).toBe(200);

    // Approve second rider briefly to test duplicate claim 409, then clean up
    await request.put(`${ENV.BACKEND_URL}/api/delivery/agents`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { id: pendingRiderId, approvalStatus: "APPROVED" },
    });
    const rider2Login = await request.post(`${ENV.BACKEND_URL}/api/delivery/auth`, {
      data: { phone: unavailPhone, pin: "4321" },
    });
    const { token: rider2Token } = await rider2Login.json();

    const dupClaim = await fetch(`${ENV.BACKEND_URL}/api/orders/${order.id}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${rider2Token}`,
      },
      body: JSON.stringify({ status: "OUT_FOR_DELIVERY" }),
    });
    expect(dupClaim.status).toBe(409);

    // Clean up temporary second rider
    await request.delete(`${ENV.BACKEND_URL}/api/delivery/agents?id=${pendingRiderId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
  });
});
