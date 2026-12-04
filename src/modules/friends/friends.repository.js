
// src/modules/friends/friends.repository.js

const { randomUUID } = require("crypto");
const { prisma } = require("../../config/database");

// --------------------------------------------------
// NORMALIZE USER PAIR
// --------------------------------------------------

function normalizePair(a, b) {
  const x = BigInt(a);
  const y = BigInt(b);

  return x < y
    ? { userId1: x, userId2: y }
    : { userId1: y, userId2: x };
}

const USER_SUMMARY_SELECT = {
  id: true,
  publicId: true,
  fullName: true,
  avatarUrl: true,
  gender: true,
  deletedAt: true,
};

// --------------------------------------------------
// HISTORY HELPER
// --------------------------------------------------

async function createHistory(tx, friendship, action, actorId) {
  return tx.friendshipHistory.create({
    data: {
      friendshipId: friendship.id,
      requestPublicId: friendship.publicId,
      action,
      actorId: actorId ? BigInt(actorId) : null,
    },
  });
}

// --------------------------------------------------
// FIND FRIENDSHIP
// --------------------------------------------------

function findByPair(a, b) {
  const { userId1, userId2 } = normalizePair(a, b);

  return prisma.friendship.findUnique({
    where: {
      uq_friendship_pair: { userId1, userId2 },
    },
  });
}

function findPendingByPublicId(publicId) {
  return prisma.friendship.findUnique({
    where: { publicId },
  });
}

// --------------------------------------------------
// CREATE OR RESEND FRIEND REQUEST
// --------------------------------------------------

async function createRequest(fromUserId, toUserId) {
  const { userId1, userId2 } = normalizePair(fromUserId, toUserId);

  const senderId = BigInt(fromUserId);

  return prisma.$transaction(async (tx) => {
    const existing = await tx.friendship.findUnique({
      where: {
        uq_friendship_pair: { userId1, userId2 },
      },
    });

    // First request between these users.
    if (!existing) {
      const friendship = await tx.friendship.create({
        data: {
          publicId: randomUUID(),
          userId1,
          userId2,
          requestedById: senderId,
          status: "pending",
          requestedAt: new Date(),
          respondedAt: null,
        },
      });

      await createHistory(
        tx,
        friendship,
        "request_sent",
        senderId
      );

      return friendship;
    }

    // Do not create another request while already pending or accepted.
    if (
      existing.status === "pending" ||
      existing.status === "accepted"
    ) {
      return null;
    }

    // A new request cycle is allowed after rejection, cancellation,
    // or ending the previous friendship.
    const newPublicId = randomUUID();

    const result = await tx.friendship.updateMany({
      where: {
        id: existing.id,
        status: existing.status,
      },
      data: {
        publicId: newPublicId,
        requestedById: senderId,
        status: "pending",
        requestedAt: new Date(),
        respondedAt: null,
      },
    });

    if (result.count !== 1) {
      return null;
    }

    const friendship = await tx.friendship.findUnique({
      where: { id: existing.id },
    });

    await createHistory(
      tx,
      friendship,
      "request_resent",
      senderId
    );

    return friendship;
  });
}

// --------------------------------------------------
// ACCEPT FRIEND REQUEST
// --------------------------------------------------

async function acceptRequest(requestPublicId, accepterUserId) {
  const accepterId = BigInt(accepterUserId);

  return prisma.$transaction(async (tx) => {
    const friendship = await tx.friendship.findUnique({
      where: { publicId: requestPublicId },
    });

    if (!friendship || friendship.status !== "pending") {
      return null;
    }

    // Cannot accept your own request.
    if (friendship.requestedById === accepterId) {
      return null;
    }

    // Only a member of this friendship can accept.
    if (
      friendship.userId1 !== accepterId &&
      friendship.userId2 !== accepterId
    ) {
      return null;
    }

    const result = await tx.friendship.updateMany({
      where: {
        id: friendship.id,
        publicId: requestPublicId,
        status: "pending",
      },
      data: {
        status: "accepted",
        respondedAt: new Date(),
      },
    });

    if (result.count !== 1) {
      return null;
    }

    const updated = await tx.friendship.findUnique({
      where: { id: friendship.id },
    });

    await createHistory(
      tx,
      updated,
      "request_accepted",
      accepterId
    );

    // Preserve existing chat behavior.
    await tx.conversation.upsert({
      where: {
        uq_conversation_pair: {
          userId1: friendship.userId1,
          userId2: friendship.userId2,
        },
      },
      create: {
        userId1: friendship.userId1,
        userId2: friendship.userId2,
      },
      update: {},
    });

    // Return user relations because the service needs the friend details.
    return tx.friendship.findUnique({
      where: { id: friendship.id },
      include: {
        user1: { select: USER_SUMMARY_SELECT },
        user2: { select: USER_SUMMARY_SELECT },
      },
    });
  });
}

// --------------------------------------------------
// REJECT FRIEND REQUEST
// --------------------------------------------------

