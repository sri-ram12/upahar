const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env") });

const http = require("http");
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");

const { PORT, getAllowedOrigins } = require("./config/env");
const { prisma } = require("./config/db");
const { initSocketServer, subscribeRealtimeEvents } = require("./sockets");

const authRoutes = require("./routes/authRoutes");
const customerRoutes = require("./routes/customerRoutes");
const menuRoutes = require("./routes/menuRoutes");
const categoryRoutes = require("./routes/categoryRoutes");
const orderRoutes = require("./routes/orderRoutes");
const deliveryRoutes = require("./routes/deliveryRoutes");
const restaurantRoutes = require("./routes/restaurantRoutes");
const uploadRoutes = require("./routes/uploadRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const locationRoutes = require("./routes/locationRoutes");

const app = express();
const server = http.createServer(app);

// Initialize Socket.IO real-time engine
initSocketServer(server);

const allowedOrigins = getAllowedOrigins();

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin) || allowedOrigins.includes("*")) {
        return callback(null, true);
      }
      return callback(null, true);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  })
);

app.use(cookieParser());
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Security headers
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});

// Root & Health check
app.get("/", (req, res) => {
  res.json({
    status: "ok",
    service: "upahar-central-backend",
    endpoints: ["/health", "/api/websites", "/api/menu", "/api/orders"],
  });
});

app.get("/health", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: "ok",
      service: "upahar-central-backend",
      database: "connected",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    res.status(500).json({
      status: "error",
      database: "disconnected",
      error: error?.message || "Database error",
    });
  }
});

// Centralized REST API Routes
app.use("/api/auth", authRoutes);
app.use("/api/customer", customerRoutes);
app.use("/api/menu", menuRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/delivery", deliveryRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/location", locationRoutes);
app.use("/api", restaurantRoutes);
app.use("/api", uploadRoutes);

// Legacy SSE fallback endpoint (in addition to primary Socket.IO)
app.get("/api/realtime/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform, no-store");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  res.write("retry: 1000\n\n");
  res.write(
    `data: ${JSON.stringify({
      event: "ORDER_UPDATED",
      payload: { connected: true, message: "Realtime stream active" },
      timestamp: new Date().toISOString(),
    })}\n\n`
  );

  const unsubscribe = subscribeRealtimeEvents((msg) => {
    res.write(`data: ${JSON.stringify(msg)}\n\n`);
  });

  const ping = setInterval(() => {
    res.write(`: ping ${new Date().toISOString()}\n\n`);
  }, 15000);

  req.on("close", () => {
    clearInterval(ping);
    unsubscribe();
  });
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`🚀 UPAHAR Centralized Backend + Socket.IO running on http://localhost:${PORT}`);
  });
}

module.exports = app;
