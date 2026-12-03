const express = require("express");
const {
  createPaymentOrder,
  verifyOnlinePayment,
  handlePaymentWebhook,
  processRefund,
  getTransactions,
} = require("../controllers/paymentController");

const router = express.Router();

router.post("/create-order", createPaymentOrder);
router.post("/verify", verifyOnlinePayment);
router.post("/webhook", handlePaymentWebhook);
router.post("/refund", processRefund);
router.get("/transactions", getTransactions);

module.exports = router;
