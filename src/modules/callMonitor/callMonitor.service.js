// src/modules/callMonitor/callMonitor.service.js
//
// Builds ONE unified, admin-friendly view over both call systems:
//   - "regular": RJCallSession  (random / direct / local calls, audio or video)
//   - "friend":  FriendCallSession (friends calling each other, audio or video)
// Read-only. Never changes call state or billing.

const ApiError = require("../../utils/apiError.util");
const { HTTP_STATUS } = require("../../constants");
const repo = require("./callMonitor.repository");
const { accessFor } = require("../adminDashboard/adminDashboard.access");

const person = (u, role) => ({
  role,
  userId: u?.id != null ? String(u.id) : null,
  displayCode: u?.displayCode ?? null,
  name: u?.fullName ?? null,
  avatarUrl: u?.avatarUrl ?? null,
});

function liveDuration(from, now = Date.now()) {
  if (!from) return 0;
  return Math.max(0, Math.round((now - new Date(from).getTime()) / 1000));
}

function serializeRegular(s, now) {
  return {
    sessionPublicId: s.publicId,
    source: "regular",
    callType: s.callType,                    // audio | video
    callMode: s.callMode,                    // random | direct | local
    status: s.status,                        // ringing | ongoing
    caller: person(s.user, "user"),
    receiver: { ...person(s.rj?.user, "rj"), rjId: s.rj?.id != null ? String(s.rj.id) : null, rjDisplayCode: s.rj?.displayCode ?? null },
    startedAt: s.startedAt,
    durationSecs: s.status === "ongoing" ? liveDuration(s.startedAt, now) : 0,
  };
}

function serializeFriend(s, now) {
  const connectedAt = s.startedAt || s.acceptedAt;
  const isOngoing = s.status === "accepted";
  return {
    sessionPublicId: s.publicId,
    source: "friend",
    callType: s.callType,
    callMode: "friend",
    // friend-call "accepted" == the two people are on the call right now
    status: isOngoing ? "ongoing" : s.status,
    caller: person(s.caller, "caller"),
    receiver: person(s.receiver, "receiver"),
    startedAt: connectedAt || s.createdAt,
    durationSecs: isOngoing ? liveDuration(connectedAt || s.createdAt, now) : 0,
  };
}

async function getLiveCalls({ callType, source, status } = {}) {
  const now = Date.now();
  const [regular, friend] = await Promise.all([
    source === "friend" ? [] : repo.listLiveRegularCalls(),
    source === "regular" ? [] : repo.listLiveFriendCalls(),
  ]);

  let calls = [
    ...regular.map((s) => serializeRegular(s, now)),
    ...friend.map((s) => serializeFriend(s, now)),
  ];
  if (callType) calls = calls.filter((c) => c.callType === callType);
  if (status) calls = calls.filter((c) => c.status === status);
  calls.sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));

  return { calls, serverTime: new Date(now).toISOString() };
}

function liveCounts(calls) {
  const by = (fn) => calls.filter(fn).length;
  return {
    total: calls.length,
    ringing: by((c) => c.status === "ringing"),
    ongoing: by((c) => c.status === "ongoing"),
    audio: by((c) => c.callType === "audio"),
    video: by((c) => c.callType === "video"),
    regular: by((c) => c.source === "regular"),
    friend: by((c) => c.source === "friend"),
    friendAudio: by((c) => c.source === "friend" && c.callType === "audio"),
    friendVideo: by((c) => c.source === "friend" && c.callType === "video"),
  };
}

async function getSummary() {
  const [{ calls }, today] = await Promise.all([getLiveCalls(), repo.todayCounts()]);
  return {
    live: liveCounts(calls),
    today: {
      total: today.regular.total + today.friend.total,
      audio: today.regular.audio + today.friend.audio,
      video: today.regular.video + today.friend.video,
      completed: today.regular.completed + today.friend.completed,
      regular: today.regular,
      friend: today.friend,
    },
  };
}

// Snapshot pushed to admin dashboards over the socket.
async function getSnapshot() {
  const { calls, serverTime } = await getLiveCalls();
  return { calls, live: liveCounts(calls), serverTime };
}

// ---- Friend-call history (admin) ------------------------------------------

