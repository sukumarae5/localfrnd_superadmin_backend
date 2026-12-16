// src/modules/status/status.service.js
//
// Social Status (24h, friends-only). ALL privacy rules are enforced here, on
// the server, using ONLY req.user.id (the authenticated user). No user id
// coming from the client is trusted for authorisation.
//
// A viewer V may see owner O's active status when:
//   V === O, OR
//   - Friendship(V, O) is "accepted"      (pending / rejected / cancelled /
//                                          ended never grant access)
//   - no block exists in either direction
//   - O's account is active and not deleted
//   - status.expiresAt > now               (expired statuses never leave the API)

const ApiError = require("../../utils/apiError.util");
const { HTTP_STATUS } = require("../../constants");
const repo = require("./status.repository");
const media = require("./status.media.service");
const {
  STATUS_TTL_MS,
  MAX_ACTIVE_STATUSES_PER_USER,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  MAX_VIDEO_SECONDS,
  ALLOWED_IMAGE_MIME,
  ALLOWED_VIDEO_MIME,
  DEFAULT_TEXT_BACKGROUND,
  SOCKET_EVENTS,
  STATUS_TTL_HOURS,
} = require("./status.constants");

function error(statusCode, message) {
  return new ApiError(statusCode, message);
}

const notFound = () => error(HTTP_STATUS.NOT_FOUND, "Status not found or no longer available.");

// ---------------------------------------------------------------------------
// Socket helper (uses the existing Socket.IO server; never throws)
// ---------------------------------------------------------------------------

function emitToUsers(userIds, event, payload) {
  try {
    const { getIO } = require("../../socket/io");
    const io = getIO();
    for (const id of userIds) io.to(`user:${id}`).emit(event, payload);
  } catch (err) {
    // Realtime is best-effort; REST remains the source of truth.
  }
}

// ---------------------------------------------------------------------------
// Visibility
// ---------------------------------------------------------------------------

// Friends of `userId` minus anyone blocked either way.
async function getVisibleOwnerIds(userId) {
  const [friendIds, blocked] = await Promise.all([
    repo.listAcceptedFriendIds(userId),
    repo.listBlockedPeerIds(userId),
  ]);

  return friendIds.filter((id) => !blocked.has(id.toString()));
}

async function canViewOwner(viewerId, owner) {
  if (String(viewerId) === String(owner.id)) return true;
  if (owner.deletedAt || owner.status !== "active") return false;

  const friendship = await repo.findAcceptedFriendship(viewerId, owner.id);
  if (!friendship) return false;

  return !(await repo.isBlockedEitherWay(viewerId, owner.id));
}

// ---------------------------------------------------------------------------
// Serialisation
// ---------------------------------------------------------------------------

function serializeOwner(user) {
  return {
    userId: user.id.toString(),
    fullName: user.fullName,
    avatarUrl: user.avatarUrl,
    displayCode: user.displayCode,
  };
}

function serializeStatus(status, { viewerId, now = new Date() } = {}) {
  const isMine = String(status.userId) === String(viewerId);

  const item = {
    statusId: status.publicId,
    userId: status.userId.toString(),
    type: status.type,
    mediaUrl: media.signedMediaUrl(status.mediaPublicId, status.mediaResourceType),
    thumbnailUrl: media.signedThumbnailUrl(status.mediaPublicId, status.mediaResourceType),
    caption: status.caption,
    textContent: status.textContent,
    backgroundColor: status.backgroundColor,
    duration: status.duration,
    createdAt: status.createdAt,
    expiresAt: status.expiresAt,
    expiresInSeconds: Math.max(0, Math.floor((status.expiresAt.getTime() - now.getTime()) / 1000)),
    isMine,
  };

  if (isMine) {
    // Only the owner ever receives a viewer count.
    item.viewersCount = status._count ? status._count.views : 0;
  } else {
    item.viewedByMe = Boolean(status.views && status.views.length);
  }

  return item;
}

// Group by owner, oldest -> newest inside a group. Groups with unseen
// statuses come first (newest first), then fully-seen groups.
function groupByOwner(statuses, viewerId, now) {
  const map = new Map();

  for (const status of statuses) {
    const key = status.userId.toString();
    if (!map.has(key)) map.set(key, { user: serializeOwner(status.user), statuses: [] });
    map.get(key).statuses.push(serializeStatus(status, { viewerId, now }));
  }

  const groups = [...map.values()].map((group) => {
    const unseenCount = group.statuses.filter((s) => !s.viewedByMe).length;
    return {
      ...group,
      unseenCount,
      hasUnseen: unseenCount > 0,
      latestAt: group.statuses[group.statuses.length - 1].createdAt,
    };
  });

  groups.sort((a, b) => {
    if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
    return new Date(b.latestAt) - new Date(a.latestAt);
  });

  return groups;
}

// ---------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------

