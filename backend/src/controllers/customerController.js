const bcrypt = require("bcryptjs");
const { prisma } = require("../config/db");
const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = require("../config/env");
const {
  clearCustomerAuthCookie,
  getAdminSession,
  getAuthenticatedCustomer,
  sanitizeCustomerForClient,
  setCustomerAuthCookie,
  signCustomerToken,
} = require("../middleware/auth");
const {
  generateAndSendCustomerOtp,
  normalizeEmail,
  normalizePhone,
  verifyStoredCustomerOtp,
} = require("../services/customerOtp");
const { isSmtpConfigured } = require("../services/mailer");
const { rateLimit, getClientIp } = require("../middleware/rateLimit");

async function customerAuth(req, res) {
  try {
    const clientIp = getClientIp(req);
    const rl = rateLimit(clientIp, {
      intervalMs: 60 * 1000,
      maxRequests: 10,
      prefix: "cust_auth",
    });

    if (!rl.success) {
      res.setHeader("Retry-After", String(rl.resetSeconds));
      return res.status(429).json({
        error: `Too many login/registration attempts. Please wait ${rl.resetSeconds} seconds.`,
      });
    }

    const {
      action,
      identifier,
      name,
      phone,
      email,
      password,
      address,
      landmark,
      locality,
    } = req.body || {};

    if (!password || String(password).length < 4) {
      return res.status(400).json({ error: "Password must be at least 4 characters" });
    }

    if (action === "signup") {
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: "Full name is required" });
      }

      const cleanEmail = normalizeEmail(email);
      const cleanPhone = normalizePhone(phone);

      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({
          error: "A valid email address is required at registration to send your verification OTP.",
        });
      }

      if (cleanPhone && cleanPhone.length < 10) {
        return res.status(400).json({ error: "Mobile number must be at least 10 digits" });
      }

      if (cleanEmail) {
        const existingEmail = await prisma.customerUser.findUnique({ where: { email: cleanEmail } });
        if (existingEmail) {
          if (!existingEmail.emailVerified) {
            const otpRes = await generateAndSendCustomerOtp({
              channel: "EMAIL",
              email: cleanEmail,
              purpose: "VERIFY_EMAIL",
              customerName: existingEmail.name,
              skipCooldown: true,
            });
            return res.json({
              success: true,
              requiresEmailVerification: true,
              email: cleanEmail,
              delivered: otpRes.ok ? otpRes.delivered : false,
              message: otpRes.ok && otpRes.delivered
                ? `Account pending verification. Fresh 6-digit OTP sent to ${cleanEmail}!`
                : `Account pending verification. Verification OTP generated for ${cleanEmail}.`,
            });
          }
          return res.status(400).json({
            error: "Account with this email already exists. Please Sign In.",
          });
        }
      }

      if (cleanPhone) {
        const existingPhone = await prisma.customerUser.findUnique({ where: { phone: cleanPhone } });
        if (existingPhone) {
          return res.status(400).json({
            error: "Account with this mobile number already exists. Please Sign In.",
          });
        }
      }

      const passwordHash = await bcrypt.hash(String(password), 10);
      const customer = await prisma.customerUser.create({
        data: {
          name: String(name).trim(),
          phone: cleanPhone || null,
          email: cleanEmail || null,
          emailVerified: false,
          authProvider: "LOCAL",
          passwordHash,
          address: address ? String(address).trim() : null,
          landmark: landmark ? String(landmark).trim() : null,
          locality: locality || "ANITS Campus & Hostels",
          ...(address && String(address).trim() && {
            addresses: {
              create: {
                label: "Primary",
                address: String(address).trim(),
                landmark: landmark ? String(landmark).trim() : null,
                locality: locality || "ANITS Campus & Hostels",
                isDefault: true,
              },
            },
          }),
        },
        include: { addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] } },
      });

      if (cleanEmail) {
        const otpRes = await generateAndSendCustomerOtp({
          channel: "EMAIL",
          email: cleanEmail,
          purpose: "VERIFY_EMAIL",
          customerName: customer.name,
          skipCooldown: true,
        });

        return res.json({
          success: true,
          requiresEmailVerification: true,
          email: cleanEmail,
          delivered: otpRes.ok ? otpRes.delivered : false,
          message:
            otpRes.ok && otpRes.delivered
              ? `Account registered! Enter the 6-digit verification OTP sent to ${cleanEmail}.`
              : `Account registered! Enter the verification OTP generated for ${cleanEmail}.`,
        });
      }

      const token = signCustomerToken(customer);
      setCustomerAuthCookie(res, token);
      return res.json({
        success: true,
        token,
        message: "Account created successfully!",
        customer: sanitizeCustomerForClient(customer),
      });
    }

    const rawIdentifier = String(identifier || email || phone || "").trim();
    const isEmailLogin = rawIdentifier.includes("@");
    const cleanEmail = isEmailLogin ? normalizeEmail(rawIdentifier) : "";
    const cleanPhone = !isEmailLogin ? normalizePhone(rawIdentifier) : "";

    if (!cleanEmail && cleanPhone.length < 10) {
      return res.status(400).json({ error: "Enter a valid email address or 10-digit mobile number" });
    }

    const customer = isEmailLogin
      ? await prisma.customerUser.findUnique({
          where: { email: cleanEmail },
          include: { addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] } },
        })
      : await prisma.customerUser.findUnique({
          where: { phone: cleanPhone },
          include: { addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] } },
        });

    if (!customer) {
      return res.status(401).json({ error: "No account found with these details. Please Register first." });
    }

    if (!customer.passwordHash) {
      return res.status(401).json({
        error: "This account uses Google Sign-In or OTP login. Click Continue with Google or sign in via OTP.",
      });
    }

    const isValid = await bcrypt.compare(String(password), customer.passwordHash);
    if (!isValid) {
      return res.status(401).json({ error: "Incorrect password. Please try again or reset via Email OTP." });
    }

    if (customer.email && !customer.emailVerified && customer.authProvider === "LOCAL") {
      const otpRes = await generateAndSendCustomerOtp({
        channel: "EMAIL",
        email: customer.email,
        purpose: "VERIFY_EMAIL",
        customerName: customer.name,
        skipCooldown: true,
      });

      return res.json({
        success: true,
        requiresEmailVerification: true,
        email: customer.email,
        delivered: otpRes.ok ? otpRes.delivered : false,
        message:
          otpRes.ok && otpRes.delivered
            ? `Email not verified yet. Sent fresh 6-digit OTP to ${customer.email}.`
            : `Email verification required. Generated OTP for ${customer.email}.`,
      });
    }

    const token = signCustomerToken(customer);
    setCustomerAuthCookie(res, token);
    return res.json({
      success: true,
      token,
      message: "Signed in successfully!",
      customer: sanitizeCustomerForClient(customer),
    });
  } catch (error) {
    console.error("Customer auth error:", error);
    return res.status(500).json({ error: "Authentication failed: " + (error?.message || "Unknown error") });
  }
}

