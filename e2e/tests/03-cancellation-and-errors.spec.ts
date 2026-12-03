import { test, expect } from "@playwright/test";
import { ENV, loginAdminViaApi } from "./helpers";

test.describe("3. Customer Cancellation & Invalid Form / API Error Handling", () => {
  test("Customer can cancel a PENDING order, but cannot cancel after kitchen confirms", async ({ request }) => {
    const adminToken = await loginAdminViaApi();
    const menuRes = await request.get(`${ENV.BACKEND_URL}/api/menu`);
    const menuData = await menuRes.json();
    const item = menuData.items.find((i: any) => i.isAvailable) || menuData.items[0];

    // 1. Place order and cancel while PENDING
    const res1 = await request.post(`${ENV.BACKEND_URL}/api/orders`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        customerName: ENV.CUSTOMER_NAME,
        customerPhone: ENV.CUSTOMER_PHONE,
        orderType: "TAKEAWAY",
        simulatorBypassHours: true,
        items: [{ id: item.id, name: item.name, price: item.price, quantity: 1 }],
      },
    });
    expect(res1.status()).toBe(200);
    const order1 = (await res1.json()).order;

    const cancel1 = await request.put(`${ENV.BACKEND_URL}/api/orders/${order1.id}`, {
      data: { action: "CUSTOMER_CANCEL" },
    });
    expect(cancel1.status()).toBe(200);
    expect((await cancel1.json()).order.status).toBe("CANCELLED");

    // 2. Place order, kitchen confirms, then customer cancellation is rejected
    const res2 = await request.post(`${ENV.BACKEND_URL}/api/orders`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: {
        customerName: ENV.CUSTOMER_NAME,
        customerPhone: ENV.CUSTOMER_PHONE,
        orderType: "TAKEAWAY",
        simulatorBypassHours: true,
        items: [{ id: item.id, name: item.name, price: item.price, quantity: 1 }],
      },
    });
    const order2 = (await res2.json()).order;

    await request.put(`${ENV.BACKEND_URL}/api/orders/${order2.id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { status: "CONFIRMED" },
    });

    const cancel2 = await request.put(`${ENV.BACKEND_URL}/api/orders/${order2.id}`, {
      data: { action: "CUSTOMER_CANCEL" },
    });
    expect(cancel2.status()).toBe(400);
  });
});
