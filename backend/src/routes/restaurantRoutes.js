const express = require("express");
const {
  getRestaurantSettings,
  updateRestaurantSettings,
  getWebsites,
  updateWebsite,
  getCoupons,
  postCoupons,
  updateCoupon,
  getGallery,
  createGalleryImage,
  deleteGalleryImage,
  submitContactMessage,
  getContactMessages,
  updateContactMessage,
  deleteContactMessage,
  generateQrCode,
} = require("../controllers/restaurantController");

const router = express.Router();

router.get("/restaurant", getRestaurantSettings);
router.put("/restaurant", updateRestaurantSettings);

router.get("/websites", getWebsites);
router.put("/websites", updateWebsite);

router.get("/coupons", getCoupons);
router.post("/coupons", postCoupons);
router.put("/coupons", updateCoupon);

router.get("/gallery", getGallery);
router.post("/gallery", createGalleryImage);
router.delete("/gallery", deleteGalleryImage);

router.post("/contact", submitContactMessage);
router.get("/contact", getContactMessages);
router.patch("/contact", updateContactMessage);
router.delete("/contact", deleteContactMessage);

router.get("/qr", generateQrCode);

module.exports = router;
