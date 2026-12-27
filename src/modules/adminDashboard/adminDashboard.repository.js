// src/modules/adminDashboard/adminDashboard.repository.js
//
// READ-ONLY aggregate queries for the admin home dashboard.
// Never writes, never touches user/RJ APIs.

const { prisma } = require("../../config/database");

const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const daysAgo = (n) => { const x = startOfDay(); x.setDate(x.getDate() - n); return x; };
const startOfMonth = () => { const x = startOfDay(); x.setDate(1); return x; };

const num = (v) => (v == null ? 0 : Number(v));

// ---- Overview cards --------------------------------------------------------

async function userCounts() {
  const today = startOfDay();
  const week = daysAgo(6);
  const base = { deletedAt: null };
  const [total, active, suspended, blocked, newToday, newWeek, male, female, verified] =
    await prisma.$transaction([
      prisma.user.count({ where: base }),
      prisma.user.count({ where: { ...base, status: "active" } }),
      prisma.user.count({ where: { ...base, status: "suspended" } }),
      prisma.user.count({ where: { ...base, status: "blocked" } }),
      prisma.user.count({ where: { ...base, registeredAt: { gte: today } } }),
      prisma.user.count({ where: { ...base, registeredAt: { gte: week } } }),
      prisma.user.count({ where: { ...base, gender: "male" } }),
      prisma.user.count({ where: { ...base, gender: "female" } }),
      prisma.user.count({ where: { ...base, verificationStatus: "verified" } }),
    ]);
  return { total, active, suspended, blocked, newToday, newThisWeek: newWeek, male, female, verified };
}

async function rjCounts() {
  const grouped = await prisma.rJ.groupBy({ by: ["status"], _count: { _all: true } });
  const by = Object.fromEntries(grouped.map((g) => [g.status, g._count._all]));
  const total = grouped.reduce((a, g) => a + g._count._all, 0);
  return {
    total,
    online: by.online || 0,
    onCall: by.on_call || 0,
    busy: by.busy || 0,
    offline: by.offline || 0,
  };
}

async function revenue() {
  const today = startOfDay();
  const month = startOfMonth();
  const ok = { status: "success" };
  const [all, t, m] = await prisma.$transaction([
    prisma.payment.aggregate({ where: ok, _sum: { totalAmount: true }, _count: { _all: true } }),
    prisma.payment.aggregate({ where: { ...ok, completedAt: { gte: today } }, _sum: { totalAmount: true }, _count: { _all: true } }),
    prisma.payment.aggregate({ where: { ...ok, completedAt: { gte: month } }, _sum: { totalAmount: true }, _count: { _all: true } }),
  ]);
  return {
    currency: "INR",
    today: { amount: num(t._sum.totalAmount), payments: t._count._all },
    thisMonth: { amount: num(m._sum.totalAmount), payments: m._count._all },
    allTime: { amount: num(all._sum.totalAmount), payments: all._count._all },
  };
}

async function payoutsSummary() {
  const open = { status: { in: ["pending", "approved", "processing"] } };
  const [pending, paid] = await prisma.$transaction([
    prisma.rJPayout.aggregate({ where: open, _sum: { amount: true }, _count: { _all: true } }),
    prisma.rJPayout.aggregate({ where: { status: "success" }, _sum: { amount: true }, _count: { _all: true } }),
  ]);
  return {
    open: { count: pending._count._all, amount: num(pending._sum.amount) },
    paidAllTime: { count: paid._count._all, amount: num(paid._sum.amount) },
  };
}

// ---- Needs-attention queue -------------------------------------------------

