const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const { prisma } = require("../config/db");
const {
  ADMIN_COOKIE_NAME,
  CUSTOMER_FRONTEND_URL,
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  GOOGLE_REDIRECT_URI,
  isProduction,
} = require("../config/env");
const {
  cookieOptions,
  getAdminSession,
  signAdminToken,
  signCustomerToken,
  setCustomerAuthCookie,
} = require("../middleware/auth");
const { rateLimit, getClientIp } = require("../middleware/rateLimit");

function getPublicBackendOrigin(req) {
  const forwardedHost = req.headers["x-forwarded-host"]?.split(",")[0]?.trim();
  const forwardedProto = req.headers["x-forwarded-proto"]?.split(",")[0]?.trim();
  if (forwardedHost) {
    return `${forwardedProto || "https"}://${forwardedHost}`;
  }
  const host = req.headers.host || "localhost:5000";
  const proto = req.protocol || "http";
  return `${proto}://${host}`;
}

function resolveGoogleRedirectUri(req, backendOrigin) {
  if (GOOGLE_REDIRECT_URI) return GOOGLE_REDIRECT_URI;
  return `${backendOrigin}/api/auth/google/callback`;
}

async function adminLogin(req, res) {
  try {
    const clientIp = getClientIp(req);
    const rl = rateLimit(clientIp, {
      intervalMs: 5 * 60 * 1000,
      maxRequests: 5,
      prefix: "admin_login",
    });

    if (!rl.success) {
      res.setHeader("Retry-After", String(rl.resetSeconds));
      return res.status(429).json({
        error: `Too many login attempts. Please wait ${rl.resetSeconds} seconds before trying again.`,
      });
    }

    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    const admin = await prisma.adminUser.findUnique({
      where: { email: String(email).toLowerCase().trim() },
    });

    if (!admin) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const isValid = await bcrypt.compare(String(password), admin.passwordHash);
    if (!isValid) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const token = signAdminToken({
      id: admin.id,
      email: admin.email,
      name: admin.name,
      role: admin.role,
    });

    res.cookie(ADMIN_COOKIE_NAME, token, cookieOptions(7 * 24 * 60 * 60 * 1000));

    return res.json({
      success: true,
      token,
      user: {
        id: admin.id,
        email: admin.email,
        name: admin.name,
        role: admin.role,
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ error: "Internal server error" });
  }
}

async function adminLogout(req, res) {
  res.cookie(ADMIN_COOKIE_NAME, "", cookieOptions(0));
  return res.json({ success: true });
}

async function adminSession(req, res) {
  const session = await getAdminSession(req);
  if (!session) {
    return res.status(401).json({ authenticated: false, user: null });
  }
  return res.json({ authenticated: true, user: session });
}

async function googleAuthStart(req, res) {
  const backendOrigin = getPublicBackendOrigin(req);
  const redirectParam = req.query.redirect || "/";
  const safeRedirect = String(redirectParam).startsWith("/") ? String(redirectParam) : "/";
  const frontendOrigin = req.query.origin ? String(req.query.origin).replace(/\/+$/, "") : CUSTOMER_FRONTEND_URL;

  const redirectUri = resolveGoogleRedirectUri(req, backendOrigin);

  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    const sep = safeRedirect.includes("?") ? "&" : "?";
    return res.redirect(`${frontendOrigin}${safeRedirect}${sep}authError=google_not_configured`);
  }

  const state = crypto.randomBytes(24).toString("hex");
  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", GOOGLE_CLIENT_ID);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid email profile");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("prompt", "select_account");

  res.cookie(
    "upahar_google_oauth_state",
    JSON.stringify({ state, redirectTo: safeRedirect, frontendOrigin }),
    {
      httpOnly: true,
      sameSite: isProduction ? "none" : "lax",
      secure: isProduction,
      path: "/",
      maxAge: 600 * 1000,
    }
  );

  return res.redirect(authUrl.toString());
}

async function googleAuthCallback(req, res) {
  const backendOrigin = getPublicBackendOrigin(req);
  const code = req.query.code;
  const returnedState = req.query.state;
  const oauthError = req.query.error;

  const stateCookieRaw = req.cookies?.upahar_google_oauth_state;
  let expectedState = null;
  let redirectTo = "/";
  let frontendOrigin = CUSTOMER_FRONTEND_URL;

  if (stateCookieRaw) {
    try {
      const parsed = JSON.parse(stateCookieRaw);
      expectedState = parsed.state || null;
      if (parsed.redirectTo && parsed.redirectTo.startsWith("/")) {
        redirectTo = parsed.redirectTo;
      }
      if (parsed.frontendOrigin) {
        frontendOrigin = parsed.frontendOrigin;
      }
    } catch {}
  }

  const clearStateAndRedirect = (targetUrl) => {
    res.cookie("upahar_google_oauth_state", "", cookieOptions(0));
    return res.redirect(targetUrl);
  };

  const sep = redirectTo.includes("?") ? "&" : "?";

  if (oauthError) {
    return clearStateAndRedirect(`${frontendOrigin}${redirectTo}${sep}authError=google_cancelled`);
  }

  if (!code || !returnedState || !expectedState || returnedState !== expectedState) {
    return clearStateAndRedirect(`${frontendOrigin}${redirectTo}${sep}authError=google_state_invalid`);
  }

  const redirectUri = resolveGoogleRedirectUri(req, backendOrigin);

  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    return clearStateAndRedirect(`${frontendOrigin}${redirectTo}${sep}authError=google_not_configured`);
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: String(code),
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });

    const tokenJson = await tokenRes.json();
    if (!tokenRes.ok || !tokenJson.access_token) {
      return clearStateAndRedirect(`${frontendOrigin}${redirectTo}${sep}authError=google_token_failed`);
    }

    const profileRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    });
    const profile = await profileRes.json();

    if (!profileRes.ok || !profile.sub || !profile.email) {
      return clearStateAndRedirect(`${frontendOrigin}${redirectTo}${sep}authError=google_profile_failed`);
    }

    const cleanEmail = profile.email.trim().toLowerCase();
    const displayName = (profile.name || cleanEmail.split("@")[0]).trim();

    let customer = await prisma.customerUser.findFirst({
      where: {
        OR: [{ googleId: profile.sub }, { email: cleanEmail }],
      },
      include: { addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] } },
    });

    if (customer) {
      customer = await prisma.customerUser.update({
        where: { id: customer.id },
        data: {
          googleId: customer.googleId || profile.sub,
          email: cleanEmail,
          emailVerified: profile.email_verified !== false,
          avatarUrl: profile.picture || customer.avatarUrl,
          authProvider: customer.passwordHash ? "HYBRID" : "GOOGLE",
        },
        include: { addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] } },
      });
    } else {
      customer = await prisma.customerUser.create({
        data: {
          name: displayName,
          email: cleanEmail,
          emailVerified: profile.email_verified !== false,
          googleId: profile.sub,
          avatarUrl: profile.picture || null,
          authProvider: "GOOGLE",
        },
        include: { addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] } },
      });
    }

    const sessionToken = signCustomerToken(customer);
    setCustomerAuthCookie(res, sessionToken);
    return clearStateAndRedirect(`${frontendOrigin}${redirectTo}${sep}authSuccess=google&token=${encodeURIComponent(sessionToken)}`);
  } catch (err) {
    console.error("Google OAuth callback error:", err);
    return clearStateAndRedirect(`${frontendOrigin}${redirectTo}${sep}authError=google_server_error`);
  }
}

module.exports = {
  adminLogin,
  adminLogout,
  adminSession,
  googleAuthStart,
  googleAuthCallback,
};
