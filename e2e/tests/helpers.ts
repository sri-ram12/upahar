import { Page } from "@playwright/test";

export const ENV = {
  CUSTOMER_URL: (process.env.CUSTOMER_URL || "http://localhost:3000").replace(/\/+$/, ""),
  ADMIN_URL: (process.env.ADMIN_URL || "http://localhost:3001").replace(/\/+$/, ""),
  VENDOR_URL: (process.env.VENDOR_URL || "http://localhost:3001/kitchen").replace(/\/+$/, ""),
  RIDER_URL: (process.env.RIDER_URL || "http://localhost:3002").replace(/\/+$/, ""),
  DEVELOPER_URL: (process.env.DEVELOPER_URL || "http://localhost:3003").replace(/\/+$/, ""),
  BACKEND_URL: (process.env.BACKEND_URL || "http://localhost:5000").replace(/\/+$/, ""),
  ADMIN_EMAIL: process.env.TEST_ADMIN_EMAIL || "admin@upahar.com",
  ADMIN_PASSWORD: process.env.TEST_ADMIN_PASSWORD || "admin123",
  RIDER_PHONE: process.env.TEST_RIDER_PHONE || "9885455342",
  RIDER_PIN: process.env.TEST_RIDER_PIN || "1234",
  CUSTOMER_NAME: process.env.TEST_CUSTOMER_NAME || "QA Test Customer",
  CUSTOMER_PHONE: process.env.TEST_CUSTOMER_PHONE || "9999900001",
};

export interface ErrorCollector {
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
}

export function attachErrorCollectors(page: Page): ErrorCollector {
  const collector: ErrorCollector = {
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
  };

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      collector.consoleErrors.push(msg.text());
    }
  });

  page.on("pageerror", (err) => {
    collector.pageErrors.push(err.message);
  });

  page.on("requestfailed", (req) => {
    collector.failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText || "failed"})`);
  });

  return collector;
}

let cachedAdminToken: string | null = null;
let cachedRiderAuth: { token: string; agent: any } | null = null;

export async function loginAdminViaApi(): Promise<string> {
  if (cachedAdminToken) return cachedAdminToken;
  const res = await fetch(`${ENV.BACKEND_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ENV.ADMIN_EMAIL, password: ENV.ADMIN_PASSWORD }),
  });
  const data = await res.json();
  if (!res.ok || !data.token) {
    throw new Error(`Admin API login failed: ${data.error || res.status}`);
  }
  cachedAdminToken = data.token;
  return data.token;
}

export async function loginRiderViaApi(): Promise<{ token: string; agent: any }> {
  if (cachedRiderAuth) return cachedRiderAuth;
  const res = await fetch(`${ENV.BACKEND_URL}/api/delivery/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone: ENV.RIDER_PHONE, pin: ENV.RIDER_PIN }),
  });
  const data = await res.json();
  if (!res.ok || !data.token) {
    throw new Error(`Rider API login failed: ${data.error || res.status}`);
  }
  cachedRiderAuth = { token: data.token, agent: data.agent };
  return cachedRiderAuth;
}

export async function ensureTestRiderExists(adminToken: string): Promise<void> {
  const res = await fetch(`${ENV.BACKEND_URL}/api/delivery/agents`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const data = await res.json();
  const exists = Array.isArray(data.agents)
    ? data.agents.some((a: any) => a.phone === ENV.RIDER_PHONE)
    : false;

  if (!exists) {
    await fetch(`${ENV.BACKEND_URL}/api/delivery/agents`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: "QA Test Rider",
        phone: ENV.RIDER_PHONE,
        vehicleNumber: "AP 39 QA 9999",
        pin: ENV.RIDER_PIN,
      }),
    });
  }
}
