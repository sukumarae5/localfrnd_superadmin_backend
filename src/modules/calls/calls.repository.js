const { prisma } = require("../../config/database");

// ----------------------------------------------------------------------------
// Lookups
// ----------------------------------------------------------------------------

function findAvailableRJ(rjId) {
  return prisma.rJ.findUnique({
    where: { id: BigInt(rjId) },
    select: {
      id: true,
      userId: true,
      status: true,
      deletedAt: true,
      availableCallType: true,
    },
  });
}

async function updateRJCallAvailability(rjId, callType) {
  return prisma.$transaction(async (tx) => {
    const rj = await tx.rJ.findUnique({
      where: { id: BigInt(rjId) },
      select: {
        id: true,
        status: true,
        deletedAt: true,
        availableCallType: true,
      },
    });

    if (!rj || rj.deletedAt) {
      throw new Error("RJ_NOT_FOUND");
    }

    if (rj.status === "offline") {
      throw new Error("RJ_OFFLINE");
    }

    const activeSession = await tx.rJCallSession.findFirst({
      where: {
        rjId: BigInt(rjId),
        status: { in: ["ringing", "ongoing"] },
      },
      select: { id: true },
    });

    if (activeSession) {
      throw new Error("RJ_ALREADY_ON_CALL");
    }

    return tx.rJ.update({
      where: { id: BigInt(rjId) },
      data: {
        status: "online",
        availableCallType: callType,
        lastActiveAt: new Date(),
      },
      select: {
        id: true,
        status: true,
        availableCallType: true,
      },
    });
  });
}

function findUserBasic(userId) {
  return prisma.user.findUnique({
    where: { id: BigInt(userId) },
    select: { id: true, fullName: true, avatarUrl: true, deletedAt: true, status: true },
  });
}

function findUserLocation(userId) {
  return prisma.user.findUnique({
    where: { id: BigInt(userId) },
    select: { city: true, state: true, country: true },
  });
}

function findRJBasic(rjId) {
  return prisma.rJ.findUnique({
    where: { id: BigInt(rjId) },
    select: { id: true, userId: true, status: true, user: { select: { fullName: true, avatarUrl: true } } },
  });
}

// Full location + eligibility snapshot for a single RJ — used by the direct
// and local call paths to validate a specific target before ringing her.
function findRJForCallTarget(rjId) {
  return prisma.rJ.findUnique({
    where: { id: BigInt(rjId) },
    select: {
id: true,
status: true,
availableCallType: true,
deletedAt: true,
      user: { select: { id: true, fullName: true, avatarUrl: true, status: true, city: true, state: true, country: true } },
    },
  });
}

// Bulk location lookup for a batch of RJ ids pulled off the random queue —
// used by Local Call to filter the FIFO queue down to same-location
// candidates without a DB round trip per candidate.
function findRJsLocationByIds(rjIds) {
  return prisma.rJ.findMany({
    where: { id: { in: rjIds.map((id) => BigInt(id)) } },
    select: { id: true, user: { select: { city: true, state: true, country: true } } },
  });
}

// "Available RJs" list for the Direct Call picker. Mirrors the existing
// online-RJ-listing convention (deletedAt: null, status != offline) from
// status.repository.js — 'busy' (searching) still shows up here because a
// search in progress does not block a direct call per the product rule.
function listAvailableRJsForDirect({
  callType,
  city,
  state,
  country,
  page,
  limit,
}) {
  const where = {
    deletedAt: null,
    status: { in: ["online", "busy"] },
    availableCallType: callType,
    user: {
      status: "active",
      deletedAt: null,
    },
    callsAsRj: {
      none: {
        status: { in: ["ringing", "ongoing"] },
      },
    },
  };

  if (city) {
    where.user.city = { equals: city, mode: "insensitive" };
  }

  if (state) {
    where.user.state = { equals: state, mode: "insensitive" };
  }

  if (country) {
    where.user.country = { equals: country, mode: "insensitive" };
  }

  const skip = (page - 1) * limit;

  return prisma.$transaction([
    prisma.rJ.findMany({
      where,
      skip,
      take: limit,
      orderBy: { lastActiveAt: "desc" },
      select: {
        id: true,
        status: true,
        availableCallType: true,
        avgRating: true,
        user: {
          select: {
            fullName: true,
            avatarUrl: true,
            city: true,
            state: true,
            country: true,
          },
        },
      },
    }),
    prisma.rJ.count({ where }),
  ]);
}


