const express = require("express");
const { getOrders, createOrder, getOrderById, updateOrder } = require("../controllers/orderController");

const router = express.Router();

router.get("/", getOrders);
router.post("/", createOrder);
router.get("/:id", getOrderById);
router.put("/:id", updateOrder);

module.exports = router;
