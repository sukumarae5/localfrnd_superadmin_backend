// src/modules/rating/rating.repository.js
const { prisma } = require("../../config/database");

// A call's public id is a UUID; it belongs to EITHER a normal call (random /
// direct / local) or a friend call. Both carry the RJ's user id via `rj`.
function findNormalSession(publicId) {
  return prisma.rJCallSession.findUnique({
    where: { publicId },
    select: {
      id: true,
      status: true,
      rjId: true,
      userId: true,
      rj: { select: { userId: true } },
    },
  });
}

function findFriendSession(publicId) {
  return prisma.friendCallSession.findUnique({
    where: { publicId },
    select: {
      id: true,
      status: true,
      rjId: true,
      callerId: true,
      receiverId: true,
      rj: { select: { userId: true } },
    },
  });
}

function findExistingRating({ sessionType, sessionId, raterId }) {
  return prisma.callRating.findUnique({
    where: {
      call_rating_once: { sessionType, sessionId, raterId },
    },
  });
}

/**
 * Store the rating and, when the person being rated is the RJ, mirror it into
 * RJReview (what the admin "RJ Reviews" screen and RJ.avgRating read).
 * Returns { rating, createdReview }.
 */
function createRating({
  sessionType,
  sessionId,
  raterId,
  rateeId,
  rating,
  reviewForRJ, // null OR { rjId, reviewText, sentiment }
}) {
  return prisma.$transaction(async (tx) => {
    const created = await tx.callRating.create({
      data: { sessionType, sessionId, raterId, rateeId, rating },
    });

    let createdReview = null;

    if (reviewForRJ) {
      const callSessionId = sessionType === "normal" ? sessionId : null;

      // RJReview.callSessionId is unique: never fail the rating because a
      // review for this call already exists (e.g. created by the old endpoint).
      const alreadyReviewed = callSessionId
        ? await tx.rJReview.findFirst({ where: { callSessionId } })
        : null;

      if (!alreadyReviewed) {
        createdReview = await tx.rJReview.create({
          data: {
            rjId: reviewForRJ.rjId,
            userId: raterId,
            callSessionId,
            rating,
            reviewText: reviewForRJ.reviewText || null,
            sentiment: reviewForRJ.sentiment,
            status: "published",
          },
        });
      }
    }

    return { rating: created, createdReview };
  });
}

module.exports = {
  findNormalSession,
  findFriendSession,
  findExistingRating,
  createRating,
};
