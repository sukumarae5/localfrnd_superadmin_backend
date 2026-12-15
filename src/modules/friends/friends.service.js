
// src/modules/friends/friends.service.js

const ApiError = require("../../utils/apiError.util");
const { HTTP_STATUS } = require("../../constants");

const repo = require("./friends.repository");

const notificationService = require("../notifications/notification.service");
const {
  NOTIFICATION_TYPES,
} = require("../notifications/notification.constants");
const blockService = require("../blocks/block.service");

// --------------------------------------------------
// SOCKET HELPERS
// --------------------------------------------------

function getIOSafe() {
  try {
    return require("../../socket/io").getIO();
  } catch (_) {
    return null;
  }
}

function emitToUser(userId, event, payload) {
  const io = getIOSafe();

  if (io) {
    io.to(`user:${userId}`).emit(event, payload);
  }
}

// --------------------------------------------------
// SERIALIZATION
// --------------------------------------------------

function serializeUserSummary(user) {
  if (!user) return null;

  return {
    userId: user.id.toString(),
    publicId: user.publicId,
    fullName: user.fullName,
    avatarUrl: user.avatarUrl,
  };
}

function counterpartOf(friendship, meId) {
  const me = BigInt(meId);

  const other =
    friendship.userId1 === me
      ? friendship.user2
      : friendship.user1;

  return serializeUserSummary(other);
}

function serializeFriendship(friendship, meId) {
  return {
    requestPublicId: friendship.publicId,
    status: friendship.status,
    friend: counterpartOf(friendship, meId),
    createdAt: friendship.requestedAt || friendship.createdAt,
    updatedAt: friendship.updatedAt,
  };
}

// Used when repository returns an accepted friendship without
// included user1/user2 relations.
async function serializeAcceptedFriendship(friendship, meId) {
  const me = BigInt(meId);

  const otherId =
    friendship.userId1 === me
      ? friendship.userId2
      : friendship.userId1;

  const otherUser = await repo.findUserSummary(otherId);

  return {
    requestPublicId: friendship.publicId,
    status: friendship.status,
    friend: serializeUserSummary(otherUser),
    createdAt: friendship.requestedAt || friendship.createdAt,
    updatedAt: friendship.updatedAt,
  };
}

// --------------------------------------------------
// SEND FRIEND REQUEST
// --------------------------------------------------

async function sendRequest(fromUserId, toUserId) {
  if (String(fromUserId) === String(toUserId)) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      "You can't friend-request yourself"
    );
  }

  await blockService.assertUsersNotBlocked(
  fromUserId,
  toUserId
);

  const target = await repo.findUserSummary(toUserId);

  if (!target || target.deletedAt) {
    throw new ApiError(
      HTTP_STATUS.NOT_FOUND,
      "User not found"
    );
  }

  const existing = await repo.findByPair(fromUserId, toUserId);

  // Already friends
  if (existing && existing.status === "accepted") {
    throw new ApiError(
      HTTP_STATUS.CONFLICT,
      "You're already friends"
    );
  }

  // A pending request already exists
  if (existing && existing.status === "pending") {

    // Same user already sent the request
    if (existing.requestedById === BigInt(fromUserId)) {
      throw new ApiError(
        HTTP_STATUS.CONFLICT,
        "Request already sent"
      );
    }

    // The other user sent a request first.
    // Automatically accept because both users requested each other.
    const accepted = await repo.acceptRequest(
      existing.publicId,
      fromUserId
    );

    if (!accepted) {
      throw new ApiError(
        HTTP_STATUS.CONFLICT,
        "Unable to accept the friend request"
      );
    }

    // Original requester = toUserId
    // Original receiver/accepter = fromUserId
    await notificationService.deleteFriendRequestNotification(
      toUserId,
      fromUserId
    );

    await notificationService.createNotification(
      fromUserId,
      toUserId,
      NOTIFICATION_TYPES.FRIEND_ACCEPT,
      "Accepted your friend request"
    );

    emitToUser(toUserId, "friend:accepted", {
      requestPublicId: accepted.publicId,
    });

    emitToUser(toUserId, "notification:new", {});

    return {
      matched: true,
      ...(await serializeAcceptedFriendship(accepted, fromUserId)),
    };
  }

  // A rejected, cancelled, or ended friendship can be requested again.
  let created;

  try {
    created = await repo.createRequest(fromUserId, toUserId);
  } catch (error) {
    if (error.code === "P2002") {
      throw new ApiError(
        HTTP_STATUS.CONFLICT,
        "A friend request already exists"
      );
    }

    throw error;
  }

  if (!created) {
    throw new ApiError(
      HTTP_STATUS.CONFLICT,
      "Unable to send friend request. Please try again."
    );
  }

  await notificationService.createNotification(
    fromUserId,
    toUserId,
    NOTIFICATION_TYPES.FRIEND_REQUEST,
    "Sent you a friend request"
  );

  emitToUser(toUserId, "friend:request", {
    requestPublicId: created.publicId,
    fromUserId: String(fromUserId),
  });

  emitToUser(toUserId, "notification:new", {});

  return {
    matched: false,
    requestPublicId: created.publicId,
    status: created.status,
  };
}

// --------------------------------------------------
// ACCEPT FRIEND REQUEST
// --------------------------------------------------