async function createStatus(userId, file, body = {}) {
  const now = new Date();

  const active = await repo.countActiveByUser(userId, now);
  if (active >= MAX_ACTIVE_STATUSES_PER_USER) {
    throw error(
      HTTP_STATUS.TOO_MANY_REQUESTS,
      `You can have at most ${MAX_ACTIVE_STATUSES_PER_USER} active statuses. Delete one or wait for it to expire.`
    );
  }

  const requestedType = body.type ? String(body.type).toUpperCase() : null;
  let type;
  let uploaded = null;
  const data = { userId: BigInt(userId), expiresAt: new Date(now.getTime() + STATUS_TTL_MS) };

  if (!file) {
    // ---- TEXT status ----
    if (requestedType && requestedType !== "TEXT") {
      throw error(HTTP_STATUS.BAD_REQUEST, `A ${requestedType} status requires a media file.`);
    }
    const text = (body.textContent || "").trim();
    if (!text) throw error(HTTP_STATUS.BAD_REQUEST, "Text status cannot be empty.");

    type = "TEXT";
    data.textContent = text;
    data.backgroundColor = body.backgroundColor || DEFAULT_TEXT_BACKGROUND;
  } else {
    // ---- IMAGE / VIDEO status ----
    if (requestedType === "TEXT") {
      throw error(HTTP_STATUS.BAD_REQUEST, "A text status cannot include a file.");
    }

    const declared = ALLOWED_IMAGE_MIME.includes(file.mimetype)
      ? "IMAGE"
      : ALLOWED_VIDEO_MIME.includes(file.mimetype)
      ? "VIDEO"
      : null;
    const actual = media.sniffMediaKind(file.buffer);

    if (!declared || !actual || declared !== actual) {
      throw error(HTTP_STATUS.BAD_REQUEST, "The uploaded file is not a valid image or video.");
    }
    if (requestedType && requestedType !== actual) {
      throw error(HTTP_STATUS.BAD_REQUEST, `File is a ${actual}, but type ${requestedType} was requested.`);
    }

    const limit = actual === "IMAGE" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
    if (file.size > limit) {
      throw error(HTTP_STATUS.PAYLOAD_TOO_LARGE || 413, `${actual === "IMAGE" ? "Images" : "Videos"} cannot exceed ${Math.round(limit / (1024 * 1024))} MB.`);
    }

    type = actual;

    try {
      uploaded = await media.uploadStatusMedia(file, type);
    } catch (err) {
      console.error("Status media upload failed:", err.message);
      throw error(HTTP_STATUS.BAD_REQUEST, "Could not upload the media. Please try again.");
    }

    if (type === "VIDEO" && (uploaded.duration || 0) > MAX_VIDEO_SECONDS) {
      await media.deleteStatusMedia(uploaded.mediaPublicId, uploaded.mediaResourceType);
      throw error(HTTP_STATUS.BAD_REQUEST, `Videos must be ${MAX_VIDEO_SECONDS} seconds or shorter.`);
    }

    data.mediaPublicId = uploaded.mediaPublicId;
    data.mediaResourceType = uploaded.mediaResourceType;
    data.mediaMimeType = file.mimetype;
    data.mediaSize = BigInt(file.size);
    data.duration = uploaded.duration;
    data.caption = (body.caption || "").trim() || null;
  }

  data.type = type;

  let created;
  try {
    created = await repo.createStatus(data);
  } catch (err) {
    if (uploaded) await media.deleteStatusMedia(uploaded.mediaPublicId, uploaded.mediaResourceType);
    throw err;
  }

  const viewerIds = await getVisibleOwnerIds(userId);
  emitToUsers(viewerIds, SOCKET_EVENTS.NEW, {
    statusId: created.publicId,
    userId: String(userId),
    type: created.type,
    createdAt: created.createdAt,
    expiresAt: created.expiresAt,
  });

  return serializeStatus(created, { viewerId: userId, now });
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

async function listFriendsStatuses(viewerId) {
  const now = new Date();
  const ownerIds = await getVisibleOwnerIds(viewerId);
  const rows = await repo.listActiveByOwners(ownerIds, viewerId, now);

  const groups = groupByOwner(rows, viewerId, now);
  return { groups, unseenCount: groups.reduce((sum, g) => sum + g.unseenCount, 0) };
}

async function listUnseen(viewerId) {
  const now = new Date();
  const ownerIds = await getVisibleOwnerIds(viewerId);
  const rows = await repo.listActiveByOwners(ownerIds, viewerId, now);

  const unseen = rows.filter((row) => !(row.views && row.views.length));
  const groups = groupByOwner(unseen, viewerId, now);

  return { count: unseen.length, groups };
}

async function listMyStatuses(userId) {
  const now = new Date();
  const rows = await repo.listMyActive(userId, now);

  return {
    count: rows.length,
    ttlHours: STATUS_TTL_HOURS,
    statuses: rows.map((row) => serializeStatus(row, { viewerId: userId, now })),
  };
}

async function listUserStatuses(viewerId, ownerId) {
  const now = new Date();

  if (String(viewerId) === String(ownerId)) {
    return listMyStatuses(viewerId);
  }

  const friendship = await repo.findAcceptedFriendship(viewerId, ownerId);
  const blocked = friendship ? await repo.isBlockedEitherWay(viewerId, ownerId) : false;

  if (!friendship || blocked) {
    throw error(HTTP_STATUS.FORBIDDEN, "Statuses are only visible to friends.");
  }

  const rows = await repo.listActiveByOwners([BigInt(ownerId)], viewerId, now);
  const groups = groupByOwner(rows, viewerId, now);

  return {
    user: groups[0] ? groups[0].user : null,
    count: rows.length,
    statuses: groups[0] ? groups[0].statuses : [],
  };
}

async function getStatus(viewerId, statusPublicId) {
  const now = new Date();
  const status = await repo.findActiveByPublicId(statusPublicId, now, viewerId);

  // Missing, expired, or not visible to this viewer: same answer on purpose.
  if (!status || !(await canViewOwner(viewerId, status.user))) throw notFound();

  return { user: serializeOwner(status.user), status: serializeStatus(status, { viewerId, now }) };
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

async function recordView(viewerId, statusPublicId) {
  const now = new Date();
  const status = await repo.findActiveByPublicId(statusPublicId, now, viewerId);

  if (!status || !(await canViewOwner(viewerId, status.user))) throw notFound();

  // Owners looking at their own status are not "viewers".
  if (String(status.userId) === String(viewerId)) return { recorded: false };

  const created = await repo.insertViewIfAbsent(status.id, viewerId);

  if (created) {
    const viewersCount = await repo.countViews(status.id);
    emitToUsers([status.userId.toString()], SOCKET_EVENTS.VIEWED, {
      statusId: status.publicId,
      viewerId: String(viewerId),
      viewersCount,
      viewedAt: new Date(),
    });
  }

  // The viewer is intentionally not told the viewer count.
  return { recorded: created };
}

async function listViewers(requesterId, statusPublicId, { limit, offset }) {
  const status = await repo.findActiveByPublicId(statusPublicId, new Date(), requesterId);

  if (!status) throw notFound();

  // Owner only. Nobody else ever gets viewer information.
  if (String(status.userId) !== String(requesterId)) {
    throw error(HTTP_STATUS.FORBIDDEN, "Only the status owner can see who viewed it.");
  }

  const { rows, total } = await repo.listViewers(status.id, { limit, offset });

  return {
    statusId: status.publicId,
    totalViewers: total,
    viewers: rows.map((row) => ({
      userId: row.viewer.id.toString(),
      fullName: row.viewer.fullName,
      avatarUrl: row.viewer.avatarUrl,
      displayCode: row.viewer.displayCode,
      viewedAt: row.viewedAt,
    })),
    limit,
    offset,
    hasMore: offset + rows.length < total,
  };
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

async function deleteStatus(userId, statusPublicId) {
  const status = await repo.findAnyByPublicId(statusPublicId);

  if (!status) throw notFound();
  if (String(status.userId) !== String(userId)) {
    throw error(HTTP_STATUS.FORBIDDEN, "You can only delete your own status.");
  }

  await repo.deleteById(status.id); // StatusView rows cascade
  await media.deleteStatusMedia(status.mediaPublicId, status.mediaResourceType);

  const viewerIds = await getVisibleOwnerIds(userId);
  emitToUsers([String(userId), ...viewerIds.map(String)], SOCKET_EVENTS.DELETED, {
    statusId: status.publicId,
    userId: String(userId),
  });

  return { deleted: true, statusId: status.publicId };
}

// ---------------------------------------------------------------------------
// Privacy (fixed policy: nothing user-configurable, so no extra table)
// ---------------------------------------------------------------------------

function getPrivacy() {
  return {
    audience: "friends",
    editable: false,
    rules: {
      acceptedFriendsOnly: true,
      blockedUsersExcluded: true,
      pendingOrRejectedRequestsHaveNoAccess: true,
      ownerAlwaysSeesOwnStatus: true,
      viewerListVisibleToOwnerOnly: true,
    },
    expiresInHours: STATUS_TTL_HOURS,
    limits: {
      maxActiveStatuses: MAX_ACTIVE_STATUSES_PER_USER,
      maxVideoSeconds: MAX_VIDEO_SECONDS,
      maxImageMB: Math.round(MAX_IMAGE_BYTES / (1024 * 1024)),
      maxVideoMB: Math.round(MAX_VIDEO_BYTES / (1024 * 1024)),
    },
  };
}

// Called when a block is created/removed so both clients refresh their rings.
function notifyAvailabilityChanged(userA, userB) {
  emitToUsers([String(userA)], SOCKET_EVENTS.AVAILABILITY, { userId: String(userB) });
  emitToUsers([String(userB)], SOCKET_EVENTS.AVAILABILITY, { userId: String(userA) });
}

module.exports = {
  createStatus,
  listFriendsStatuses,
  listUnseen,
  listMyStatuses,
  listUserStatuses,
  getStatus,
  recordView,
  listViewers,
  deleteStatus,
  getPrivacy,
  notifyAvailabilityChanged,
};
