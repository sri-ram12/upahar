const express = require("express");
const { uploadMiddleware, uploadImage, serveUploadedImage } = require("../controllers/uploadController");

const router = express.Router();

router.post("/upload", uploadMiddleware.single("file"), uploadImage);
router.get("/uploads/:filename", serveUploadedImage);

module.exports = router;
