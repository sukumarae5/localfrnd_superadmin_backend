
// src/modules/calls/friendCall/friendCall.service.js

const { prisma } = require("../../../config/database");
const repository = require("./friendCall.repository");
const blockService = require("../../blocks/block.service");
const ApiError = require("../../../utils/apiError.util");
const { HTTP_STATUS } = require("../../../constants");

const activeTimers = new Map();

const CALL_RATES = {
  audio: {
    coins: 10,
    rings: 10,
  },
  video: {
    coins: 60,
    rings: 10,
  },
};

function createError(message, statusCode = HTTP_STATUS.BAD_REQUEST) {
  return new ApiError(statusCode, message);
}

function getIO() {
  try {
    return require("../../../socket/io").getIO();
  } catch (error) {
    return null;
  }
}

function emitToUser(userId, event, payload) {
  const io = getIO();

  if (!io || !userId) return;

  io.to(`user:${String(userId)}`).emit(event, payload);
}

function emitCallParticipants(session, event, payload) {
  emitToUser(session.callerId, event, payload);
  emitToUser(session.receiverId, event, payload);
}

function getSessionPayload(session) {
  return {
    sessionId: session.publicId,
    callerId: String(session.callerId),
    receiverId: String(session.receiverId),
    rjId: String(session.rjId),
    callType: session.callType,
    status: session.status,
    coinsSpent: String(session.coinsSpent || 0),
    durationSecs: session.durationSecs || 0,
  };
}

async function assertAcceptedFriendship(userId1, userId2) {
  const friendship = await prisma.friendship.findFirst({
    where: {
      status: "accepted",
      OR: [
        {
          userId1: BigInt(userId1),
          userId2: BigInt(userId2),
        },
        {
          userId1: BigInt(userId2),
          userId2: BigInt(userId1),
        },
      ],
    },
  });

  if (!friendship) {
    throw createError(
      "You can make a friend call only with an accepted friend.",
      HTTP_STATUS.FORBIDDEN
    );
  }

  return friendship;
}

/**
 * Male user initiates a paid friend call to an RJ.
 */
/**
 * Either a male user or a female RJ can initiate a friend call.
 * The male always pays coins; the female RJ always earns rings.
 */
async function initiateFriendCall({ callerId, receiverId, callType }) {
  if (!callerId || !receiverId) {
    throw createError("Caller ID and receiver ID are required.");
  }

  if (String(callerId) === String(receiverId)) {
    throw createError("You cannot call yourself.");
  }

  if (!["audio", "video"].includes(callType)) {
    throw createError("Call type must be audio or video.");
  }

  const [caller, receiver] = await Promise.all([
    prisma.user.findUnique({
      where: { id: BigInt(callerId) },
      select: {
        id: true,
        gender: true,
        status: true,
        deletedAt: true,
        fullName: true,
        avatar: true,
      },
    }),
    prisma.user.findUnique({
      where: { id: BigInt(receiverId) },
      select: {
        id: true,
        gender: true,
        status: true,
        deletedAt: true,
        fullName: true,
        avatar: true,
      },
    }),
  ]);

  if (!caller || caller.deletedAt) {
    throw createError("Caller not found.", HTTP_STATUS.NOT_FOUND);
  }

  if (!receiver || receiver.deletedAt) {
    throw createError("Receiver not found.", HTTP_STATUS.NOT_FOUND);
  }

  if (caller.status !== "active" || receiver.status !== "active") {
    throw createError(
      "Both accounts must be active to make a friend call.",
      HTTP_STATUS.FORBIDDEN
    );
  }

  const male = caller.gender === "male"
    ? caller
    : receiver.gender === "male"
      ? receiver
      : null;

  const female = caller.gender === "female"
    ? caller
    : receiver.gender === "female"
      ? receiver
      : null;

  if (!male || !female) {
    throw createError(
      "Friend calls are allowed only between one male user and one female RJ.",
      HTTP_STATUS.FORBIDDEN
    );
  }

  const rj = await repository.findRJByUserId(female.id);

  if (!rj || !rj.user || rj.user.status !== "active" || rj.user.deletedAt) {
    throw createError(
      "The female participant does not have an active RJ profile.",
      HTTP_STATUS.FORBIDDEN
    );
  }

  await assertAcceptedFriendship(callerId, receiverId);
  await blockService.assertUsersNotBlocked(callerId, receiverId);

  const rates = CALL_RATES[callType];

  const session = await repository.createFriendCallSession({
    callerId,
    receiverId,
    rjId: rj.id,
    callType,
    coinRatePerMinute: rates.coins,
    rjEarnRatePerMinute: rates.rings,
  });

  const payload = getSessionPayload(session);

  emitToUser(receiverId, "friend-call:incoming", {
    ...payload,
    caller: {
      id: String(caller.id),
      fullName: caller.fullName,
      avatar: caller.avatar,
    },
  });

  emitToUser(callerId, "friend-call:ringing", {
    ...payload,
    receiver: {
      id: String(receiver.id),
      fullName: receiver.fullName,
      avatar: receiver.avatar,
    },
  });

  return {
    session,
    message: "Friend call request sent successfully.",
  };
}

