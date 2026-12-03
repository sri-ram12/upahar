const bcrypt = require("bcryptjs");
const { prisma } = require("../config/db");
const { DELIVERY_COOKIE_NAME } = require("../config/env");
const {
  cookieOptions,
  getAdminSession,
  getDeliverySession,
  signDeliveryToken,
} = require("../middleware/auth");
const { rateLimit, getClientIp } = require("../middleware/rateLimit");
const { broadcastRealtimeEvent } = require("../sockets");

async function getDeliveryAuth(req, res) {
  const agent = await getDeliverySession(req);
  if (!agent) {
    return res.json({ authenticated: false, agent: null });
  }
  return res.json({ authenticated: true, agent });
}

async function deliveryLogout(req, res) {
  res.cookie(DELIVERY_COOKIE_NAME, "", cookieOptions(0));
  return res.json({ success: true });
}

async function deliveryLogin(req, res) {
  try {
    const clientIp = getClientIp(req);
    const rl = rateLimit(clientIp, {
      intervalMs: 5 * 60 * 1000,
      maxRequests: 5,
      prefix: "rider_login",
    });

    if (!rl.success) {
      res.setHeader("Retry-After", String(rl.resetSeconds));
      return res.status(429).json({
        error: `Too many login attempts. Please wait ${rl.resetSeconds} seconds before trying again.`,
      });
    }

    const { phone, pin } = req.body || {};
    const cleanPhone = phone ? String(phone).replace(/\D/g, "") : "";
    if (!cleanPhone || cleanPhone.length < 10) {
      return res.status(400).json({ error: "Please enter your 10-digit mobile number" });
    }
    if (!pin) {
      return res.status(400).json({ error: "Please enter your Rider Secret PIN" });
    }

    const agent = await prisma.deliveryAgent.findUnique({ where: { phone: cleanPhone } });
    if (!agent) {
      return res.status(403).json({
        error: "Access Denied: No delivery agent registered with this number. Please ask the Admin to add you in the Owner Portal first.",
      });
    }
    if (agent.approvalStatus === "PENDING_APPROVAL") {
      return res.status(403).json({
        error: "Approval Pending: Your delivery boy application has been submitted. Ask Admin to approve your account in Owner Portal.",
      });
    }
    if (agent.approvalStatus === "REJECTED") {
      return res.status(403).json({ error: "Access Denied: Your delivery boy application was not approved." });
    }
    if (!agent.isActive) {
      return res.status(403).json({
        error: "Your rider account is currently INACTIVE. Please contact the Admin to activate your delivery access.",
      });
    }

    const isValid = await bcrypt.compare(String(pin), agent.passwordHash);
    if (!isValid) {
      return res.status(401).json({ error: "Incorrect Rider PIN. Please check and try again." });
    }

    const token = signDeliveryToken(agent);
    res.cookie(DELIVERY_COOKIE_NAME, token, cookieOptions(7 * 24 * 60 * 60 * 1000));

    return res.json({
      success: true,
      message: `Welcome, ${agent.name}! Rider console unlocked.`,
      agent: {
        id: agent.id,
        name: agent.name,
        phone: agent.phone,
        vehicleNumber: agent.vehicleNumber,
        status: agent.status,
        approvalStatus: agent.approvalStatus,
        totalDeliveries: agent.totalDeliveries,
        cashInHand: agent.cashInHand,
        totalEarnings: agent.totalEarnings,
      },
      token,
    });
  } catch (error) {
    console.error("Delivery auth error:", error);
    return res.status(500).json({ error: "Login failed: " + (error?.message || "Unknown error") });
  }
}

async function getDeliveryAgents(req, res) {
  try {
    const adminSession = await getAdminSession(req);
    const deliverySession = await getDeliverySession(req);
    if (!adminSession && !deliverySession) {
      return res.status(401).json({ error: "Unauthorized: Staff or Rider authentication required" });
    }

    const agents = await prisma.deliveryAgent.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        phone: adminSession || deliverySession ? true : false,
        vehicleNumber: true,
        status: true,
        approvalStatus: true,
        isActive: true,
        totalDeliveries: true,
        cashInHand: adminSession ? true : false,
        totalEarnings: adminSession ? true : false,
        createdAt: true,
      },
    });

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    return res.json({ agents });
  } catch (error) {
    console.error("Error fetching delivery agents:", error);
    return res.status(500).json({ error: "Failed to fetch delivery agents" });
  }
}

