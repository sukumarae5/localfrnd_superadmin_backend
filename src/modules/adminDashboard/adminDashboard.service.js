// src/modules/adminDashboard/adminDashboard.service.js
const repo = require("./adminDashboard.repository");
const callMonitor = require("../callMonitor/callMonitor.service");
const presence = require("../../socket/presence.service");
const { accessFor } = require("./adminDashboard.access");

const fmtDay = (d) => new Date(d).toISOString().slice(0, 10);

// Same-day keys for every day in the window, so charts never have gaps.
function dayKeys(days) {
  const keys = [];
  for (let i = days - 1; i >= 0; i--) keys.push(fmtDay(repo.daysAgo(i).getTime() - repo.daysAgo(i).getTimezoneOffset() * 60000));
  return keys;
}

async function getOverview(role) {
  const access = accessFor(role);
  const [users, rjs, calls, revenue, payouts] = await Promise.all([
    repo.userCounts(), repo.rjCounts(), callMonitor.getSummary(),
    // money is only even queried for roles allowed to see it
    access.canViewFinancials ? repo.revenue() : null,
    access.canViewFinancials ? repo.payoutsSummary() : null,
  ]);

  const result = {
    users: { ...users, onlineNow: presence.listOnlineIds("user").length },
    rjs: { ...rjs, socketOnlineNow: presence.listOnlineIds("rj").length },
    calls,                      // { live: {...}, today: {...} }  (audio/video/friend split included)
    generatedAt: new Date().toISOString(),
  };
  if (access.canViewFinancials) { result.revenue = revenue; result.payouts = payouts; }
  return result;
}

function getAccess(role) { return accessFor(role); }

async function getPendingActions(role) {
  const access = accessFor(role);
  const c = await repo.pendingCounts();
  // `route` tells the dashboard which existing admin screen/API to open.
  const items = [
    { key: "rjApplications", label: "RJ applications to review", count: c.rjApplications, route: "/api/rj-applications" },
    { key: "kycReviews", label: "KYC verifications pending", count: c.kycReviews, route: "/api/verification" },
    { key: "payoutRequests", label: "Withdrawal requests pending", count: c.payoutRequests, route: "/api/withdrawals" },
    { key: "payoutsAwaitingPayment", label: "Approved withdrawals waiting to be paid", count: c.payoutsAwaitingPayment, route: "/api/withdrawals?status=processing" },
    { key: "payoutAppeals", label: "Withdrawal appeals pending", count: c.payoutAppeals, route: "/api/withdrawals" },
    { key: "chatReports", label: "Chat reports open", count: c.chatReports, route: "/api/moderation" },
    { key: "userAppeals", label: "User appeals pending", count: c.userAppeals, route: "/api/moderation/blocked" },
    { key: "openFeedback", label: "Feedback tickets open", count: c.openFeedback, route: "/api/feedback" },
    { key: "flaggedReviews", label: "Flagged RJ reviews", count: c.flaggedReviews, route: "/api/rj-review" },
  ];
  const FINANCIAL_KEYS = ["payoutRequests", "payoutAppeals", "payoutsAwaitingPayment"];
  const visible = access.canViewFinancials ? items : items.filter((i) => !FINANCIAL_KEYS.includes(i.key));
  const total = visible.reduce((a, i) => a + i.count, 0);
  return { total, items: visible };
}

async function getTrends(days, role) {
  const access = accessFor(role);
  const since = repo.daysAgo(days - 1);
  const [users, regular, friend, revenue] = await Promise.all([
    repo.dailyUsers(since), repo.dailyRegularCalls(since), repo.dailyFriendCalls(since), repo.dailyRevenue(since),
  ]);

  const keys = dayKeys(days);
  const series = Object.fromEntries(keys.map((k) => [k, {
    date: k, newUsers: 0, revenue: 0, payments: 0,
    calls: { total: 0, audio: 0, video: 0, regular: 0, friend: 0 }, talkSecs: 0,
  }]));

  users.forEach((r) => { const s = series[fmtDay(r.day)]; if (s) s.newUsers += r.n; });
  revenue.forEach((r) => { const s = series[fmtDay(r.day)]; if (s) { s.revenue += Number(r.amount); s.payments += r.n; } });

  const addCalls = (rows, source) => rows.forEach((r) => {
    const s = series[fmtDay(r.day)]; if (!s) return;
    s.calls.total += r.n;
    s.calls[source] += r.n;
    if (r.call_type === "audio") s.calls.audio += r.n;
    if (r.call_type === "video") s.calls.video += r.n;
    s.talkSecs += r.secs;
  });
  addCalls(regular, "regular");
  addCalls(friend, "friend");

  let out = keys.map((k) => series[k]);
  if (!access.canViewFinancials) out = out.map(({ revenue: _r, payments: _p, ...rest }) => rest);
  return { days, series: out };
}

async function getTopRJs({ days, limit }, role) {
  const access = accessFor(role);
  let rjs = await repo.topRJs(repo.daysAgo(days - 1), limit);
  if (!access.canViewFinancials) rjs = rjs.map(({ coinsEarned: _c, ...rest }) => rest);
  return { days, rjs };
}

module.exports = { getAccess, getOverview, getPendingActions, getTrends, getTopRJs };
