
const { prisma } = require("../../../config/database");

const ACTIVE_FRIEND_STATUSES = ["ringing", "accepted"];
const ACTIVE_NORMAL_CALL_STATUSES = ["ringing", "ongoing"];

// A normal (random/direct) call row whose timers were lost (server restart,
// crashed app) stays "ringing"/"ongoing" forever. For the "is this person busy?"
// check only, ignore rows that cannot be a real live call any more: ringing
// lasts 30s (DIRECT_CALL_RING_TIMEOUT_MS), and nobody is on a call for hours.
const NORMAL_RINGING_MAX_MS = 2 * 60 * 1000;
const NORMAL_ONGOING_MAX_MS = 3 * 60 * 60 * 1000;

function liveNormalCallWhere(now = Date.now()) {
  return {
    OR: [
      { status: "ringing", startedAt: { gte: new Date(now - NORMAL_RINGING_MAX_MS) } },
      { status: "ongoing", startedAt: { gte: new Date(now - NORMAL_ONGOING_MAX_MS) } },
    ],
  };
}

const toBigInt = (value) => BigInt(value);

function isDuplicateBillingError(error) {
  if (error?.code !== "P2002") {
    return false;
  }

  const target = error.meta?.target;

  const targetText = Array.isArray(target)
    ? target.join("_")
    : String(target || "");

  return (
    /friend.?call.?session.?id/i.test(targetText) &&
    /billing.?tick/i.test(targetText)
  );
}

/**
 * Find a user wallet and check whether the wallet can be used.
 */
async function findUserWallet(userId, tx = prisma) {
  return tx.userWallet.findUnique({
    where: { userId: toBigInt(userId) },
  });
}

/**
 * Check whether the male user already has an active friend call
 * or a normal RJ call.
 */
async function findActiveFriendCallForUser(userId, tx = prisma) {
  return tx.friendCallSession.findFirst({
    where: {
      OR: [
        { callerId: toBigInt(userId) },
        { receiverId: toBigInt(userId) },
      ],
      status: { in: ACTIVE_FRIEND_STATUSES },
    },
    orderBy: { createdAt: "desc" },
  });
}