function serializeFriendHistory(s) {
  return {
    sessionPublicId: s.publicId,
    callType: s.callType,
    status: s.status,
    caller: person(s.caller, "caller"),
    receiver: person(s.receiver, "receiver"),
    createdAt: s.createdAt,
    acceptedAt: s.acceptedAt,
    startedAt: s.startedAt,
    endedAt: s.endedAt,
    durationSecs: s.durationSecs,
    coinsSpent: s.coinsSpent != null ? s.coinsSpent.toString() : "0",
    earningsAmount: s.earningsAmount,
    coinRatePerMinute: s.coinRatePerMinute,
    rjEarnRatePerMinute: s.rjEarnRatePerMinute,
    endReason: s.endReason,
  };
}

function stripMoney(item) {
  const { coinsSpent: _a, earningsAmount: _b, coinRatePerMinute: _c, rjEarnRatePerMinute: _d, ...rest } = item;
  return rest;
}

async function listFriendCalls(query, role) {
  const page = Number(query.page) || 1;
  const limit = Math.min(Number(query.limit) || 20, 100);
  const { calls, total } = await repo.listFriendCalls({
    page, limit, userId: query.userId, status: query.status,
    callType: query.callType, dateFrom: query.dateFrom, dateTo: query.dateTo,
  });
  return {
    calls: calls.map((c) => (accessFor(role).canViewFinancials ? serializeFriendHistory(c) : stripMoney(serializeFriendHistory(c)))),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

async function getFriendCallDetail(publicId, role) {
  const s = await repo.findFriendCallDetail(publicId);
  if (!s) throw new ApiError(HTTP_STATUS.NOT_FOUND, "Friend call not found", "SESSION_NOT_FOUND");
  const item = serializeFriendHistory(s);
  return accessFor(role).canViewFinancials ? item : stripMoney(item);
}

// ---- Force end (friend OR regular call) ------------------------------------
//
// Friend calls: goes through the SAME friendCall.service.endFriendCall() path
// that the block-user flow already uses (no actorId = system-initiated), so
// billing timers are stopped, the row is settled exactly like a normal end,
// and both phones get the existing "friend-call:ended" event with
// reason "admin_force_end".
// Regular (random/direct/local) calls: delegates to the existing, untouched
// calls.service.adminForceEndCall().
const LIVE_FRIEND = ["ringing", "accepted"];

async function forceEndCall(publicId, admin) {
  const friend = await repo.findFriendCallDetail(publicId);

  if (friend) {
    if (!LIVE_FRIEND.includes(friend.status)) {
      return { source: "friend", alreadyEnded: true, call: stripMoneyIfNeeded(serializeFriendHistory(friend), admin?.role) };
    }

    const friendCallService = require("../calls/friendCall/friendCall.service"); // lazy: avoids a circular import
    await friendCallService.endFriendCall({ sessionPublicId: publicId, endReason: "admin_force_end" });

    // Close the signaling room so no stray offer/ice events keep flowing.
    try { require("../../socket/io").getIO().in(`friend-call:${publicId}`).socketsLeave(`friend-call:${publicId}`); } catch (_) {}

    console.info(`[ADMIN FORCE END] friend call ${publicId} ended by admin ${admin?.adminId}`);
    const after = await repo.findFriendCallDetail(publicId);
    return { source: "friend", alreadyEnded: false, call: stripMoneyIfNeeded(serializeFriendHistory(after), admin?.role) };
  }

  const callsService = require("../calls/calls.service");
  const before = await callsService.adminGetCallDetail(publicId); // throws 404 if it is neither kind
  if (before.status !== "ongoing") return { source: "regular", alreadyEnded: true, call: before };
  const call = await callsService.adminForceEndCall(publicId);
  console.info(`[ADMIN FORCE END] regular call ${publicId} ended by admin ${admin?.adminId}`);
  return { source: "regular", alreadyEnded: false, call };
}

function stripMoneyIfNeeded(item, role) {
  return accessFor(role).canViewFinancials ? item : stripMoney(item);
}

module.exports = { forceEndCall, getLiveCalls, getSummary, getSnapshot, listFriendCalls, getFriendCallDetail };