async function customerOtp(req, res) {
  try {
    const clientIp = getClientIp(req);
    const rl = rateLimit(clientIp, {
      intervalMs: 60 * 1000,
      maxRequests: 5,
      prefix: "cust_otp",
    });

    if (!rl.success) {
      res.setHeader("Retry-After", String(rl.resetSeconds));
      return res.status(429).json({
        error: `Too many OTP requests. Please wait ${rl.resetSeconds} seconds.`,
      });
    }

    const {
      action,
      channel: rawChannel,
      email,
      phone,
      code,
      purpose,
      name,
      password,
      newPassword,
      address,
      landmark,
      locality,
    } = req.body || {};

    const cleanEmail = normalizeEmail(email);
    const cleanPhone = normalizePhone(phone);
    const channel = rawChannel === "EMAIL" || (!rawChannel && cleanEmail.includes("@")) ? "EMAIL" : "SMS";

    if (action === "send") {
      const existingCustomer =
        channel === "EMAIL"
          ? await prisma.customerUser.findUnique({ where: { email: cleanEmail }, select: { id: true, name: true } })
          : await prisma.customerUser.findUnique({ where: { phone: cleanPhone }, select: { id: true, name: true } });

      const resolvedPurpose =
        purpose === "RESET_PASSWORD"
          ? "RESET_PASSWORD"
          : purpose === "VERIFY_EMAIL"
          ? "VERIFY_EMAIL"
          : existingCustomer
          ? "LOGIN"
          : "SIGNUP";

      if (resolvedPurpose === "RESET_PASSWORD" && !existingCustomer) {
        return res.status(404).json({ error: `No account found for ${channel === "EMAIL" ? cleanEmail : cleanPhone}.` });
      }

      if (channel === "SMS" && !existingCustomer) {
        return res.status(400).json({
          error: "New customers must register using their own Email address (for Email OTP) or Continue with Google.",
        });
      }

      const sendResult = await generateAndSendCustomerOtp({
        channel,
        email: cleanEmail,
        phone: cleanPhone,
        purpose: resolvedPurpose,
        customerName: existingCustomer?.name || name || null,
      });

      if (!sendResult.ok) {
        return res.status(sendResult.status).json({
          error: sendResult.error,
          retryAfterSeconds: sendResult.retryAfterSeconds,
        });
      }

      return res.json({
        success: true,
        channel,
        delivered: sendResult.delivered,
        provider: sendResult.provider,
        isExistingUser: Boolean(existingCustomer),
        existingName: existingCustomer?.name || null,
        message:
          channel === "EMAIL"
            ? sendResult.delivered
              ? `6-digit verification OTP sent to ${cleanEmail}`
              : `Email OTP generated for ${cleanEmail}`
            : sendResult.delivered
            ? `4-digit OTP sent via SMS to +91 ${cleanPhone}`
            : `SMS OTP generated for +91 ${cleanPhone}`,
      });
    }

    if (action === "verify") {
      const check = await verifyStoredCustomerOtp({ channel, email: cleanEmail, phone: cleanPhone, code });
      if (!check.ok) {
        return res.status(check.status).json({ error: check.error });
      }

      if (purpose === "RESET_PASSWORD" || check.otpRecord.purpose === "RESET_PASSWORD") {
        if (!newPassword || String(newPassword).length < 4) {
          return res.status(400).json({ error: "New password must be at least 4 characters." });
        }

        const existingUser =
          channel === "EMAIL"
            ? await prisma.customerUser.findUnique({ where: { email: cleanEmail } })
            : await prisma.customerUser.findUnique({ where: { phone: cleanPhone } });

        if (!existingUser) {
          return res.status(404).json({ error: "Account not found." });
        }

        const passwordHash = await bcrypt.hash(String(newPassword), 10);
        const updatedUser = await prisma.customerUser.update({
          where: { id: existingUser.id },
          data: {
            passwordHash,
            ...(channel === "EMAIL" ? { emailVerified: true } : {}),
          },
          include: { addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] } },
        });

        const token = signCustomerToken(updatedUser);
        setCustomerAuthCookie(res, token);
        return res.json({
          success: true,
          token,
          message: "Password reset successful! You are now signed in.",
          customer: sanitizeCustomerForClient(updatedUser),
        });
      }

      let customer =
        channel === "EMAIL"
          ? await prisma.customerUser.findUnique({
              where: { email: cleanEmail },
              include: { addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] } },
            })
          : await prisma.customerUser.findUnique({
              where: { phone: cleanPhone },
              include: { addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] } },
            });

      if (customer) {
        if (channel === "EMAIL" && !customer.emailVerified) {
          customer = await prisma.customerUser.update({
            where: { id: customer.id },
            data: { emailVerified: true },
            include: { addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] } },
          });
        }
      } else {
        if (channel !== "EMAIL") {
          return res.status(400).json({
            error: "New customer registration requires your own Email address (Email OTP) or Google Sign-In.",
          });
        }
        if (!name || !String(name).trim()) {
          return res.status(400).json({ error: "Full name is required to complete new account registration.", requiresName: true });
        }

        const passwordHash = password && String(password).length >= 4 ? await bcrypt.hash(String(password), 10) : null;
        customer = await prisma.customerUser.create({
          data: {
            name: String(name).trim(),
            email: cleanEmail || null,
            emailVerified: true,
            phone: cleanPhone || null,
            passwordHash,
            authProvider: "LOCAL",
            address: address ? String(address).trim() : null,
            landmark: landmark ? String(landmark).trim() : null,
            locality: locality || "ANITS Campus & Hostels",
          },
          include: { addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] } },
        });
      }

      const token = signCustomerToken(customer);
      setCustomerAuthCookie(res, token);
      return res.json({
        success: true,
        token,
        message: channel === "EMAIL" ? "Email OTP verified! Signed in successfully." : "Mobile OTP verified! Signed in successfully.",
        customer: sanitizeCustomerForClient(customer),
      });
    }

    return res.status(400).json({ error: "Invalid OTP action." });
  } catch (error) {
    console.error("Customer OTP error:", error);
    return res.status(500).json({ error: "OTP verification failed: " + (error?.message || "Unknown error") });
  }
}

