// src/middleware/statusUpload.middleware.js
// Multipart parsing for POST /api/status/upload (field "file", optional:
// text statuses have no file). Deeper checks (signature, duration) are in
// status.service.js.

const multer = require("multer");
const {
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  ALLOWED_IMAGE_MIME,
  ALLOWED_VIDEO_MIME,
} = require("../modules/status/status.constants");

const ALLOWED = new Set([...ALLOWED_IMAGE_MIME, ...ALLOWED_VIDEO_MIME]);

const uploader = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_VIDEO_BYTES, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!ALLOWED.has(file.mimetype)) {
      const error = new Error("Only JPEG, PNG, WEBP images and MP4, MOV, 3GP, WEBM videos are allowed.");
      error.statusCode = 400;
      return callback(error);
    }
    callback(null, true);
  },
});

function uploadStatusFile(req, res, next) {
  uploader.single("file")(req, res, (error) => {
    if (error) {
      if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
          error.message = `Status media cannot exceed ${Math.round(MAX_VIDEO_BYTES / (1024 * 1024))} MB.`;
          error.statusCode = 413;
        } else {
          error.statusCode = 400;
        }
      }
      return next(error);
    }

    if (req.file && ALLOWED_IMAGE_MIME.includes(req.file.mimetype) && req.file.size > MAX_IMAGE_BYTES) {
      const sizeError = new Error(`Images cannot exceed ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB.`);
      sizeError.statusCode = 413;
      return next(sizeError);
    }

    next();
  });
}

module.exports = { uploadStatusFile };