function findActiveSessionForUser(userId) {
  return prisma.rJCallSession.findFirst({ where: { userId: BigInt(userId), status: "ongoing" } });
}

function findActiveSessionForRJ(rjId) {
  return prisma.rJCallSession.findFirst({ where: { rjId: BigInt(rjId), status: "ongoing" } });
}

// "Active OR pending" — used for idempotency checks and for guarding a
// second direct call from landing on someone already mid-ring/mid-call.
function findActiveOrRingingSessionForUser(userId) {
  return prisma.rJCallSession.findFirst({
    where: { userId: BigInt(userId), status: { in: ["ringing", "ongoing"] } },
    orderBy: { startedAt: "desc" },
  });
}

function findActiveOrRingingSessionForRJ(rjId) {
  return prisma.rJCallSession.findFirst({
    where: { rjId: BigInt(rjId), status: { in: ["ringing", "ongoing"] } },
    orderBy: { startedAt: "desc" },
  });
}

function findSessionByPublicId(publicId) {
  return prisma.rJCallSession.findUnique({ where: { publicId } });
}

function findSessionById(id) {
  return prisma.rJCallSession.findUnique({ where: { id: BigInt(id) } });
}

// ----------------------------------------------------------------------------
// Admin call history / monitoring
// ----------------------------------------------------------------------------

function buildAdminWhere({ rjId, userId, status, callType, callMode, dateFrom, dateTo }) {
  const where = {};
  if (rjId) where.rjId = BigInt(rjId);
  if (userId) where.userId = BigInt(userId);
  if (status) where.status = status;
  if (callType) where.callType = callType;
  if (callMode) where.callMode = callMode;
  if (dateFrom || dateTo) {
    where.startedAt = {};
    if (dateFrom) where.startedAt.gte = new Date(dateFrom);
    if (dateTo) where.startedAt.lte = new Date(dateTo);
  }
  return where;
}

async function adminListCalls({ page, limit, rjId, userId, status, callType, callMode, dateFrom, dateTo }) {
  const where = buildAdminWhere({ rjId, userId, status, callType, callMode, dateFrom, dateTo });
  const skip = (page - 1) * limit;

  const [calls, total] = await prisma.$transaction([
    prisma.rJCallSession.findMany({
      where, skip, take: limit, orderBy: { startedAt: "desc" },
      include: {
        rj: { select: { displayCode: true, user: { select: { fullName: true } } } },
        user: { select: { displayCode: true, fullName: true } },
      },
    }),
    prisma.rJCallSession.count({ where }),
  ]);

  return { calls, total };
}

function adminGetCallDetail(publicId) {
  return prisma.rJCallSession.findUnique({
    where: { publicId },
    include: {
      rj: { select: { displayCode: true, user: { select: { fullName: true, avatarUrl: true } } } },
      user: { select: { displayCode: true, fullName: true, avatarUrl: true } },
      review: true,
    },
  });
}

async function adminForceEndSession({ sessionId, rjId, durationSecs }) {
  return endSession({ sessionId, rjId, durationSecs, endReason: "admin_force_end" });
}

// ----------------------------------------------------------------------------
// Session lifecycle
// ----------------------------------------------------------------------------

async function createSession({ rjId, userId, callType, callMode, coinRatePerMinute, rjEarnRatePerMinute }) {
  return prisma.$transaction(async (tx) => {
    const session = await tx.rJCallSession.create({
      data: { rjId: BigInt(rjId), userId: BigInt(userId), status: "ongoing", callType, callMode, coinRatePerMinute, rjEarnRatePerMinute },
    });
    await tx.rJ.update({ where: { id: BigInt(rjId) }, data: { status: "on_call", lastActiveAt: new Date() } });
    return session;
  });
}