/**
 * Only the RJ receiver can accept the incoming call.
 */
async function acceptFriendCall({
  sessionPublicId,
  receiverId,
}) {
  const existing = await repository.findFriendCallByPublicId(
    sessionPublicId
  );

  if (!existing) {
    throw createError("Friend call not found.", HTTP_STATUS.NOT_FOUND);
  }

  if (String(existing.receiverId) !== String(receiverId)) {
    throw createError(
      "You are not authorized to accept this call.",
      HTTP_STATUS.FORBIDDEN
    );
  }

  await blockService.assertUsersNotBlocked(
    existing.callerId,
    existing.receiverId
  );

  const session = await repository.acceptFriendCallSession(
    sessionPublicId
  );

  if (!session) {
    throw createError(
      "This call is no longer available."
    );
  }

  startBilling(session);

  const payload = getSessionPayload(session);

  emitCallParticipants(session, "friend-call:accepted", payload);

  return {
    session,
    message: "Friend call accepted.",
  };
}

/**
 * Start billing 3 seconds after acceptance.
 * Then process one tick every 60 seconds.
 */
function startBilling(session) {
  stopBilling(session.publicId);

  const timerData = {
    timeout: null,
    tick: 0,
    processing: false,
  };

  activeTimers.set(session.publicId, timerData);

  timerData.timeout = setTimeout(async () => {
    await processNextBillingTick(session.publicId);
  }, 3000);
}

function stopBilling(sessionPublicId) {
  const timerData = activeTimers.get(sessionPublicId);

  if (!timerData) return;

  if (timerData.timeout) {
    clearTimeout(timerData.timeout);
  }

  activeTimers.delete(sessionPublicId);
}


async function processNextBillingTick(sessionPublicId) {
  const timerData = activeTimers.get(sessionPublicId);

  if (!timerData || timerData.processing) {
    return;
  }

  timerData.processing = true;

  // Continue billing only after a successful or duplicate tick.
  let shouldContinue = false;

  try {
    const nextTick = timerData.tick + 1;

    const result = await repository.processFriendCallBillingTick({
      sessionPublicId,
      billingTick: nextTick,
    });

    // Call is no longer active. Stop the billing timer.
    if (!result.processed) {
      if (result.reason === "CALL_NOT_ACTIVE") {
        stopBilling(sessionPublicId);
        return;
      }

      // This tick was already processed.
      // Move to the next tick after 60 seconds.
      if (result.reason === "DUPLICATE_BILLING_TICK") {
        timerData.tick = nextTick;
        shouldContinue = true;
        return;
      }

      stopBilling(sessionPublicId);
      return;
    }

    // Billing was successfully processed.
    timerData.tick = nextTick;
    shouldContinue = true;

    const session = result.session;

    if (!session) {
      stopBilling(sessionPublicId);
      shouldContinue = false;
      return;
    }

    // Common billing information for both participants.
    const payload = {
      sessionId: sessionPublicId,
      billingTick: nextTick,
      callType: session.callType,
      coinsCharged: String(result.coinsCharged),
      ringsCredited: String(result.ringsCredited),
      coinsSpent: String(session.coinsSpent),
      earningsAmount: String(session.earningsAmount),
    };

    // Identify the male user and female RJ.
    // The caller and receiver can be either gender.
    // Male user receives coin deduction event.
if (result.maleUserId) {
  emitToUser(
    result.maleUserId,
    "friend-call:billing",
    payload
  );
}

// Female RJ receives ring earning event.
if (result.femaleUserId) {
  emitToUser(
    result.femaleUserId,
    "friend-call:earning",
    payload
  );
}
   

  } catch (error) {
    // Stop the call when the male user has insufficient coins
    // or the wallet is frozen.
    if (
      error.message === "INSUFFICIENT_COINS_OR_WALLET_FROZEN"
    ) {
      await endFriendCall({
        sessionPublicId,
        endReason: "insufficient_coins",
      });

      return;
    }

    console.error(
      "[FRIEND CALL BILLING ERROR]",
      sessionPublicId,
      error
    );

    // Do not continue charging after an unexpected error.
    stopBilling(sessionPublicId);
    return;

  } finally {
    const currentTimer = activeTimers.get(sessionPublicId);

    if (currentTimer) {
      currentTimer.processing = false;

      // Schedule the next billing tick only when appropriate.
      if (shouldContinue) {
        currentTimer.timeout = setTimeout(() => {
          processNextBillingTick(sessionPublicId);
        }, 60000);
      } else {
        stopBilling(sessionPublicId);
      }
    }
  }
}


