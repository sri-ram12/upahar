const jwt = require("jsonwebtoken");
const { prisma } = require("../config/db");
const {
  JWT_SECRET,
  ADMIN_COOKIE_NAME,
  CUSTOMER_COOKIE_NAME,
  DELIVERY_COOKIE_NAME,
  isProduction,
} = require("../config/env");

function getBearerToken(req) {
  const authHeader = req.headers.authorization || req.headers.Authorization;
  if (authHeader && typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  return null;
}

function cookieOptions(maxAgeMs) {
  return {
    httpOnly: true,
    sameSite: isProduction ? "none" : "lax",
    secure: isProduction,
    path: "/",
    maxAge: maxAgeMs,
  };
}

function signAdminToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "7d" });
}

function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch {
    return null;
  }
}

async function getAdminSession(req) {
  const token = req.cookies?.[ADMIN_COOKIE_NAME] || getBearerToken(req);
  if (!token) return null;

  const payload = verifyToken(token);
  if (!payload || !payload.id) return null;
  if (payload.role && !["ADMIN", "SUPER_ADMIN", "STAFF", "VENDOR", "KITCHEN"].includes(String(payload.role).toUpperCase())) {
    return null;
  }

  const user = await prisma.adminUser.findUnique({
    where: { id: payload.id },
  });
  if (!user) return null;

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}

function sanitizeCustomerForClient(customer) {
  return {
    id: customer.id,
    name: customer.name,
    phone: customer.phone,
    email: customer.email,
    emailVerified: customer.emailVerified,
    avatarUrl: customer.avatarUrl,
    authProvider: customer.authProvider,
    address: customer.address,
    landmark: customer.landmark,
    locality: customer.locality,
    addresses: customer.addresses || [],
    createdAt: customer.createdAt,
  };
}

function signCustomerToken(customer) {
  return jwt.sign(
    {
      id: customer.id,
      name: customer.name,
      phone: customer.phone || undefined,
      email: customer.email || undefined,
      role: "CUSTOMER",
    },
    JWT_SECRET,
    { expiresIn: "30d" }
  );
}

function setCustomerAuthCookie(res, token) {
  res.cookie(CUSTOMER_COOKIE_NAME, token, cookieOptions(30 * 24 * 60 * 60 * 1000));
}

function clearCustomerAuthCookie(res) {
  res.cookie(CUSTOMER_COOKIE_NAME, "", cookieOptions(0));
}

async function getAuthenticatedCustomer(req) {
  try {
    const token = req.cookies?.[CUSTOMER_COOKIE_NAME] || getBearerToken(req);
    if (!token) return null;

    const payload = verifyToken(token);
    if (!payload?.id || (payload.role && payload.role !== "CUSTOMER")) return null;

    const customer = await prisma.customerUser.findUnique({
      where: { id: payload.id },
      include: { addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] } },
    });

    return customer ? sanitizeCustomerForClient(customer) : null;
  } catch {
    return null;
  }
}

function signDeliveryToken(agent) {
  return jwt.sign(
    {
      id: agent.id,
      name: agent.name,
      phone: agent.phone,
      vehicleNumber: agent.vehicleNumber,
      role: "DELIVERY_AGENT",
    },
    JWT_SECRET,
    { expiresIn: "7d" }
  );
}

async function getDeliverySession(req) {
  try {
    const token = req.cookies?.[DELIVERY_COOKIE_NAME] || getBearerToken(req);
    if (!token) return null;

    const payload = verifyToken(token);
    if (!payload?.id || (payload.role && payload.role !== "DELIVERY_AGENT")) return null;

    const agent = await prisma.deliveryAgent.findUnique({
      where: { id: payload.id },
      select: {
        id: true,
        name: true,
        phone: true,
        vehicleNumber: true,
        status: true,
        approvalStatus: true,
        isActive: true,
        totalDeliveries: true,
        cashInHand: true,
        totalEarnings: true,
      },
    });

    if (!agent || !agent.isActive || agent.approvalStatus !== "APPROVED") {
      return null;
    }

    return agent;
  } catch {
    return null;
  }
}

module.exports = {
  cookieOptions,
  getBearerToken,
  signAdminToken,
  verifyToken,
  getAdminSession,
  sanitizeCustomerForClient,
  signCustomerToken,
  setCustomerAuthCookie,
  clearCustomerAuthCookie,
  getAuthenticatedCustomer,
  signDeliveryToken,
  getDeliverySession,
};
