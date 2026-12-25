const ApiError = require("../../utils/apiError.util");
const { HTTP_STATUS } = require("../../constants");
const repo = require("./activity.repository");

function serializeLog(l) {
  return {
    id: l.id.toString(),
    userId: l.userId.toString(),
    user: { fullName: l.user.fullName, displayCode: l.user.displayCode, avatarUrl: l.user.avatarUrl },
    activityType: l.activityType.label,
    activityCode: l.activityType.code,
    deviceInfo: l.deviceInfo,
    ipAddress: l.ipAddress,
    location: l.location,
    riskLevel: l.riskLevel,
    createdAt: l.createdAt,
  };
}

function serializeSession(s) {
  return {
    id: s.id.toString(),
    userId: s.userId.toString(),
    user: { fullName: s.user.fullName, displayCode: s.user.displayCode, avatarUrl: s.user.avatarUrl },
    deviceInfo: s.deviceInfo,
    platform: s.platform,
    os: s.os,
    ipAddress: s.ipAddress,
    location: s.location,
    isActive: s.isActive,
    startedAt: s.startedAt,
    lastSeenAt: s.lastSeenAt,
    endedAt: s.endedAt,
  };
}

async function getStats() {
  return repo.getStats();
}

async function getLiveFeed(limit) {
  const logs = await repo.getLiveFeed(limit);
  return logs.map(serializeLog);
}

async function listLogs(query) {
  const page = Number(query.page) || 1;
  const limit = Math.min(Number(query.limit) || 20, 100);

  const { logs, total } = await repo.listLogs({
    page, limit,
    search: query.search,
    activityTypeCode: query.activityType,
    riskLevel: query.riskLevel,
    dateFrom: query.dateFrom ? new Date(query.dateFrom) : undefined,
    dateTo: query.dateTo ? new Date(query.dateTo) : undefined,
  });

  return { logs: logs.map(serializeLog), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

async function listSessions(query) {
  const page = Number(query.page) || 1;
  const limit = Math.min(Number(query.limit) || 20, 100);

  const { sessions, total } = await repo.listSessions({
    userId: query.userId,
    isActive: query.isActive === undefined ? undefined : query.isActive === "true" || query.isActive === true,
    page, limit,
  });

  return { sessions: sessions.map(serializeSession), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

async function endSession(id) {
  const session = await repo.findSessionById(id);
  if (!session) throw new ApiError(HTTP_STATUS.NOT_FOUND, "Session not found");
  if (!session.isActive) throw new ApiError(HTTP_STATUS.BAD_REQUEST, "Session is already ended");

  const updated = await repo.endSession(id);
  await logActivity({
    userId: updated.userId, code: "session_terminated", label: "Session terminated by admin",
    riskLevel: "medium", metadata: { sessionId: String(id) },
  });
  return { id: updated.id.toString(), isActive: updated.isActive, endedAt: updated.endedAt };
}

async function getTelemetry(userId) {
  const [logs, sessions] = await Promise.all([
    prisma.userActivityLog.findMany({ where: { userId: BigInt(userId) }, include: { activityType: true, user: true }, orderBy: { createdAt: "desc" }, take: 20 }),
    repo.listSessions({ userId, page: 1, limit: 10 }),
  ]);
  return { timeline: logs.map(serializeLog), sessions: sessions.sessions.map(serializeSession) };
}

// Last 7 days (UTC): daily active users, platform share and high-risk events
async function getAnalytics() {
  const since = new Date(Date.now() - 6 * 86400000);
  since.setUTCHours(0, 0, 0, 0);
  const [logs, sessions, alerts] = await Promise.all([
    prisma.userActivityLog.findMany({ where: { createdAt: { gte: since } }, select: { userId: true, createdAt: true } }),
    prisma.userSession.groupBy({ by: ["platform"], where: { startedAt: { gte: since } }, _count: { _all: true } }),
    prisma.userActivityLog.findMany({ where: { riskLevel: "high", createdAt: { gte: since } }, include: { activityType: true, user: true }, orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  const dailyActive = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(since.getTime() + i * 86400000).toISOString().slice(0, 10);
    return { date, v: new Set(logs.filter((l) => l.createdAt.toISOString().startsWith(date)).map((l) => String(l.userId))).size };
  });
  return {
    dailyActive,
    platforms: sessions.map((s) => ({ name: s.platform || "Unknown", count: s._count._all })),
    alerts: alerts.map(serializeLog),
  };
}

const { logActivity } = require("./activity.logger");
const { prisma } = require("../../config/database");

module.exports = { getTelemetry, getAnalytics, getStats, getLiveFeed, listLogs, listSessions, endSession };