/**
 * Only the RJ receiver can reject an incoming call.
 */
async function rejectFriendCall({
  sessionPublicId,
  receiverId,
}) {
  const existing = await repository.findFriendCallByPublicId(
    sessionPublicId
  );

  if (!existing) {
    throw createError("Friend call not found.", HTTP_STATUS.NOT_FOUND);
  }

  if (String(existing.receiverId) !== String(receiverId)) {
    throw createError(
      "You are not authorized to reject this call.",
      HTTP_STATUS.FORBIDDEN
    );
  }

  const session = await repository.finishRingingFriendCall({
    sessionPublicId,
    status: "rejected",
    endReason: "rejected",
  });

  if (!session) {
    throw createError("This call is no longer ringing.");
  }

  emitCallParticipants(session, "friend-call:rejected", {
    ...getSessionPayload(session),
    reason: "rejected",
  });

  return {
    session,
    message: "Friend call rejected.",
  };
}

/**
 * Male caller can cancel a ringing call.
 */
async function cancelFriendCall({
  sessionPublicId,
  callerId,
}) {
  const existing = await repository.findFriendCallByPublicId(
    sessionPublicId
  );

  if (!existing) {
    throw createError("Friend call not found.", HTTP_STATUS.NOT_FOUND);
  }

  if (String(existing.callerId) !== String(callerId)) {
    throw createError(
      "You are not authorized to cancel this call.",
      HTTP_STATUS.FORBIDDEN
    );
  }

  const session = await repository.finishRingingFriendCall({
    sessionPublicId,
    status: "cancelled",
    endReason: "caller_cancelled",
  });

  if (!session) {
    throw createError("This call is no longer ringing.");
  }

  emitCallParticipants(session, "friend-call:cancelled", {
    ...getSessionPayload(session),
    reason: "caller_cancelled",
  });

  return {
    session,
    message: "Friend call cancelled.",
  };
}

/**
 * End an accepted friend call.
 */
async function endFriendCall({
  sessionPublicId,
  endReason = "ended",
  actorId,
}) {
  const existing = await repository.findFriendCallByPublicId(
    sessionPublicId
  );

  if (!existing) {
    throw createError("Friend call not found.", HTTP_STATUS.NOT_FOUND);
  }

  if (
    actorId &&
    String(actorId) !== String(existing.callerId) &&
    String(actorId) !== String(existing.receiverId)
  ) {
    throw createError(
      "You are not authorized to end this call.",
      HTTP_STATUS.FORBIDDEN
    );
  }

  if (existing.status === "ringing") {
    stopBilling(sessionPublicId);

    const cancelled = await repository.finishRingingFriendCall({
      sessionPublicId,
      status: "cancelled",
      endReason,
    });

    if (cancelled) {
      emitCallParticipants(cancelled, "friend-call:ended", {
        ...getSessionPayload(cancelled),
        reason: endReason,
      });
    }

    return cancelled;
  }

  stopBilling(sessionPublicId);

  const session = await repository.endFriendCallSession({
    sessionPublicId,
    endReason,
  });

  if (session) {
    emitCallParticipants(session, "friend-call:ended", {
      ...getSessionPayload(session),
      reason: endReason,
    });
  }

  return session;
}