// Direct/local calls create the row immediately in `ringing` — before
// anyone has accepted — so a rejected/missed/cancelled direct call still
// shows up in admin history (unlike random matching, which never creates a
// row until both sides are actually connected).
async function createRingingSession({
  rjId,
  userId,
  callType,
  callMode,
  coinRatePerMinute,
  rjEarnRatePerMinute,
}) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.rJCallSession.findFirst({
      where: {
        rjId: BigInt(rjId),
        status: { in: ["ringing", "ongoing"] },
      },
      select: { id: true },
    });

    if (existing) {
      throw new Error("RJ_ALREADY_ON_CALL");
    }

    const rj = await tx.rJ.findUnique({
      where: { id: BigInt(rjId) },
      select: {
        id: true,
        status: true,
        availableCallType: true,
        deletedAt: true,
      },
    });

    if (
      !rj ||
      rj.deletedAt ||
      !["online", "busy"].includes(rj.status) ||
      rj.availableCallType !== callType
    ) {
      throw new Error("RJ_NOT_AVAILABLE");
    }

    const session = await tx.rJCallSession.create({
      data: {
        rjId: BigInt(rjId),
        userId: BigInt(userId),
        status: "ringing",
        callType,
        callMode,
        coinRatePerMinute,
        rjEarnRatePerMinute,
      },
    });

    await tx.rJ.update({
      where: { id: BigInt(rjId) },
      data: {
        status: "busy",
        lastActiveAt: new Date(),
      },
    });

    return session;
  });
}

// Ringing -> ongoing (RJ accepted). Guarded by a conditional update (only
// transitions rows still in 'ringing') so two near-simultaneous accept taps
// can't both succeed — the second gets affected=0 and the service treats
// that as "already handled" rather than double-billing/double-notifying.
async function acceptRingingSession(sessionId, rjId) {
  return prisma.$transaction(async (tx) => {
    const affected = await tx.$executeRaw`
      UPDATE rj_call_sessions
      SET status = 'ongoing', started_at = NOW()
      WHERE id = ${BigInt(sessionId)} AND status = 'ringing'
    `;
    if (affected === 0) throw new Error("SESSION_NOT_RINGING");

    const session = await tx.rJCallSession.findUnique({ where: { id: BigInt(sessionId) } });
    await tx.rJ.update({ where: { id: BigInt(rjId) }, data: { status: "on_call", lastActiveAt: new Date() } });
    return session;
  });
}

// Ringing -> rejected/cancelled/missed. Also guarded — only transitions rows
// still in 'ringing', so this can't stomp on a call that got accepted a
// moment earlier.
async function endRingingSession(sessionId, status, endReason) {
  return prisma.$transaction(async (tx) => {
    const session = await tx.rJCallSession.findUnique({
      where: { id: BigInt(sessionId) },
      select: {
        id: true,
        rjId: true,
        status: true,
      },
    });

    if (!session || session.status !== "ringing") {
      return null;
    }

    const affected = await tx.$executeRaw`
      UPDATE rj_call_sessions
      SET
        status = ${status}::"call_status",
        ended_at = NOW(),
        duration_secs = 0,
        end_reason = ${endReason}
      WHERE id = ${BigInt(sessionId)}
        AND status = 'ringing'
    `;

    if (affected === 0) {
      return null;
    }

    await tx.rJ.updateMany({
      where: {
        id: session.rjId,
        status: "busy",
      },
      data: {
        status: "online",
        lastActiveAt: new Date(),
      },
    });

    return tx.rJCallSession.findUnique({
      where: { id: BigInt(sessionId) },
    });
  });
}