async function getCustomerSession(req, res) {
  const customer = await getAuthenticatedCustomer(req);
  const smsConfigured = Boolean(process.env.FAST2SMS_API_KEY || process.env.MSG91_AUTH_KEY);
  const googleConfigured = Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET);

  return res.json({
    authenticated: Boolean(customer),
    customer,
    providers: {
      google: googleConfigured,
      smtp: isSmtpConfigured(),
      sms: smsConfigured,
    },
  });
}

async function updateCustomerSession(req, res) {
  const sessionCustomer = await getAuthenticatedCustomer(req);
  if (!sessionCustomer) {
    return res.status(401).json({ error: "Please sign in first." });
  }

  try {
    const { name, phone, email, password, address, landmark, locality } = req.body || {};

    const cleanPhone = phone !== undefined ? String(phone).replace(/\D/g, "") : undefined;
    if (cleanPhone !== undefined && cleanPhone !== "" && cleanPhone.length < 10) {
      return res.status(400).json({ error: "Valid 10-digit mobile number is required." });
    }

    const cleanEmail = email !== undefined ? String(email).trim().toLowerCase() : undefined;
    if (cleanEmail !== undefined && cleanEmail !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }

    const updateData = {};
    if (name && String(name).trim()) updateData.name = String(name).trim();
    if (cleanPhone !== undefined) updateData.phone = cleanPhone || null;
    if (cleanEmail !== undefined && cleanEmail !== (sessionCustomer.email || "")) {
      updateData.email = cleanEmail || null;
      updateData.emailVerified = false;
    }
    if (address !== undefined) updateData.address = address ? String(address).trim() : null;
    if (landmark !== undefined) updateData.landmark = landmark ? String(landmark).trim() : null;
    if (locality !== undefined) updateData.locality = locality || null;
    if (password && String(password).length >= 4) {
      updateData.passwordHash = await bcrypt.hash(String(password), 10);
      if (sessionCustomer.authProvider === "GOOGLE") {
        updateData.authProvider = "HYBRID";
      }
    }

    const updated = await prisma.customerUser.update({
      where: { id: sessionCustomer.id },
      data: updateData,
      include: { addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] } },
    });

    const token = signCustomerToken(updated);
    setCustomerAuthCookie(res, token);
    return res.json({
      success: true,
      token,
      customer: sanitizeCustomerForClient(updated),
    });
  } catch (err) {
    console.error("Update customer session error:", err);
    return res.status(500).json({ error: "Failed to update profile." });
  }
}

