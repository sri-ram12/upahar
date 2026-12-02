const { prisma } = require("../config/db");

module.exports = {
  prisma,
  ORDER_STATUSES: [
    "PENDING",
    "CONFIRMED",
    "PREPARING",
    "FOOD_READY",
    "OUT_FOR_DELIVERY",
    "ARRIVED",
    "DELIVERED",
    "CANCELLED",
  ],
  ORDER_TYPES: ["DELIVERY", "TAKEAWAY", "DINE_IN"],
  PAYMENT_METHODS: ["COD", "UPI", "QR_ON_DELIVERY"],
  PAYMENT_STATUSES: ["PENDING", "VERIFICATION_PENDING", "PAID"],
};
