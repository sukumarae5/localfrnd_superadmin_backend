// Someone who opens the app from a call notification connects after the call
// started ringing, so send them the ringing call again.
const { prisma } = require("../config/database");
const { DIRECT_CALL_RING_TIMEOUT_MS } = require("../modules/calls/calls.constants");

const FRIEND_RING_TIMEOUT_MS = Number(process.env.FRIEND_CALL_RING_TIMEOUT_MS) || 40 * 1000;

async function resendRingingCalls(socket) {
  const { type, rjId, userId } = socket.identity || {};

  if (type === "rj") {
    const call = await prisma.rJCallSession.findFirst({
      where: { rjId: BigInt(rjId), status: "ringing", createdAt: { gt: new Date(Date.now() - DIRECT_CALL_RING_TIMEOUT_MS) } },
      orderBy: { createdAt: "desc" },
      include: { user: { select: { fullName: true, avatarUrl: true } } },
    });
    if (call) {
      socket.emit("call:incoming", {
        sessionPublicId: call.publicId,
        callType: call.callType,
        callMode: "direct",
        caller: { userId: String(call.userId), name: call.user.fullName, avatarUrl: call.user.avatarUrl },
      });
    }
  }

  if (!userId) return;
  const call = await prisma.friendCallSession.findFirst({
    where: { receiverId: BigInt(userId), status: "ringing", createdAt: { gt: new Date(Date.now() - FRIEND_RING_TIMEOUT_MS) } },
    orderBy: { createdAt: "desc" },
    include: { caller: { select: { id: true, fullName: true, avatar: true } } },
  });
  if (call) {
    socket.emit("friend-call:incoming", {
      sessionId: call.publicId,
      callerId: String(call.callerId),
      receiverId: String(call.receiverId),
      rjId: String(call.rjId),
      callType: call.callType,
      status: call.status,
      coinsSpent: String(call.coinsSpent || 0),
      durationSecs: call.durationSecs || 0,
      caller: { id: String(call.caller.id), fullName: call.caller.fullName, avatar: call.caller.avatar },
    });
  }
}

function registerPendingCalls(io) {
  io.on("connection", (socket) => {
    resendRingingCalls(socket).catch((err) => console.error("Could not resend ringing call:", err.message));
  });
}

module.exports = { registerPendingCalls };
