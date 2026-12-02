const { EventEmitter } = require("events");
const { Server } = require("socket.io");
const { getAllowedOrigins } = require("../config/env");

const realtimeBus = new EventEmitter();
realtimeBus.setMaxListeners(200);

let io = null;

function initSocketServer(httpServer) {
  const allowedOrigins = getAllowedOrigins();

  io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin) || allowedOrigins.includes("*")) {
          return callback(null, true);
        }
        return callback(null, true);
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    },
    transports: ["websocket", "polling"],
  });

  io.on("connection", (socket) => {
    const panel = socket.handshake.query?.panel;
    if (panel && typeof panel === "string") {
      socket.join(`panel:${panel}`);
    }

    socket.on("join:order", (orderId) => {
      if (orderId) socket.join(`order:${orderId}`);
    });

    socket.on("join:panel", (panelName) => {
      if (panelName) socket.join(`panel:${panelName}`);
    });
  });

  return io;
}

function broadcastRealtimeEvent(event, payload) {
  const message = {
    event,
    payload,
    timestamp: new Date().toISOString(),
  };

  realtimeBus.emit("realtime-message", message);

  if (io) {
    io.emit("realtime-message", message);
    io.emit(event, payload);
  }
}

function subscribeRealtimeEvents(listener) {
  realtimeBus.on("realtime-message", listener);
  return () => {
    realtimeBus.off("realtime-message", listener);
  };
}

module.exports = {
  initSocketServer,
  broadcastRealtimeEvent,
  subscribeRealtimeEvents,
  getIo: () => io,
};