async function rejectRequest(requestPublicId, rejecterUserId) {
  const rejecterId = BigInt(rejecterUserId);

  return prisma.$transaction(async (tx) => {
    const friendship = await tx.friendship.findUnique({
      where: { publicId: requestPublicId },
    });

    if (!friendship || friendship.status !== "pending") {
      return null;
    }

    // Only the receiver can reject.
    if (friendship.requestedById === rejecterId) {
      return null;
    }

    if (
      friendship.userId1 !== rejecterId &&
      friendship.userId2 !== rejecterId
    ) {
      return null;
    }

    const result = await tx.friendship.updateMany({
      where: {
        id: friendship.id,
        publicId: requestPublicId,
        status: "pending",
      },
      data: {
        status: "rejected",
        respondedAt: new Date(),
      },
    });

    if (result.count !== 1) {
      return null;
    }

    const updated = await tx.friendship.findUnique({
      where: { id: friendship.id },
    });

    await createHistory(
      tx,
      updated,
      "request_rejected",
      rejecterId
    );

    return updated;
  });
}

// --------------------------------------------------
// CANCEL FRIEND REQUEST
// --------------------------------------------------

async function cancelRequest(requestPublicId, senderUserId) {
  const senderId = BigInt(senderUserId);

  return prisma.$transaction(async (tx) => {
    const friendship = await tx.friendship.findUnique({
      where: { publicId: requestPublicId },
    });

    if (!friendship || friendship.status !== "pending") {
      return null;
    }

    // Only the original sender can cancel.
    if (friendship.requestedById !== senderId) {
      return null;
    }

    const result = await tx.friendship.updateMany({
      where: {
        id: friendship.id,
        publicId: requestPublicId,
        status: "pending",
        requestedById: senderId,
      },
      data: {
        status: "cancelled",
        respondedAt: new Date(),
      },
    });

    if (result.count !== 1) {
      return null;
    }

    const updated = await tx.friendship.findUnique({
      where: { id: friendship.id },
    });

    await createHistory(
      tx,
      updated,
      "request_cancelled",
      senderId
    );

    return updated;
  });
}

// --------------------------------------------------
// LIST ACCEPTED FRIENDS
// --------------------------------------------------

function listAccepted(userId) {
  const id = BigInt(userId);

  return prisma.friendship.findMany({
    where: {
      status: "accepted",
      OR: [
        { userId1: id },
        { userId2: id },
      ],
    },
    include: {
      user1: { select: USER_SUMMARY_SELECT },
      user2: { select: USER_SUMMARY_SELECT },
    },
    orderBy: {
      updatedAt: "desc",
    },
  });
}

// --------------------------------------------------
// LIST RECEIVED PENDING REQUESTS
// --------------------------------------------------

function listPendingReceived(userId) {
  const id = BigInt(userId);

  return prisma.friendship.findMany({
    where: {
      status: "pending",
      OR: [
        { userId1: id },
        { userId2: id },
      ],
      requestedById: {
        not: id,
      },
    },
    include: {
      requestedBy: {
        select: USER_SUMMARY_SELECT,
      },
    },
    orderBy: {
      requestedAt: "desc",
    },
  });
}

// --------------------------------------------------
// LIST SENT PENDING REQUESTS
// --------------------------------------------------

function listPendingSent(userId) {
  const id = BigInt(userId);

  return prisma.friendship.findMany({
    where: {
      status: "pending",
      requestedById: id,
    },
    include: {
      user1: { select: USER_SUMMARY_SELECT },
      user2: { select: USER_SUMMARY_SELECT },
    },
    orderBy: {
      requestedAt: "desc",
    },
  });
}

// --------------------------------------------------
// UNFRIEND
// --------------------------------------------------

async function removeFriendship(meId, otherId) {
  const { userId1, userId2 } = normalizePair(meId, otherId);

  const actorId = BigInt(meId);

  return prisma.$transaction(async (tx) => {
    const friendship = await tx.friendship.findUnique({
      where: {
        uq_friendship_pair: { userId1, userId2 },
      },
    });

    if (!friendship || friendship.status !== "accepted") {
      return null;
    }

    const result = await tx.friendship.updateMany({
      where: {
        id: friendship.id,
        status: "accepted",
      },
      data: {
        status: "ended",
        respondedAt: new Date(),
      },
    });

    if (result.count !== 1) {
      return null;
    }

    const updated = await tx.friendship.findUnique({
      where: { id: friendship.id },
    });

    await createHistory(
      tx,
      updated,
      "friendship_ended",
      actorId
    );

    // Do not delete Conversation or Message records.
    return updated;
  });
}

// --------------------------------------------------
// FIND USER SUMMARY
// --------------------------------------------------

function findUserSummary(userId) {
  return prisma.user.findUnique({
    where: {
      id: BigInt(userId),
    },
    select: USER_SUMMARY_SELECT,
  });
}

// --------------------------------------------------
// EXPORTS
// --------------------------------------------------

module.exports = {
  normalizePair,
  findByPair,
  findPendingByPublicId,
  createRequest,
  acceptRequest,
  rejectRequest,
  cancelRequest,
  listAccepted,
  listPendingReceived,
  listPendingSent,
  removeFriendship,
  findUserSummary,
};
