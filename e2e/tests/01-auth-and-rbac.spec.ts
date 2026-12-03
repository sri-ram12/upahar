import { test, expect } from "@playwright/test";
import { ENV, attachErrorCollectors } from "./helpers";

test.describe("1. Authentication, RBAC & Error Handling", () => {
  test("Unauthorized user is redirected from protected Admin pages to /admin/login", async ({ page }) => {
    const errors = attachErrorCollectors(page);
    await page.goto(`${ENV.ADMIN_URL}/admin/orders`, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/admin\/login/);
    expect(errors.pageErrors).toEqual([]);
  });

  test("Unauthorized API requests return 401", async ({ request }) => {
    const statsRes = await request.get(`${ENV.BACKEND_URL}/api/orders?stats=true`);
    expect(statsRes.status()).toBe(401);

    const menuRes = await request.post(`${ENV.BACKEND_URL}/api/menu`, {
      data: { name: "Unauthorized Dish", price: 99 },
    });
    expect(menuRes.status()).toBe(401);

    const ordersByPhoneRes = await request.get(`${ENV.BACKEND_URL}/api/orders?phone=9999900001`);
    expect(ordersByPhoneRes.status()).toBe(401);

    const agentsRes = await request.get(`${ENV.BACKEND_URL}/api/delivery/agents`);
    expect(agentsRes.status()).toBe(401);
  });

  test("Customer frontend hides 5-PWA downloads and WhatsApp Owner widget", async ({ page }) => {
    await page.goto(`${ENV.CUSTOMER_URL}/apps`, { waitUntil: "domcontentloaded" });
    await expect(page.locator("text=Install UPAHAR App")).toBeVisible({ timeout: 30000 });
    await expect(page.locator("text=/All 5 Apps|5 PWAs|UPAHAR Admin Panel/i")).toHaveCount(0);
    await expect(page.locator("text=WhatsApp Owner")).toHaveCount(0);
  });

  test("Admin login fails with invalid credentials and succeeds with valid test credentials", async ({ page }) => {
    await page.goto(`${ENV.ADMIN_URL}/admin/login`, { waitUntil: "networkidle" });

    await page.fill('input[type="email"]', ENV.ADMIN_EMAIL);
    await page.fill('input[type="password"]', "wrong-password-123");
    await Promise.all([
      page.waitForResponse((res) => res.url().includes("/api/auth/login")),
      page.click('button[type="submit"]'),
    ]);

    await expect(page.locator("text=/Invalid|Too many|failed/i")).toBeVisible({ timeout: 10000 });

    await page.fill('input[type="password"]', ENV.ADMIN_PASSWORD);
    await page.click('button[type="submit"]');
    await expect(page).toHaveURL(/\/admin$/);
  });

  test("Rider login rejects invalid PIN", async ({ page }) => {
    await page.goto(`${ENV.RIDER_URL}/delivery`, { waitUntil: "domcontentloaded" });
    await page.fill('input[type="tel"]', ENV.RIDER_PHONE);
    await page.fill('input[type="password"]', "0000");
    await page.click('button[type="submit"]');

    await expect(page.locator("text=/Incorrect Rider PIN|Access Denied|Too many login/i")).toBeVisible({ timeout: 10000 });
  });
});
