
const multer = require("multer");

const MAX_FILE_SIZE = 25 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set([
  // Images
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",

  // Videos
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/3gpp",

  // Audio / voice notes
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/aac",
  "audio/wav",
  "audio/x-wav",
  "audio/ogg",
  "audio/webm",
  "audio/3gpp",

  // Documents
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
]);

const FILE_SIZE_LIMITS = {
  image: 10 * 1024 * 1024,
  video: 25 * 1024 * 1024,
  audio: 20 * 1024 * 1024,
  document: 20 * 1024 * 1024,
};

function getChatFileCategory(mimeType) {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/")) return "video";
  if (mimeType.startsWith("audio/")) return "audio";
  return "document";
}

const storage = multer.memoryStorage();

const uploader = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
  },
  fileFilter: (req, file, callback) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      const error = new Error("This file type is not supported in chat.");
      error.statusCode = 400;
      return callback(error);
    }

    callback(null, true);
  },
});

function uploadChatFile(req, res, next) {
  uploader.single("file")(req, res, (error) => {
    if (error) {
      if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
          error.message = "Chat file cannot exceed 25 MB.";
          error.statusCode = 413;
        } else {
          error.statusCode = 400;
        }
      }

      return next(error);
    }

    if (!req.file) {
      const missingFileError = new Error("Please select a file to upload.");
      missingFileError.statusCode = 400;
      return next(missingFileError);
    }

    const category = getChatFileCategory(req.file.mimetype);
    const allowedSize = FILE_SIZE_LIMITS[category];

    if (req.file.size > allowedSize) {
      const sizeError = new Error(
        `${category} files cannot exceed ${Math.round(
          allowedSize / (1024 * 1024)
        )} MB.`
      );
      sizeError.statusCode = 413;
      return next(sizeError);
    }

    req.chatFileCategory = category;
    next();
  });
}

module.exports = {
  uploadChatFile,
  getChatFileCategory,
  FILE_SIZE_LIMITS,
};
