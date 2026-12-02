const crypto = require("crypto");

const RUNTIME_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

function getAllowedOrigins() {
  const raw = process.env.CORS_ORIGINS || "http://localhost:3000,http://localhost:3001,http://localhost:3002,http://localhost:3003";
  return raw
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

const isProduction = process.env.NODE_ENV === "production";

module.exports = {
  PORT: Number(process.env.PORT || 5000),
  NODE_ENV: process.env.NODE_ENV || "development",
  isProduction,
  JWT_SECRET:
    process.env.JWT_SECRET ||
    (isProduction ? RUNTIME_FALLBACK_SECRET : "upahar_dev_secret_key_2026"),
  ADMIN_COOKIE_NAME: "upahar_admin_token",
  CUSTOMER_COOKIE_NAME: "upahar_customer_token",
  DELIVERY_COOKIE_NAME: "upahar_delivery_token",
  getAllowedOrigins,
  CUSTOMER_FRONTEND_URL: (process.env.CUSTOMER_FRONTEND_URL || "http://localhost:3000").replace(/\/+$/, ""),
  GOOGLE_CLIENT_ID: (process.env.GOOGLE_CLIENT_ID || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "").trim(),
  GOOGLE_CLIENT_SECRET: (process.env.GOOGLE_CLIENT_SECRET || "").trim(),
  GOOGLE_REDIRECT_URI: (process.env.GOOGLE_REDIRECT_URI || "").trim(),
};
