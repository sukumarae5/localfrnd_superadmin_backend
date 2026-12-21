// src/modules/callMonitor/callMonitor.repository.js
//
// READ-ONLY queries for the admin call monitor. Nothing in here writes to the
// database or touches any user/RJ call flow — it only looks at the existing
// RJCallSession (random/direct/local) and FriendCallSession tables.

const { prisma } = require("../../config/database");

// Same staleness guards the friend-call repository uses for "is this call
// really live?": a row whose timers were lost (server restart / crashed app)
// can sit in ringing/ongoing forever, so ignore rows too old to be real.
const RINGING_MAX_MS = 2 * 60 * 1000;
const ONGOING_MAX_MS = 3 * 60 * 60 * 1000;

function liveRegularWhere(now = Date.now()) {
  return {
    OR: [
      { status: "ringing", startedAt: { gte: new Date(now - RINGING_MAX_MS) } },
      { status: "ongoing", startedAt: { gte: new Date(now - ONGOING_MAX_MS) } },
    ],
  };
}

function liveFriendWhere(now = Date.now()) {
  return {
    OR: [
      { status: "ringing", createdAt: { gte: new Date(now - RINGING_MAX_MS) } },
      { status: "accepted", createdAt: { gte: new Date(now - ONGOING_MAX_MS) } },
    ],
  };
}

const userSelect = { id: true, displayCode: true, fullName: true, avatarUrl: true };

function listLiveRegularCalls() {
  return prisma.rJCallSession.findMany({
    where: liveRegularWhere(),
    orderBy: { startedAt: "desc" },
    include: {
      user: { select: userSelect },
      rj: { select: { id: true, displayCode: true, user: { select: userSelect } } },
    },
  });
}

function listLiveFriendCalls() {
  return prisma.friendCallSession.findMany({
    where: liveFriendWhere(),
    orderBy: { createdAt: "desc" },
    include: {
      caller: { select: userSelect },
      receiver: { select: userSelect },
    },
  });
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

// Today's totals (server-local day) for the dashboard cards.
async function todayCounts() {
  const since = startOfToday();
  const regularWhere = { startedAt: { gte: since } };
  const friendWhere = { createdAt: { gte: since } };

  const [
    regularTotal, regularAudio, regularVideo, regularCompleted,
    friendTotal, friendAudio, friendVideo, friendCompleted,
  ] = await prisma.$transaction([
    prisma.rJCallSession.count({ where: regularWhere }),
    prisma.rJCallSession.count({ where: { ...regularWhere, callType: "audio" } }),
    prisma.rJCallSession.count({ where: { ...regularWhere, callType: "video" } }),
    prisma.rJCallSession.count({ where: { ...regularWhere, status: "completed" } }),
    prisma.friendCallSession.count({ where: friendWhere }),
    prisma.friendCallSession.count({ where: { ...friendWhere, callType: "audio" } }),
    prisma.friendCallSession.count({ where: { ...friendWhere, callType: "video" } }),
    prisma.friendCallSession.count({ where: { ...friendWhere, status: "ended", startedAt: { not: null } } }),
  ]);

  return {
    regular: { total: regularTotal, audio: regularAudio, video: regularVideo, completed: regularCompleted },
    friend: { total: friendTotal, audio: friendAudio, video: friendVideo, completed: friendCompleted },
  };
}

// ---- Friend-call history (admin) ------------------------------------------

function buildFriendWhere({ userId, status, callType, dateFrom, dateTo }) {
  const where = {};
  if (userId) {
    where.OR = [{ callerId: BigInt(userId) }, { receiverId: BigInt(userId) }];
  }
  if (status) where.status = status;
  if (callType) where.callType = callType;
  if (dateFrom || dateTo) {
    where.createdAt = {};
    if (dateFrom) where.createdAt.gte = new Date(dateFrom);
    if (dateTo) where.createdAt.lte = new Date(dateTo);
  }
  return where;
}

async function listFriendCalls({ page, limit, userId, status, callType, dateFrom, dateTo }) {
  const where = buildFriendWhere({ userId, status, callType, dateFrom, dateTo });
  const skip = (page - 1) * limit;

  const [calls, total] = await prisma.$transaction([
    prisma.friendCallSession.findMany({
      where, skip, take: limit, orderBy: { createdAt: "desc" },
      include: { caller: { select: userSelect }, receiver: { select: userSelect } },
    }),
    prisma.friendCallSession.count({ where }),
  ]);
  return { calls, total };
}

function findFriendCallDetail(publicId) {
  return prisma.friendCallSession.findUnique({
    where: { publicId },
    include: { caller: { select: userSelect }, receiver: { select: userSelect } },
  });
}

module.exports = {
  listLiveRegularCalls, listLiveFriendCalls, todayCounts,
  listFriendCalls, findFriendCallDetail,
};
