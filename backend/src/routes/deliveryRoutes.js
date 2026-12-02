const express = require("express");
const {
  getDeliveryAuth,
  deliveryLogout,
  deliveryLogin,
  getDeliveryAgents,
  createDeliveryAgent,
  updateDeliveryAgent,
  deleteDeliveryAgent,
} = require("../controllers/deliveryController");

const router = express.Router();

router.get("/auth", getDeliveryAuth);
router.post("/auth", deliveryLogin);
router.delete("/auth", deliveryLogout);

router.get("/agents", getDeliveryAgents);
router.post("/agents", createDeliveryAgent);
router.put("/agents", updateDeliveryAgent);
router.delete("/agents", deleteDeliveryAgent);

module.exports = router;