async function customerLogout(req, res) {
  clearCustomerAuthCookie(res);
  return res.json({ success: true });
}

async function getAddresses(req, res) {
  try {
    const authenticated = await getAuthenticatedCustomer(req);
    let customerId = authenticated?.id || null;
    if (!customerId && req.query.customerId) {
      const admin = await getAdminSession(req);
      if (admin) customerId = String(req.query.customerId);
    }

    if (!customerId) {
      return res.json({ addresses: [] });
    }

    const addresses = await prisma.customerAddress.findMany({
      where: { customerId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });

    return res.json({ addresses });
  } catch (error) {
    console.error("Error fetching addresses:", error);
    return res.status(500).json({ error: "Failed to load saved addresses" });
  }
}

async function createAddress(req, res) {
  try {
    const authenticated = await getAuthenticatedCustomer(req);
    const customerId = authenticated?.id || null;
    if (!customerId) {
      return res.status(401).json({ error: "Please sign in to save addresses" });
    }

    const { label = "Home", address, landmark, locality, lat, lng, distanceKm, isDefault = false } = req.body || {};
    if (!address || !String(address).trim()) {
      return res.status(400).json({ error: "Address details are required" });
    }

    if (isDefault) {
      await prisma.customerAddress.updateMany({
        where: { customerId },
        data: { isDefault: false },
      });
    }

    const created = await prisma.customerAddress.create({
      data: {
        customerId,
        label: String(label).trim(),
        address: String(address).trim(),
        landmark: landmark ? String(landmark).trim() : null,
        locality: locality || "ANITS Campus & Hostels",
        lat: lat !== undefined && lat !== null ? Number(lat) : null,
        lng: lng !== undefined && lng !== null ? Number(lng) : null,
        distanceKm: distanceKm !== undefined && distanceKm !== null ? Number(distanceKm) : null,
        isDefault: Boolean(isDefault),
      },
    });

    if (isDefault) {
      await prisma.customerUser.update({
        where: { id: customerId },
        data: {
          address: created.address,
          landmark: created.landmark,
          locality: created.locality,
        },
      });
    }

    const addresses = await prisma.customerAddress.findMany({
      where: { customerId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });

    return res.json({ success: true, address: created, addresses });
  } catch (error) {
    console.error("Error saving address:", error);
    return res.status(500).json({ error: "Failed to save address" });
  }
}

async function deleteAddress(req, res) {
  try {
    const id = req.query.id;
    const authenticated = await getAuthenticatedCustomer(req);
    const customerId = authenticated?.id || null;

    if (!id || !customerId) {
      return res.status(400).json({ error: "Address ID and sign-in required" });
    }

    await prisma.customerAddress.deleteMany({
      where: { id: String(id), customerId },
    });

    const addresses = await prisma.customerAddress.findMany({
      where: { customerId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });

    return res.json({ success: true, addresses });
  } catch (error) {
    console.error("Error deleting address:", error);
    return res.status(500).json({ error: "Failed to delete address" });
  }
}

module.exports = {
  customerAuth,
  customerOtp,
  getCustomerSession,
  updateCustomerSession,
  customerLogout,
  getAddresses,
  createAddress,
  deleteAddress,
};
