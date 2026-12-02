const express = require("express");
const {
  customerAuth,
  customerOtp,
  getCustomerSession,
  updateCustomerSession,
  customerLogout,
  getAddresses,
  createAddress,
  deleteAddress,
} = require("../controllers/customerController");

const router = express.Router();

router.post("/auth", customerAuth);
router.post("/otp", customerOtp);
router.get("/session", getCustomerSession);
router.patch("/session", updateCustomerSession);
router.delete("/session", customerLogout);
router.post("/logout", customerLogout);
router.get("/addresses", getAddresses);
router.post("/addresses", createAddress);
router.delete("/addresses", deleteAddress);

module.exports = router;
