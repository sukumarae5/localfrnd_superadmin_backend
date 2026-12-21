// src/modules/rating/rating.service.js
const ApiError = require("../../utils/apiError.util");
const { HTTP_STATUS } = require("../../constants");
const { sentimentFromRating } = require("../rj/reviews/review.constants");
const reviewRepo = require("../rj/reviews/review.repository");
const repo = require("./rating.repository");

// A call can only be rated if it was actually connected.
const RATEABLE = {
  normal: ["ongoing", "completed", "dropped"],
  friend: ["accepted", "ended"],
};

function isUniqueViolation(error) {
  return error?.code === "P2002";
}

/**
 * The authenticated person rates the OTHER person of a finished call.
 * Everything is derived from the call session (never from client-sent ids):
 *   - which two people were on the call
 *   - who gets rated
 *   - whether the rated person is the RJ (then it also becomes an RJReview)
 */
async function submitRating({ raterId, sessionPublicId, rating, reviewText }) {
  const rater = BigInt(raterId);

  const [normal, friend] = await Promise.all([
    repo.findNormalSession(sessionPublicId),
    repo.findFriendSession(sessionPublicId),
  ]);

  const session = normal || friend;

  if (!session) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, "Call not found.");
  }

  const sessionType = normal ? "normal" : "friend";

  const partyA = normal ? normal.userId : friend.callerId;
  const partyB = normal ? normal.rj.userId : friend.receiverId;

  if (rater !== partyA && rater !== partyB) {
    throw new ApiError(
      HTTP_STATUS.FORBIDDEN,
      "You can only rate a call you took part in."
    );
  }

  if (!RATEABLE[sessionType].includes(session.status)) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      "This call was never connected, so it cannot be rated."
    );
  }

  const rateeId = rater === partyA ? partyB : partyA;
  const rjUserId = session.rj.userId;

  const existing = await repo.findExistingRating({
    sessionType,
    sessionId: session.id,
    raterId: rater,
  });

  if (existing) {
    throw new ApiError(
      HTTP_STATUS.CONFLICT,
      "You have already rated this call."
    );
  }

  // Rating the RJ (from either call type) feeds the RJ reviews + avg rating.
  const ratesTheRJ = rateeId === rjUserId;

  let result;

  try {
    result = await repo.createRating({
      sessionType,
      sessionId: session.id,
      raterId: rater,
      rateeId,
      rating,
      reviewForRJ: ratesTheRJ
        ? {
            rjId: session.rjId,
            reviewText,
            sentiment: sentimentFromRating(rating),
          }
        : null,
    });
  } catch (error) {
    // two taps / two requests at once: the unique index decides
    if (isUniqueViolation(error)) {
      throw new ApiError(
        HTTP_STATUS.CONFLICT,
        "You have already rated this call."
      );
    }
    throw error;
  }

  if (result.createdReview) {
    try {
      await reviewRepo.recalculateRJAvgRating(session.rjId);
    } catch (error) {
      // the rating itself is saved; the average will be fixed by the next one
      console.error("[RATING] avg rating recalculation failed:", error.message);
    }
  }

  return {
    id: result.rating.id.toString(),
    session_id: sessionPublicId,
    rating,
    rated_user_id: rateeId.toString(),
  };
}

module.exports = { submitRating };
