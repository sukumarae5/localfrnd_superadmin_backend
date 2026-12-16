// src/modules/status/status.media.service.js
// Cloudinary handling for status media.
//
// Assets are uploaded with type "authenticated": the CDN refuses unsigned
// URLs, so a media URL only works if our API signed it for an authorised
// request. We store the public id and sign on every response.

const crypto = require("crypto");
const cloudinary = require("../../config/cloudinary");
const { CLOUDINARY_FOLDER } = require("./status.constants");

function resourceTypeFor(kind) {
  return kind === "VIDEO" ? "video" : "image";
}

function uploadToCloudinary(buffer, options) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (error, result) => {
      if (error) return reject(error);
      if (!result) return reject(new Error("Cloudinary returned no upload result."));
      resolve(result);
    });
    stream.end(buffer);
  });
}

async function uploadStatusMedia(file, kind) {
  if (!file || !file.buffer) throw new Error("Status media file is missing.");

  const resourceType = resourceTypeFor(kind);

  const result = await uploadToCloudinary(file.buffer, {
    folder: `${CLOUDINARY_FOLDER}/${resourceType}`,
    public_id: crypto.randomUUID(),
    resource_type: resourceType,
    type: "authenticated",
    overwrite: false,
    unique_filename: false,
    use_filename: false,
  });

  return {
    mediaPublicId: result.public_id,
    mediaResourceType: result.resource_type || resourceType,
    duration: result.duration ? Math.ceil(result.duration) : null,
  };
}

async function deleteStatusMedia(publicId, resourceType) {
  if (!publicId) return null;
  if (!["image", "video"].includes(resourceType)) return null;

  try {
    return await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType,
      type: "authenticated",
      invalidate: true,
    });
  } catch (error) {
    // Cleanup must never hide the original operation.
    console.warn("Status Cloudinary cleanup failed:", publicId, error.message);
    return null;
  }
}

function signedMediaUrl(publicId, resourceType) {
  if (!publicId) return null;
  return cloudinary.url(publicId, {
    resource_type: resourceType,
    type: "authenticated",
    sign_url: true,
    secure: true,
  });
}

// Video poster frame (first second) as a small JPEG.
function signedThumbnailUrl(publicId, resourceType) {
  if (!publicId || resourceType !== "video") return null;
  return cloudinary.url(publicId, {
    resource_type: "video",
    type: "authenticated",
    sign_url: true,
    secure: true,
    format: "jpg",
    transformation: [{ width: 480, crop: "limit", start_offset: 0 }],
  });
}

// Do not trust the client-supplied mimetype: check the file signature.
// Returns "IMAGE" | "VIDEO" | null.
function sniffMediaKind(buffer) {
  if (!buffer || buffer.length < 12) return null;

  const hex = buffer.subarray(0, 12).toString("hex");

  if (hex.startsWith("ffd8ff")) return "IMAGE"; // JPEG
  if (hex.startsWith("89504e470d0a1a0a")) return "IMAGE"; // PNG
  if (hex.startsWith("52494646") && buffer.subarray(8, 12).toString("ascii") === "WEBP") {
    return "IMAGE"; // WEBP
  }
  if (buffer.subarray(4, 8).toString("ascii") === "ftyp") return "VIDEO"; // MP4 / MOV / 3GP
  if (hex.startsWith("1a45dfa3")) return "VIDEO"; // WEBM / MKV

  return null;
}

module.exports = {
  uploadStatusMedia,
  deleteStatusMedia,
  signedMediaUrl,
  signedThumbnailUrl,
  sniffMediaKind,
};