async function pendingCounts() {
  const [
    rjApplications, kyc, payouts, chatReports, feedback, appeals, flaggedReviews, payoutAppeals, payoutsToPay,
  ] = await prisma.$transaction([
    prisma.rJApplication.count({ where: { status: { in: ["pending", "under_review", "interview_pending"] } } }),
    prisma.kycVerification.count({ where: { status: "pending_review" } }),
    prisma.rJPayout.count({ where: { status: "pending" } }),
    prisma.userReport.count({ where: { status: { in: ["open", "reviewing"] } } }),
    prisma.userFeedback.count({ where: { status: { in: ["open", "in_progress"] } } }),
    prisma.userAppeal.count({ where: { status: "pending" } }),
    prisma.rJReview.count({ where: { status: "flagged" } }),
    prisma.rJPayout.count({ where: { appealStatus: "pending" } }),
    prisma.rJPayout.count({ where: { status: { in: ["approved", "processing"] } } }),
  ]);
  return { rjApplications, kycReviews: kyc, payoutRequests: payouts, payoutAppeals, payoutsAwaitingPayment: payoutsToPay, chatReports, openFeedback: feedback, userAppeals: appeals, flaggedReviews };
}

// ---- Trends (daily buckets, Postgres) --------------------------------------

async function dailyUsers(since) {
  return prisma.$queryRaw`
    SELECT date_trunc('day', registered_at)::date AS day, COUNT(*)::int AS n
    FROM users WHERE registered_at >= ${since} AND deleted_at IS NULL GROUP BY 1`;
}

async function dailyRegularCalls(since) {
  return prisma.$queryRaw`
    SELECT date_trunc('day', started_at)::date AS day, call_type::text AS call_type,
           COUNT(*)::int AS n, COALESCE(SUM(duration_secs),0)::int AS secs
    FROM rj_call_sessions WHERE started_at >= ${since} GROUP BY 1, 2`;
}

async function dailyFriendCalls(since) {
  return prisma.$queryRaw`
    SELECT date_trunc('day', created_at)::date AS day, "callType"::text AS call_type,
           COUNT(*)::int AS n, COALESCE(SUM(duration_secs),0)::int AS secs
    FROM friend_call_sessions WHERE created_at >= ${since} GROUP BY 1, 2`;
}

async function dailyRevenue(since) {
  return prisma.$queryRaw`
    SELECT date_trunc('day', completed_at)::date AS day,
           COALESCE(SUM(total_amount),0)::float AS amount, COUNT(*)::int AS n
    FROM payments WHERE status = 'success' AND completed_at >= ${since} GROUP BY 1`;
}

// ---- Top RJs ---------------------------------------------------------------

async function topRJs(since, limit) {
  const rows = await prisma.rJCallSession.groupBy({
    by: ["rjId"],
    where: { startedAt: { gte: since }, status: "completed" },
    _count: { _all: true },
    _sum: { durationSecs: true, coinsSpent: true },
    orderBy: { _count: { rjId: "desc" } },
    take: limit,
  });
  if (!rows.length) return [];
  const rjs = await prisma.rJ.findMany({
    where: { id: { in: rows.map((r) => r.rjId) } },
    select: { id: true, displayCode: true, tier: true, avgRating: true, status: true, user: { select: { fullName: true, avatarUrl: true } } },
  });
  const map = new Map(rjs.map((r) => [String(r.id), r]));
  return rows.map((r) => {
    const rj = map.get(String(r.rjId));
    return {
      rjId: String(r.rjId),
      displayCode: rj?.displayCode ?? null,
      name: rj?.user?.fullName ?? null,
      avatarUrl: rj?.user?.avatarUrl ?? null,
      tier: rj?.tier ?? null,
      status: rj?.status ?? null,
      avgRating: num(rj?.avgRating),
      completedCalls: r._count._all,
      talkSecs: r._sum.durationSecs || 0,
      coinsEarned: String(r._sum.coinsSpent ?? 0),
    };
  });
}

module.exports = {
  userCounts, rjCounts, revenue, payoutsSummary, pendingCounts,
  dailyUsers, dailyRegularCalls, dailyFriendCalls, dailyRevenue, topRJs,
  daysAgo,
};