// Ongoing -> completed. Conditional on the row still being 'ongoing', so two
// simultaneous end requests can't both finish (and re-finish) the same call.
// Returns null when the call was already over.
async function endSession({ sessionId, rjId, durationSecs, endReason, quality }) {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.rJCallSession.updateMany({
      where: { id: BigInt(sessionId), status: "ongoing" },
      data: { status: "completed", endedAt: new Date(), durationSecs, endReason, ...(quality ? { quality } : {}) },
    });
    if (count === 0) return null;

    await tx.rJ.update({ where: { id: BigInt(rjId) }, data: { status: "online", lastActiveAt: new Date() } });
    return tx.rJCallSession.findUnique({ where: { id: BigInt(sessionId) } });
  });
}

function markMissed(sessionId, endReason) {
  return prisma.rJCallSession.update({ where: { id: BigInt(sessionId) }, data: { status: "missed", endedAt: new Date(), endReason } });
}

// Calls still open in the database. Used once at server start, when no timer
// in memory can belong to any of them.
function listOpenSessions() {
  return prisma.rJCallSession.findMany({ where: { status: { in: ["ringing", "ongoing"] } } });
}

// ----------------------------------------------------------------------------
// Billing — one minute of a call, all or nothing
// ----------------------------------------------------------------------------

// Debits the caller, credits the RJ's RINGS and updates the session totals in
// ONE transaction. Rupees only enter RJWallet.balance when the RJ manually
// converts rings (see rj/rings module).
// Returns null (and charges nothing) if the call is no longer ongoing.
async function chargeCallMinute(sessionId) {
  return prisma.$transaction(async (tx) => {
    // Row lock: an end request waits for this charge to finish, and a charge
    // that starts after the call has ended matches no row.
    const locked = await tx.$queryRaw`
      SELECT id FROM rj_call_sessions
      WHERE id = ${BigInt(sessionId)} AND status = 'ongoing'
      FOR UPDATE
    `;
    if (locked.length === 0) return null;

    const session = await tx.rJCallSession.findUnique({ where: { id: BigInt(sessionId) } });
    const { userId, rjId, publicId } = session;
    const coins = session.coinRatePerMinute;
    const rings = session.rjEarnRatePerMinute;

    const wallet = await tx.userWallet.findUnique({ where: { userId } });
    if (!wallet) throw new Error("WALLET_NOT_FOUND");
    if (wallet.isFrozen) throw new Error("WALLET_FROZEN");

    const affected = await tx.$executeRaw`
      UPDATE user_wallets SET coins = coins - ${coins} WHERE user_id = ${userId} AND coins >= ${coins}
    `;
    if (affected === 0) throw new Error("INSUFFICIENT_COINS");

    const userWallet = await tx.userWallet.findUnique({ where: { userId } });
    await tx.walletTransaction.create({
      data: { userId, type: "debit", status: "completed", amount: 0, coins, balanceAfter: userWallet.balance, description: "Call charge", referenceId: publicId },
    });

    const rjWallet = await tx.rJWallet.upsert({
      where: { rjId },
      create: { rjId, ringsBalance: BigInt(rings) },
      update: { ringsBalance: { increment: BigInt(rings) } },
    });
    await tx.rJRingTransaction.create({
      data: { rjId, type: "call_earning", rings: BigInt(rings), ringsBalanceAfter: rjWallet.ringsBalance, callSessionId: session.id, description: "Call earning" },
    });

    await tx.rJCallSession.update({
      where: { id: session.id },
      data: { coinsSpent: { increment: coins }, earningsAmount: { increment: rings } },
    });

    return { coins, rings, userWallet, rjWallet };
  });
}

// ----------------------------------------------------------------------------
// Call history (for the User/RJ apps, not the admin dashboard's adminListCalls
// above) — "after a call connects, both sides can see it in their history."
// ----------------------------------------------------------------------------

const HISTORY_LIST_SELECT = {
  id: true,
  publicId: true,
  rjId: true, // IMPORTANT: required by user call-history serializer
  status: true,
  callType: true,
  callMode: true,
  startedAt: true,
  endedAt: true,
  durationSecs: true,
  coinsSpent: true,
  endReason: true,
};