/**
 * Called by the blocking flow.
 * Ends only calls between the two users passed in.
 *
 * Accepted calls are settled through endFriendCall().
 * Ringing calls are cancelled without billing.
 */
async function endActiveCallsBetweenUsers(userA, userB) {
  const calls = await repository.listActiveFriendCallsForUser(userA);

  const matchingCalls = calls.filter((call) => {
    const pair = [
      String(call.callerId),
      String(call.receiverId),
    ];

    return (
      pair.includes(String(userA)) &&
      pair.includes(String(userB))
    );
  });

  const endedCalls = [];

  for (const call of matchingCalls) {
    const ended = await endFriendCall({
      sessionPublicId: call.publicId,
      endReason: "blocked",
    });

    if (ended) {
      endedCalls.push(ended);
    }
  }

  return endedCalls;
}

/**
 * Get friend-call history for the authenticated user or RJ.
 *
 * actorType:
 *   user -> male user
 *   rj   -> female RJ
 */

const getFriendCallHistory = async ({
  actorId,
  actorType,
  page = 1,
  limit = 20,
}) => {
  const skip = (page - 1) * limit;

  const where = {
    OR: [
      { callerId: BigInt(actorId) },
      { receiverId: BigInt(actorId) },
    ],
  };

  if (actorType === "rj") {
    const rj = await prisma.rJ.findUnique({
      where: { userId: BigInt(actorId) },
      select: { id: true },
    });

    if (!rj) {
      throw createError(
        "RJ profile not found.",
        HTTP_STATUS.NOT_FOUND
      );
    }

    // RJ can see only calls associated with their RJ profile.
    where.rjId = rj.id;
  }

  const [sessions, total] = await Promise.all([
    prisma.friendCallSession.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.friendCallSession.count({ where }),
  ]);

  return {
    sessions: sessions.map((session) => ({
      ...session,
      id: session.id.toString(),
      callerId: session.callerId.toString(),
      receiverId: session.receiverId.toString(),
      rjId: session.rjId.toString(),
      coinsSpent: session.coinsSpent.toString(),
      earningsAmount: session.earningsAmount.toString(),
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

/**
 * Get one friend-call session.
 * Users can see their own calls.
 * RJs can see calls belonging to their RJ profile.
 */

const getFriendCallDetails = async ({
  actorId,
  rjId,
  actorType,
  publicId,
}) => {
  const session = await prisma.friendCallSession.findUnique({
    where: { publicId },
  });

  if (!session) {
    throw createError(
      "Friend call session not found.",
      HTTP_STATUS.NOT_FOUND
    );
  }

  const isParticipant =
    String(session.callerId) === String(actorId) ||
    String(session.receiverId) === String(actorId);

  if (!isParticipant) {
    throw createError(
      "You are not allowed to access this call.",
      HTTP_STATUS.FORBIDDEN
    );
  }

  if (actorType === "rj") {
    const isCorrectRJ =
      rjId && String(session.rjId) === String(rjId);

    if (!isCorrectRJ) {
      throw createError(
        "You are not allowed to access this RJ call.",
        HTTP_STATUS.FORBIDDEN
      );
    }
  }

  return {
    ...session,
    id: session.id.toString(),
    callerId: session.callerId.toString(),
    receiverId: session.receiverId.toString(),
    rjId: session.rjId.toString(),
    coinsSpent: session.coinsSpent.toString(),
    earningsAmount: session.earningsAmount.toString(),
  };
};


module.exports = {
  initiateFriendCall,
  acceptFriendCall,
  rejectFriendCall,
  cancelFriendCall,
  endFriendCall,
  endActiveCallsBetweenUsers,

    getFriendCallHistory,
    getFriendCallDetails,
};
