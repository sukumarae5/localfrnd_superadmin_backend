// src/modules/status/status.constants.js
// Social Status (24h stories). Not related to ../rj/status (RJ presence).

const STATUS_TTL_HOURS = 24;
const STATUS_TTL_MS = STATUS_TTL_HOURS * 60 * 60 * 1000;

// Abuse guard: how many active (non-expired) statuses one user may have.
const MAX_ACTIVE_STATUSES_PER_USER = 30;

const MAX_CAPTION_LENGTH = 700;
const MAX_TEXT_LENGTH = 700;

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 30 * 1024 * 1024;
const MAX_VIDEO_SECONDS = 30;

const STATUS_TYPES = ["IMAGE", "VIDEO", "TEXT"];

const ALLOWED_IMAGE_MIME = ["image/jpeg", "image/png", "image/webp"];
const ALLOWED_VIDEO_MIME = [
  "video/mp4",
  "video/quicktime",
  "video/3gpp",
  "video/webm",
];

// Used when a text status does not send a colour.
const DEFAULT_TEXT_BACKGROUND = "#6C3CE1";

const CLOUDINARY_FOLDER = "lokalfrnd/status";

const DEFAULT_VIEWERS_PAGE_SIZE = 50;
const MAX_VIEWERS_PAGE_SIZE = 100;

// Expired-status purge (rows + Cloudinary assets).
const CLEANUP_INTERVAL_MS = 10 * 60 * 1000;
const CLEANUP_BATCH_SIZE = 200;

// Socket.IO events (rooms are the existing `user:<id>` rooms).
const SOCKET_EVENTS = {
  NEW: "status:new",
  DELETED: "status:deleted",
  VIEWED: "status:viewed", // owner only
  AVAILABILITY: "status:availability", // friendship / block changed
};

module.exports = {
  STATUS_TTL_HOURS,
  STATUS_TTL_MS,
  MAX_ACTIVE_STATUSES_PER_USER,
  MAX_CAPTION_LENGTH,
  MAX_TEXT_LENGTH,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  MAX_VIDEO_SECONDS,
  STATUS_TYPES,
  ALLOWED_IMAGE_MIME,
  ALLOWED_VIDEO_MIME,
  DEFAULT_TEXT_BACKGROUND,
  CLOUDINARY_FOLDER,
  DEFAULT_VIEWERS_PAGE_SIZE,
  MAX_VIEWERS_PAGE_SIZE,
  CLEANUP_INTERVAL_MS,
  CLEANUP_BATCH_SIZE,
  SOCKET_EVENTS,
};