async function createDeliveryAgent(req, res) {
  try {
    const { action, name, phone, vehicleNumber, pin } = req.body || {};
    const isSelfSignup = action === "apply";

    if (!isSelfSignup) {
      const adminSession = await getAdminSession(req);
      if (!adminSession) {
        return res.status(401).json({ error: "Unauthorized: Admin session required to add riders directly" });
      }
    }

    if (!name || !phone || !vehicleNumber || !pin) {
      return res.status(400).json({ error: "Name, phone number, vehicle number, and 4-digit PIN are required" });
    }

    const cleanPhone = String(phone).replace(/\D/g, "");
    if (cleanPhone.length < 10) {
      return res.status(400).json({ error: "Please enter a valid 10-digit mobile number" });
    }

    const existing = await prisma.deliveryAgent.findUnique({ where: { phone: cleanPhone } });
    if (existing) {
      return res.status(400).json({ error: "A delivery agent with this mobile number already exists." });
    }

    const passwordHash = await bcrypt.hash(String(pin), 10);
    const agent = await prisma.deliveryAgent.create({
      data: {
        name: String(name).trim(),
        phone: cleanPhone,
        vehicleNumber: String(vehicleNumber).trim().toUpperCase(),
        passwordHash,
        status: isSelfSignup ? "INACTIVE" : "ACTIVE",
        approvalStatus: isSelfSignup ? "PENDING_APPROVAL" : "APPROVED",
        isActive: !isSelfSignup,
      },
    });

    broadcastRealtimeEvent("RIDER_STATUS_CHANGED", {
      deliveryAgentId: agent.id,
      agent,
      isNewSignup: isSelfSignup,
    });

    return res.json({
      success: true,
      message: isSelfSignup
        ? `Application submitted for ${agent.name}! Admin must approve your details in Owner Portal before you can log in.`
        : `Delivery agent ${agent.name} added successfully!`,
      agent: {
        id: agent.id,
        name: agent.name,
        phone: agent.phone,
        vehicleNumber: agent.vehicleNumber,
        status: agent.status,
        approvalStatus: agent.approvalStatus,
        isActive: agent.isActive,
      },
    });
  } catch (error) {
    console.error("Error creating delivery agent:", error);
    return res.status(500).json({ error: "Failed to add delivery agent" });
  }
}

async function updateDeliveryAgent(req, res) {
  try {
    const adminSession = await getAdminSession(req);
    if (!adminSession) {
      return res.status(401).json({ error: "Unauthorized: Admin session required" });
    }

    const {
      id,
      name,
      phone,
      vehicleNumber,
      pin,
      isActive,
      status,
      approvalStatus,
      cashInHandReset,
      resetCashInHand,
    } = req.body || {};

    if (!id) {
      return res.status(400).json({ error: "Agent ID is required" });
    }

    const updateData = {};
    if (name && String(name).trim()) updateData.name = String(name).trim();
    if (phone) {
      const cleanPhone = String(phone).replace(/\D/g, "");
      if (cleanPhone.length >= 10) updateData.phone = cleanPhone;
    }
    if (vehicleNumber && String(vehicleNumber).trim()) {
      updateData.vehicleNumber = String(vehicleNumber).trim().toUpperCase();
    }
    if (pin && String(pin).trim()) {
      updateData.passwordHash = await bcrypt.hash(String(pin).trim(), 10);
    }
    if (isActive !== undefined) updateData.isActive = Boolean(isActive);
    if (status !== undefined) updateData.status = status;
    if (approvalStatus !== undefined) {
      updateData.approvalStatus = approvalStatus;
      if (approvalStatus === "APPROVED") {
        updateData.isActive = true;
        updateData.status = "ACTIVE";
      } else if (approvalStatus === "REJECTED") {
        updateData.isActive = false;
        updateData.status = "INACTIVE";
      }
    }
    if (cashInHandReset || resetCashInHand) updateData.cashInHand = 0;

    const agent = await prisma.deliveryAgent.update({ where: { id }, data: updateData });

    broadcastRealtimeEvent("RIDER_STATUS_CHANGED", {
      deliveryAgentId: agent.id,
      agent,
      cashInHand: agent.cashInHand,
      totalDeliveries: agent.totalDeliveries,
      totalEarnings: agent.totalEarnings,
    });

    return res.json({ success: true, agent });
  } catch (error) {
    return res.status(500).json({ error: "Failed to update agent: " + (error?.message || "Unknown error") });
  }
}

async function deleteDeliveryAgent(req, res) {
  try {
    const adminSession = await getAdminSession(req);
    if (!adminSession) {
      return res.status(401).json({ error: "Unauthorized: Admin session required" });
    }

    const id = req.query.id;
    if (!id) {
      return res.status(400).json({ error: "Agent ID is required" });
    }

    await prisma.order.updateMany({
      where: { deliveryAgentId: String(id), status: { not: "DELIVERED" } },
      data: { deliveryAgentId: null },
    });

    await prisma.deliveryAgent.delete({ where: { id: String(id) } });

    broadcastRealtimeEvent("RIDER_STATUS_CHANGED", {
      deliveryAgentId: String(id),
      isDeleted: true,
    });

    return res.json({ success: true, message: "Delivery agent removed successfully" });
  } catch (error) {
    console.error("Error deleting delivery agent:", error);
    return res.status(500).json({ error: "Failed to delete delivery agent" });
  }
}

module.exports = {
  getDeliveryAuth,
  deliveryLogout,
  deliveryLogin,
  getDeliveryAgents,
  createDeliveryAgent,
  updateDeliveryAgent,
  deleteDeliveryAgent,
};