async function findActiveNormalCallForUser(userId, tx = prisma) {
  return tx.rJCallSession.findFirst({
    where: {
      userId: toBigInt(userId),
      ...liveNormalCallWhere(),
    },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Check whether the RJ is already in a friend call or normal RJ call.
 *
 * receiverId is the RJ's User.id.
 * rjId is the RJ profile ID.
 */
async function findActiveFriendCallForRJ(rjId, tx = prisma) {
  return tx.friendCallSession.findFirst({
    where: {
      rjId: toBigInt(rjId),
      status: { in: ACTIVE_FRIEND_STATUSES },
    },
    orderBy: { createdAt: "desc" },
  });
}

async function findActiveNormalCallForRJ(rjId, tx = prisma) {
  return tx.rJCallSession.findFirst({
    where: {
      rjId: toBigInt(rjId),
      ...liveNormalCallWhere(),
    },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Find an RJ profile using the underlying User ID.
 */

async function findRJByUserId(userId, tx = prisma) {
  return tx.rJ.findFirst({
    where: {
      userId: toBigInt(userId),
    },
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          avatar: true,
          gender: true,
          status: true,
          deletedAt: true,
        },
      },
      wallet: true,
    },
  });
}


/**
 * Create a friend-call session.
 *
 * The service should validate friendship and blocking before calling this.
 */

async function createFriendCallSession({
  callerId,
  receiverId,
  rjId,
  callType,
  coinRatePerMinute,
  rjEarnRatePerMinute,
}) {
  return prisma.$transaction(async (tx) => {
    const callerUserId = toBigInt(callerId);
    const receiverUserId = toBigInt(receiverId);
    const rjProfileId = toBigInt(rjId);

    const [caller, receiver] = await Promise.all([
      tx.user.findUnique({
        where: { id: callerUserId },
        select: {
          id: true,
          gender: true,
          status: true,
          deletedAt: true,
        },
      }),
      tx.user.findUnique({
        where: { id: receiverUserId },
        select: {
          id: true,
          gender: true,
          status: true,
          deletedAt: true,
        },
      }),
    ]);

    if (!caller || !receiver || caller.deletedAt || receiver.deletedAt) {
      throw new Error("CALL_PARTICIPANT_NOT_FOUND");
    }

    const male = [caller, receiver].find(
      (user) => String(user.gender).toLowerCase() === "male"
    );

    const female = [caller, receiver].find(
      (user) => String(user.gender).toLowerCase() === "female"
    );

    if (!male || !female) {
      throw new Error("FRIEND_CALL_REQUIRES_ONE_MALE_AND_ONE_FEMALE");
    }

    if (caller.id.toString() === receiver.id.toString()) {
      throw new Error("CALL_PARTICIPANTS_MUST_BE_DIFFERENT");
    }

    if (caller.status !== "active" || receiver.status !== "active") {
      throw new Error("CALL_PARTICIPANT_INACTIVE");
    }

    // The female participant must own the RJ profile.
    const rj = await tx.rJ.findUnique({
      where: { id: rjProfileId },
      select: {
        id: true,
        userId: true,
        deletedAt: true,
      },
    });

    if (
      !rj ||
      rj.deletedAt ||
      rj.userId.toString() !== female.id.toString()
    ) {
      throw new Error("INVALID_FEMALE_RJ_PROFILE");
    }

    const [
      callerFriendCall,
      callerNormalCall,
      receiverFriendCall,
      receiverNormalCall,
      rjFriendCall,
      rjNormalCall,
      maleWallet,
    ] = await Promise.all([
      findActiveFriendCallForUser(callerUserId, tx),
      findActiveNormalCallForUser(callerUserId, tx),
      findActiveFriendCallForUser(receiverUserId, tx),
      findActiveNormalCallForUser(receiverUserId, tx),
      findActiveFriendCallForRJ(rjProfileId, tx),
      findActiveNormalCallForRJ(rjProfileId, tx),
      findUserWallet(male.id, tx),
    ]);

    if (
      callerFriendCall ||
      callerNormalCall ||
      receiverFriendCall ||
      receiverNormalCall ||
      rjFriendCall ||
      rjNormalCall
    ) {
      // Say WHO is busy and with WHAT, so the app can show a useful message and
      // the server log shows exactly which row is blocking (instead of a bare 500).
      const blockers = [
        ["caller", "friend", callerFriendCall],
        ["caller", "normal", callerNormalCall],
        ["receiver", "friend", receiverFriendCall],
        ["receiver", "normal", receiverNormalCall],
        ["rj", "friend", rjFriendCall],
        ["rj", "normal", rjNormalCall],
      ]
        .filter(([, , row]) => row)
        .map(([who, kind, row]) => ({
          who,
          kind,
          id: String(row.publicId || row.id),
          status: row.status,
          since: (row.acceptedAt || row.startedAt || row.createdAt)?.toISOString?.(),
        }));

      const err = new Error("One of the participants is already in another call.");
      err.code = "FRIEND_CALL_BUSY";
      err.blockers = blockers;
      throw err;
    }

    if (!maleWallet) {
      throw new Error("Male user wallet not found.");
    }

    if (maleWallet.isFrozen) {
      throw new Error("Your wallet is frozen.");
    }

    if (maleWallet.coins < BigInt(coinRatePerMinute)) {
      throw new Error("Insufficient coins to start this call.");
    }

    return tx.friendCallSession.create({
      data: {
        callerId: callerUserId,
        receiverId: receiverUserId,
        rjId: rjProfileId,
        callType,
        status: "ringing",
        coinRatePerMinute,
        rjEarnRatePerMinute,
      },
      include: {
        caller: {
          select: {
            id: true,
            fullName: true,
            avatar: true,
          },
        },
        receiver: {
          select: {
            id: true,
            fullName: true,
            avatar: true,
          },
        },
        rj: true,
      },
    });
  });
}


/**
 * Accept a ringing friend call.
 * Billing must only start after this succeeds.
 */
async function acceptFriendCallSession(sessionPublicId) {
  const now = new Date();

  const result = await prisma.friendCallSession.updateMany({
    where: {
      publicId: sessionPublicId,
      status: "ringing",
    },
    data: {
      status: "accepted",
      acceptedAt: now,
      startedAt: now,
    },
  });

  if (result.count !== 1) {
    return null;
  }

  return prisma.friendCallSession.findUnique({
    where: { publicId: sessionPublicId },
    include: {
      caller: true,
      receiver: true,
      rj: true,
    },
  });
}

/**
 * Find a friend-call session by public ID.
 */
async function findFriendCallByPublicId(sessionPublicId, tx = prisma) {
  return tx.friendCallSession.findUnique({
    where: { publicId: sessionPublicId },
    include: {
      caller: true,
      receiver: true,
      rj: true,
    },
  });
}

/**
 * Process exactly one billing tick.
 *
 * First tick: 3 seconds after acceptance.
 * Later ticks: every 60 seconds.
 *
 * The wallet debit, RJ ring credit, transaction ledgers and session totals
 * are committed together. A duplicate billingTick cannot charge twice.
 */

async function processFriendCallBillingTick({
  sessionPublicId,
  billingTick,
}) {
  const tick = Number(billingTick);

  if (!Number.isInteger(tick) || tick < 1) {
    throw new Error("Invalid friend-call billing tick.");
  }

  try {
    return await prisma.$transaction(
      async (tx) => {
        const session = await tx.friendCallSession.findUnique({
          where: { publicId: sessionPublicId },
        });

        if (!session) {
          throw new Error("Friend-call session not found.");
        }

        if (session.status !== "accepted") {
          return {
            processed: false,
            reason: "CALL_NOT_ACTIVE",
            session,
          };
        }

        // Identify the male and female participants.
        const participants = await tx.user.findMany({
          where: {
            id: {
              in: [session.callerId, session.receiverId],
            },
          },
          select: {
            id: true,
            gender: true,
          },
        });

        const male = participants.find(
          (user) => String(user.gender).toLowerCase() === "male"
        );

        const female = participants.find(
          (user) => String(user.gender).toLowerCase() === "female"
        );

        if (!male || !female) {
          throw new Error("INVALID_FRIEND_CALL_PARTICIPANTS");
        }

        // Confirm the RJ profile belongs to the female participant.
        const rj = await tx.rJ.findUnique({
          where: { id: session.rjId },
          select: {
            id: true,
            userId: true,
          },
        });

        if (!rj || rj.userId.toString() !== female.id.toString()) {
          throw new Error("INVALID_FRIEND_CALL_RJ");
        }

        const coinCharge = BigInt(session.coinRatePerMinute);
const ringCredit = BigInt(session.rjEarnRatePerMinute);

// 100 rings = ₹1.20
// 1 ring = ₹0.012
const earningAmount = new Prisma.Decimal(ringCredit.toString())
  .mul("0.012");

        // Always debit the male participant.
        const debitResult = await tx.userWallet.updateMany({
          where: {
            userId: male.id,
            isFrozen: false,
            coins: { gte: coinCharge },
          },
          data: {
            coins: { decrement: coinCharge },
          },
        });

        if (debitResult.count !== 1) {
          throw new Error("INSUFFICIENT_COINS_OR_WALLET_FROZEN");
        }

        const updatedUserWallet = await tx.userWallet.findUnique({
          where: { userId: male.id },
        });

        // Always credit the female RJ.
        const rjWalletUpdate = await tx.rJWallet.updateMany({
          where: { rjId: session.rjId },
          data: {
            ringsBalance: { increment: ringCredit },
          },
        });

        if (rjWalletUpdate.count !== 1) {
          throw new Error("RJ_WALLET_NOT_FOUND");
        }

        const updatedRJWallet = await tx.rJWallet.findUnique({
          where: { rjId: session.rjId },
        });

        await tx.rJRingTransaction.create({
          data: {
            rjId: session.rjId,
            type: "call_earning",
            rings: ringCredit,
            ringsBalanceAfter: updatedRJWallet.ringsBalance,
            friendCallSessionId: session.id,
            billingTick: tick,
            description: `Friend call earning - ${session.callType} - tick ${tick}`,
          },
        });

        await tx.walletTransaction.create({
  data: {
    userId: male.id,
    type: "debit",
    status: "completed",
    amount: 0,
    coins: coinCharge,
    balanceAfter: updatedUserWallet.balance,
    description: `Friend call usage - ${session.callType} - tick ${tick}`,
    referenceId: session.publicId,
  },
});

       const updatedSession = await tx.friendCallSession.update({
  where: { id: session.id },
  data: {
    coinsSpent: { increment: coinCharge },
    earningsAmount: { increment: earningAmount },
  },
});

        return {
          processed: true,
          billingTick: tick,
          coinsCharged: coinCharge,
          ringsCredited: ringCredit,
          maleUserId: male.id,
          femaleUserId: female.id,
          session: updatedSession,
          userWallet: updatedUserWallet,
          rjWallet: updatedRJWallet,
        };
      },
      {
        maxWait: 10000,
        timeout: 20000,
      }
    );
  } catch (error) {
    if (isDuplicateBillingError(error)) {
      return {
        processed: false,
        reason: "DUPLICATE_BILLING_TICK",
      };
    }

    throw error;
  }
}


/**
 * End a friend call once.
 *
 * The socket/billing service must stop its timer before calling this.
 */
async function endFriendCallSession({
  sessionPublicId,
  endReason,
  maxDurationSecs,
}) {
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const session = await tx.friendCallSession.findUnique({
      where: { publicId: sessionPublicId },
    });

    if (!session) {
      return null;
    }

    if (
      session.status === "ended" ||
      session.status === "rejected" ||
      session.status === "cancelled" ||
      session.status === "missed"
    ) {
      return session;
    }

    let durationSecs =
      session.startedAt && session.status === "accepted"
        ? Math.max(
            0,
            Math.floor(
              (now.getTime() - session.startedAt.getTime()) / 1000
            )
          )
        : 0;

    // Stale-call cleanup passes a cap so a call nobody was in for hours is not
    // recorded as hours long. (Coins are charged by billing ticks, not by this.)
    if (Number.isFinite(maxDurationSecs)) {
      durationSecs = Math.min(durationSecs, Math.max(0, maxDurationSecs));
    }

    const result = await tx.friendCallSession.updateMany({
      where: {
        id: session.id,
        status: { in: ACTIVE_FRIEND_STATUSES },
      },
      data: {
        status: "ended",
        endedAt: now,
        durationSecs,
        endReason: endReason || "ended",
      },
    });

    if (result.count !== 1) {
      return tx.friendCallSession.findUnique({
        where: { id: session.id },
      });
    }

    return tx.friendCallSession.findUnique({
      where: { id: session.id },
      include: {
        caller: true,
        receiver: true,
        rj: true,
      },
    });
  });
}

/**
 * Reject/cancel/miss a call that has not been accepted.
 * This method deliberately does not touch billing.
 */
async function finishRingingFriendCall({
  sessionPublicId,
  status,
  endReason,
}) {
  const allowedStatuses = ["rejected", "cancelled", "missed"];

  if (!allowedStatuses.includes(status)) {
    throw new Error("Invalid ringing-call end status.");
  }

  const now = new Date();

  const result = await prisma.friendCallSession.updateMany({
    where: {
      publicId: sessionPublicId,
      status: "ringing",
    },
    data: {
      status,
      endedAt: now,
      durationSecs: 0,
      endReason: endReason || status,
    },
  });

  if (result.count !== 1) {
    return null;
  }

  return findFriendCallByPublicId(sessionPublicId);
}

/**
 * List active friend calls for a user.
 */
// Active friend calls that involve any of these users or this RJ profile.
async function listActiveFriendCallsForParticipants({ userIds = [], rjId = null }) {
  const ids = userIds.map((id) => toBigInt(id));

  return prisma.friendCallSession.findMany({
    where: {
      status: { in: ACTIVE_FRIEND_STATUSES },
      OR: [
        { callerId: { in: ids } },
        { receiverId: { in: ids } },
        ...(rjId ? [{ rjId: toBigInt(rjId) }] : []),
      ],
    },
    orderBy: { createdAt: "desc" },
  });
}

async function listActiveFriendCallsForUser(userId) {
  return prisma.friendCallSession.findMany({
    where: {
      OR: [
        { callerId: toBigInt(userId) },
        { receiverId: toBigInt(userId) },
      ],
      status: { in: ACTIVE_FRIEND_STATUSES },
    },
    orderBy: { createdAt: "desc" },
  });
}


const listFriendCallHistory = async ({
  userId,
  page = 1,
  limit = 20,
  skip = 0,
  status,
  callType,
}) => {
  const id = BigInt(userId);

  const where = {
    OR: [
      { callerId: id },
      { receiverId: id },
    ],
    ...(status ? { status } : {}),
    ...(callType ? { callType } : {}),
  };

  const [items, total] = await prisma.$transaction([
    prisma.friendCallSession.findMany({
      where,
      orderBy: {
        createdAt: "desc",
      },
      skip,
      take: limit,
    }),
    prisma.friendCallSession.count({ where }),
  ]);

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

module.exports = {
  findUserWallet,
  findActiveFriendCallForUser,
  findActiveNormalCallForUser,
  findActiveFriendCallForRJ,
  findActiveNormalCallForRJ,
  findRJByUserId,
  createFriendCallSession,
  acceptFriendCallSession,
  findFriendCallByPublicId,
  processFriendCallBillingTick,
  endFriendCallSession,
  finishRingingFriendCall,
  listActiveFriendCallsForUser,
  listActiveFriendCallsForParticipants,
    listFriendCallHistory,
};
