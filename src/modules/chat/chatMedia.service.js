
const crypto = require("crypto");
const path = require("path");

const cloudinary = require("../../config/cloudinary");

const CHAT_FOLDER = "lokalfrnd/chat";

function getResourceType(category) {
  // Cloudinary stores audio using its video resource type.
  if (category === "image") return "image";
  if (category === "document") return "raw";
  return "video";
}

function getSafeExtension(originalName) {
  const extension = path.extname(originalName || "")
    .toLowerCase()
    .replace(/[^.a-z0-9]/g, "");

  return extension;
}

function uploadToCloudinary(buffer, options) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      options,
      (error, result) => {
        if (error) return reject(error);
        if (!result) {
          return reject(new Error("Cloudinary returned no upload result."));
        }
        resolve(result);
      }
    );

    stream.end(buffer);
  });
}

async function uploadChatMedia(file, category) {
  if (!file || !file.buffer) {
    throw new Error("Chat media file is missing.");
  }

  const resourceType = getResourceType(category);
  const extension = getSafeExtension(file.originalname);

  // Raw files should include their extension in the public_id.
  const publicId = crypto.randomUUID();

  const cloudinaryPublicId =
    resourceType === "raw" && extension
      ? `${publicId}${extension}`
      : publicId;

  const result = await uploadToCloudinary(file.buffer, {
    folder: `${CHAT_FOLDER}/${category}`,
    public_id: cloudinaryPublicId,
    resource_type: resourceType,
    overwrite: false,
    unique_filename: false,
    use_filename: false,
  });

  return {
    mediaUrl: result.secure_url,
    mediaPublicId: result.public_id,
    mediaResourceType: result.resource_type,
    mediaMimeType: file.mimetype,
    mediaName: sanitizeFileName(file.originalname),
    mediaSize: BigInt(file.size),
    mediaFormat: result.format || null,
    duration: result.duration
      ? Math.round(result.duration)
      : null,
  };
}

async function deleteChatMedia(publicId, resourceType) {
  if (!publicId) return null;

  const validResourceTypes = ["image", "video", "raw"];

  if (!validResourceTypes.includes(resourceType)) {
    throw new Error("Invalid Cloudinary resource type for chat media.");
  }

  try {
    return await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
      invalidate: true,
    });
  } catch (error) {
    // Cleanup failure must not hide the original database operation.
    console.warn(
      "Chat Cloudinary cleanup failed:",
      publicId,
      error.message
    );
    return null;
  }
}

function sanitizeFileName(originalName) {
  const fileName = path
    .basename(String(originalName || ""))
    .replace(/[\\/]/g, "")
    .replace(/[\x00-\x1F\x7F]/g, "")
    .trim();

  return fileName.slice(0, 255) || "attachment";
}

module.exports = {
  uploadChatMedia,
  deleteChatMedia,
};
