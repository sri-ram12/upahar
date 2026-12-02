const express = require("express");
const {
  adminLogin,
  adminLogout,
  adminSession,
  googleAuthStart,
  googleAuthCallback,
} = require("../controllers/authController");

const router = express.Router();

router.post("/login", adminLogin);
router.post("/logout", adminLogout);
router.get("/session", adminSession);
router.get("/google", googleAuthStart);
router.get("/google/callback", googleAuthCallback);

module.exports = router;
