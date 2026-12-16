// src/modules/status/status.cleanup.js
// Reads already hide expired statuses (every query filters expiresAt > now).
// This job reclaims space: deletes expired rows (views cascade) and the
// Cloudinary assets. Idempotent, so running on several instances is safe.
const repo = require("./status.repository");
const media = require("./status.media.service");
const { CLEANUP_BATCH_SIZE, CLEANUP_INTERVAL_MS } = require("./status.constants");

let running = false;

async function purgeExpiredStatuses(now = new Date()) {
  if (running) return 0;
  running = true;

  let total = 0;

  try {
    for (;;) {
      const batch = await repo.findExpired(now, CLEANUP_BATCH_SIZE);
      if (!batch.length) break;

      await repo.deleteManyByIds(batch.map((row) => row.id));
      await Promise.all(batch.map((row) => media.deleteStatusMedia(row.mediaPublicId, row.mediaResourceType)));

      total += batch.length;
      if (batch.length < CLEANUP_BATCH_SIZE) break;
    }
  } catch (err) {
    console.error("Status cleanup failed:", err.message);
  } finally {
    running = false;
  }

  return total;
}

function startStatusCleanup() {
  const timer = setInterval(() => purgeExpiredStatuses(), CLEANUP_INTERVAL_MS);
  timer.unref(); // never keep the process alive
  setTimeout(() => purgeExpiredStatuses(), 30 * 1000).unref();
  return timer;
}

module.exports = { purgeExpiredStatuses, startStatusCleanup };