async function acceptRequest(requestPublicId, accepterUserId) {
  const pending = await repo.findPendingByPublicId(requestPublicId);

  if (!pending || pending.status !== "pending") {
    throw new ApiError(
      HTTP_STATUS.NOT_FOUND,
      "Request not found"
    );
  }

  const requesterId = pending.requestedById.toString();

  // Check blocking BEFORE accepting the friendship.
  await blockService.assertUsersNotBlocked(
    accepterUserId,
    requesterId
  );

  const accepted = await repo.acceptRequest(
    requestPublicId,
    accepterUserId
  );

  if (!accepted) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      "No pending request to accept"
    );
  }

  await notificationService.deleteFriendRequestNotification(
    requesterId,
    accepterUserId
  );

  await notificationService.createNotification(
    accepterUserId,
    requesterId,
    NOTIFICATION_TYPES.FRIEND_ACCEPT,
    "Accepted your friend request"
  );

  emitToUser(requesterId, "friend:accepted", {
    requestPublicId: accepted.publicId,
  });

  emitToUser(requesterId, "notification:new", {});

  return serializeAcceptedFriendship(accepted, accepterUserId);
}


// --------------------------------------------------
// REJECT FRIEND REQUEST
// --------------------------------------------------

async function rejectRequest(requestPublicId, rejecterUserId) {
  const pending = await repo.findPendingByPublicId(requestPublicId);

  if (!pending || pending.status !== "pending") {
    throw new ApiError(
      HTTP_STATUS.NOT_FOUND,
      "Request not found"
    );
  }

  const rejected = await repo.rejectRequest(
    requestPublicId,
    rejecterUserId
  );

  if (!rejected) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      "No pending request to reject"
    );
  }

  const requesterId = pending.requestedById.toString();

  await notificationService.deleteFriendRequestNotification(
    requesterId,
    rejecterUserId
  );

  emitToUser(requesterId, "friend:rejected", {
    requestPublicId,
  });

  return {
    success: true,
  };
}

// --------------------------------------------------
// CANCEL FRIEND REQUEST
// --------------------------------------------------

async function cancelRequest(requestPublicId, senderUserId) {
  const pending = await repo.findPendingByPublicId(requestPublicId);

  if (!pending || pending.status !== "pending") {
    throw new ApiError(
      HTTP_STATUS.NOT_FOUND,
      "Request not found"
    );
  }

  const cancelled = await repo.cancelRequest(
    requestPublicId,
    senderUserId
  );

  if (!cancelled) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      "No pending request to cancel"
    );
  }

  const receiverId =
    cancelled.userId1 === BigInt(senderUserId)
      ? cancelled.userId2.toString()
      : cancelled.userId1.toString();

  await notificationService.deleteFriendRequestNotification(
    senderUserId,
    receiverId
  );

  emitToUser(receiverId, "friend:request_cancelled", {
    requestPublicId,
  });

  return {
    success: true,
  };
}

// --------------------------------------------------
// LIST FRIENDS
// --------------------------------------------------

async function listFriends(userId) {
  const friendships = await repo.listAccepted(userId);

  return friendships.map((friendship) =>
    serializeFriendship(friendship, userId)
  );
}

// --------------------------------------------------
// LIST RECEIVED REQUESTS
// --------------------------------------------------

async function listPendingReceived(userId) {
  const friendships = await repo.listPendingReceived(userId);

  return friendships.map((friendship) => ({
    requestPublicId: friendship.publicId,
    from: serializeUserSummary(friendship.requestedBy),
    createdAt: friendship.requestedAt || friendship.createdAt,
  }));
}

// --------------------------------------------------
// LIST SENT REQUESTS
// --------------------------------------------------

async function listPendingSent(userId) {
  const friendships = await repo.listPendingSent(userId);

  return friendships.map((friendship) =>
    serializeFriendship(friendship, userId)
  );
}

// --------------------------------------------------
// GET FRIENDSHIP STATUS
// --------------------------------------------------

async function getStatus(meId, otherId) {
  if (String(meId) === String(otherId)) {
    return {
      state: "SELF",
    };
  }

  await blockService.assertUsersNotBlocked(
  meId,
  otherId
);

  const friendship = await repo.findByPair(meId, otherId);

  if (!friendship) {
    return {
      state: "NONE",
    };
  }

  if (friendship.status === "accepted") {
    return {
      state: "FRIEND",
      requestPublicId: friendship.publicId,
    };
  }

  if (friendship.status === "pending") {
    return {
      state:
        friendship.requestedById === BigInt(meId)
          ? "PENDING_SENT"
          : "PENDING_RECEIVED",
      requestPublicId: friendship.publicId,
    };
  }

  // Keep the existing frontend-compatible state as NONE,
  // while exposing the previous lifecycle status.
  return {
    state: "NONE",
    friendshipStatus: friendship.status.toUpperCase(),
    requestPublicId: friendship.publicId,
  };
}

// --------------------------------------------------
// UNFRIEND
// --------------------------------------------------

async function unfriend(meId, otherId) {
  const removed = await repo.removeFriendship(meId, otherId);

  if (!removed) {
    throw new ApiError(
      HTTP_STATUS.NOT_FOUND,
      "You're not friends with this user"
    );
  }

  emitToUser(otherId, "friend:removed", {
    by: String(meId),
  });

  return {
    success: true,
  };
}

// --------------------------------------------------
// EXPORTS
// --------------------------------------------------

module.exports = {
  sendRequest,
  acceptRequest,
  rejectRequest,
  cancelRequest,
  listFriends,
  listPendingReceived,
  listPendingSent,
  getStatus,
  unfriend,
};
