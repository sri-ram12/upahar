const path = require("path");
const fs = require("fs/promises");
const multer = require("multer");
const { getAdminSession } = require("../middleware/auth");

const UPLOADS_DIR = path.join(__dirname, "..", "..", "uploads");

const ALLOWED_TYPES = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

const MIME_MAP = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

async function uploadImage(req, res) {
  const session = await getAdminSession(req);
  if (!session) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: "No image file provided" });
    }

    const ext = ALLOWED_TYPES[file.mimetype];
    if (!ext) {
      return res.status(400).json({
        error: "Unsupported file type. Please upload JPG, PNG, WebP, or GIF.",
      });
    }

    const safeBase =
      (file.originalname || "dish")
        .replace(/\.[^.]+$/, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "")
        .slice(0, 40) || "dish";

    const filename = `${safeBase}-${Date.now()}${ext}`;
    await fs.mkdir(UPLOADS_DIR, { recursive: true });
    await fs.writeFile(path.join(UPLOADS_DIR, filename), file.buffer);

    return res.json({
      success: true,
      url: `/api/uploads/${filename}`,
      filename,
    });
  } catch (error) {
    console.error("Image upload error:", error);
    return res.status(500).json({ error: "Failed to upload image" });
  }
}

async function serveUploadedImage(req, res) {
  try {
    const cleanName = path.basename(req.params.filename || "");
    const ext = path.extname(cleanName).toLowerCase();
    const mime = MIME_MAP[ext];
    if (!mime) {
      return res.status(404).json({ error: "Not found" });
    }

    const filePath = path.join(UPLOADS_DIR, cleanName);
    const data = await fs.readFile(filePath);

    res.setHeader("Content-Type", mime);
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    return res.status(200).send(data);
  } catch {
    return res.status(404).json({ error: "Image not found" });
  }
}

module.exports = {
  uploadMiddleware,
  uploadImage,
  serveUploadedImage,
};
