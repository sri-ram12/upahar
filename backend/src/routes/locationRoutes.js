const express = require("express");
const { getDrivingRoute, geocodeAddress } = require("../controllers/locationController");

const router = express.Router();

router.get("/route", getDrivingRoute);
router.get("/geocode", geocodeAddress);

module.exports = router;