function listUserCallHistory(userId, { page, limit }) {
  const where = { userId: BigInt(userId) };
  const skip = (page - 1) * limit;
  return prisma.$transaction([
    prisma.rJCallSession.findMany({
      where, skip, take: limit, orderBy: { startedAt: "desc" },
      // rj.user.id (not just rj.id) is required here — the friends/chat
      // layer only knows the RJ's underlying User.id (see social.prisma),
      // so a "send friend request from call history" action needs it.
      select: { ...HISTORY_LIST_SELECT, rj: { select: { id: true, user: { select: { id: true, fullName: true, avatarUrl: true } } } } },
    }),
    prisma.rJCallSession.count({ where }),
  ]);
}

function listRJCallHistory(rjId, { page, limit }) {
  const where = { rjId: BigInt(rjId) };
  const skip = (page - 1) * limit;
  return prisma.$transaction([
    prisma.rJCallSession.findMany({
      where, skip, take: limit, orderBy: { startedAt: "desc" },
      select: { ...HISTORY_LIST_SELECT, user: { select: { id: true, fullName: true, avatarUrl: true } } },
    }),
    prisma.rJCallSession.count({ where }),
  ]);
}

// Most recent call session per counterpart — `distinct` combined with
// `orderBy` gives Postgres DISTINCT ON semantics via Prisma (one row per
// distinct rjId/userId, keeping the first row of each group by startedAt
// desc), so this needs no raw SQL / window function.
function listUserRecentContacts(userId) {
  return prisma.rJCallSession.findMany({
    where: { userId: BigInt(userId) },
    orderBy: { startedAt: "desc" },
    distinct: ["rjId"],
    // Same reasoning as listUserCallHistory above: rj.user.id is what the
    // friends/chat layer actually needs, not just her rj.id.
    select: { ...HISTORY_LIST_SELECT, rj: { select: { id: true, user: { select: { id: true, fullName: true, avatarUrl: true } } } } },
  });
}

function listRJRecentContacts(rjId) {
  return prisma.rJCallSession.findMany({
    where: { rjId: BigInt(rjId) },
    orderBy: { startedAt: "desc" },
    distinct: ["userId"],
    select: { ...HISTORY_LIST_SELECT, user: { select: { id: true, fullName: true, avatarUrl: true } } },
  });
}

// Takes the counterpart's User.id (not her RJ.id) — deliberately, so a
// client can reuse the exact same id it already has from the friends/chat
// list (both keyed on User.id, see social.prisma) to pull up call history
// with that same person, instead of needing to separately track her rjId.
function listUserHistoryWithRJ(userId, counterpartUserId, { page, limit }) {
  const where = { userId: BigInt(userId), rj: { userId: BigInt(counterpartUserId) } };
  const skip = (page - 1) * limit;
  return prisma.$transaction([
    prisma.rJCallSession.findMany({ where, skip, take: limit, orderBy: { startedAt: "desc" }, select: HISTORY_LIST_SELECT }),
    prisma.rJCallSession.count({ where }),
  ]);
}

function listRJHistoryWithUser(rjId, userId, { page, limit }) {
  const where = { rjId: BigInt(rjId), userId: BigInt(userId) };
  const skip = (page - 1) * limit;
  return prisma.$transaction([
    prisma.rJCallSession.findMany({ where, skip, take: limit, orderBy: { startedAt: "desc" }, select: HISTORY_LIST_SELECT }),
    prisma.rJCallSession.count({ where }),
  ]);
}

module.exports = {
  findAvailableRJ, updateRJCallAvailability, findUserBasic, findUserLocation, findRJBasic, findRJForCallTarget, findRJsLocationByIds,
  listAvailableRJsForDirect, findActiveSessionForUser, findActiveSessionForRJ,
  findActiveOrRingingSessionForUser, findActiveOrRingingSessionForRJ,
  findSessionByPublicId, findSessionById, createSession, createRingingSession,
  acceptRingingSession, endRingingSession, endSession, markMissed, listOpenSessions,
  chargeCallMinute, adminListCalls, adminGetCallDetail, adminForceEndSession,
  listUserCallHistory, listRJCallHistory, listUserRecentContacts, listRJRecentContacts,
  listUserHistoryWithRJ, listRJHistoryWithUser,
};