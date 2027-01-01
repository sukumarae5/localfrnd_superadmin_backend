
"use strict";

// src/socket/friendCall.socket.js

const friendCallService = require("../modules/calls/friendCall/friendCall.service");
const friendCallRepository = require("../modules/calls/friendCall/friendCall.repository");

function sendAck(ack, response) {
  if (typeof ack === "function") {
    ack(response);
  }
}

function success(ack, data, message = "Success") {
  sendAck(ack, {
    success: true,
    message,
    data,
  });
}

function failure(ack, error) {
  sendAck(ack, {
    success: false,
    statusCode: error.statusCode || 400,
    message: error.message || "Friend call request failed.",
  });
}

function getIdentity(socket) {
  return socket.identity || null;
}

function requireParticipant(socket) {
  const identity = getIdentity(socket);

  if (
    !identity ||
    !["user", "rj"].includes(identity.type) ||
    !identity.userId
  ) {
    throw new Error("Only authenticated users and RJs can perform this action.");
  }

  return String(identity.userId);
}


const friendRoom = (sessionId) => `friend-call:${sessionId}`;

// A participant whose socket drops mid-call gets this long to come back (the
// app re-joins the room automatically on reconnect) before the call is ended.
const DISCONNECT_GRACE_MS =
  Number(process.env.FRIEND_CALL_DISCONNECT_GRACE_MS) || 30 * 1000;

/**
 * Signaling guard: caller or receiver of an ACCEPTED friend call only.
 * Kept separate from regular call signaling (call.socket.js) so regular
 * calls and their billing are not affected.
 */
async function assertFriendCallParticipant(sessionId) {
  const session = await friendCallRepository.findFriendCallByPublicId(sessionId);

  if (!session || session.status !== "accepted") {
    throw new Error("Friend call is not active.");
  }

  return session;
}

function isParticipant(session, userId) {
  return (
    String(session.callerId) === String(userId) ||
    String(session.receiverId) === String(userId)
  );
}

function registerFriendCallHandlers(io) {
  io.on("connection", (socket) => {

    /*
     * Either male user or female RJ initiates.
     */
    socket.on("friend-call:initiate", async (payload = {}, ack) => {
      try {
        const callerId = requireParticipant(socket);

        if (!payload.receiverId || !payload.callType) {
          throw new Error("Receiver ID and call type are required.");
        }

        const result = await friendCallService.initiateFriendCall({
          callerId,
          receiverId: payload.receiverId,
          callType: payload.callType,
        });

        success(
          ack,
          {
            sessionId: result.session.publicId,
            callerId: String(result.session.callerId),
            receiverId: String(result.session.receiverId),
            rjId: String(result.session.rjId),
            callType: result.session.callType,
            status: result.session.status,
          },
          result.message
        );
      } catch (error) {
        console.error("[FRIEND CALL INITIATE]", error);
        failure(ack, error);
      }
    });

    /*
     * Either male user or female RJ can accept,
     * if they are the receiver of this call.
     */
    socket.on("friend-call:accept", async (payload = {}, ack) => {
      try {
        const receiverId = requireParticipant(socket);

        if (!payload.sessionId) {
          throw new Error("Session ID is required.");
        }

        const result = await friendCallService.acceptFriendCall({
          sessionPublicId: payload.sessionId,
          receiverId,
        });

        success(
          ack,
          {
            sessionId: result.session.publicId,
            status: result.session.status,
            startedAt: result.session.startedAt,
          },
          result.message
        );
      } catch (error) {
        console.error("[FRIEND CALL ACCEPT]", error);
        failure(ack, error);
      }
    });

    /*
     * Either male user or female RJ can reject,
     * if they are the receiver of this call.
     */
    socket.on("friend-call:reject", async (payload = {}, ack) => {
      try {
        const receiverId = requireParticipant(socket);

        if (!payload.sessionId) {
          throw new Error("Session ID is required.");
        }

        const result = await friendCallService.rejectFriendCall({
          sessionPublicId: payload.sessionId,
          receiverId,
        });

        success(
          ack,
          {
            sessionId: result.session.publicId,
            status: result.session.status,
          },
          result.message
        );
      } catch (error) {
        console.error("[FRIEND CALL REJECT]", error);
        failure(ack, error);
      }
    });

    /*
     * Either male user or female RJ can cancel,
     * but only the original caller.
     */
    socket.on("friend-call:cancel", async (payload = {}, ack) => {
      try {
        const callerId = requireParticipant(socket);

        if (!payload.sessionId) {
          throw new Error("Session ID is required.");
        }

        const result = await friendCallService.cancelFriendCall({
          sessionPublicId: payload.sessionId,
          callerId,
        });

        success(
          ack,
          {
            sessionId: result.session.publicId,
            status: result.session.status,
          },
          result.message
        );
      } catch (error) {
        console.error("[FRIEND CALL CANCEL]", error);
        failure(ack, error);
      }
    });

    /*
     * Either participant can end an accepted call.
     */
    socket.on("friend-call:end", async (payload = {}, ack) => {
      try {
        const actorId = requireParticipant(socket);

        if (!payload.sessionId) {
          throw new Error("Session ID is required.");
        }

        const session = await friendCallService.endFriendCall({
          sessionPublicId: payload.sessionId,
          endReason: "participant_ended",
          actorId,
        });

        success(
          ack,
          session
            ? {
                sessionId: session.publicId,
                status: session.status,
                durationSecs: session.durationSecs,
                coinsSpent: String(session.coinsSpent || 0),
                earningsAmount: String(session.earningsAmount || 0),
              }
            : null,
          "Friend call ended."
        );
      } catch (error) {
        console.error("[FRIEND CALL END]", error);
        failure(ack, error);
      }
    });

    /*
     * WebRTC signaling for friend calls.
     * Events: friend-call:join, friend-call:offer, friend-call:answer,
     * friend-call:ice-candidate. Emits friend-call:ready when both
     * participants are in the room.
     */
    socket.on("friend-call:join", async (payload = {}, ack) => {
      try {
        const userId = requireParticipant(socket);
        const sessionId = payload.sessionId;
        if (!sessionId) throw new Error("Session ID is required.");

        const session = await assertFriendCallParticipant(sessionId);
        if (!isParticipant(session, userId)) {
          throw new Error("Not a participant of this friend call.");
        }

        const room = friendRoom(sessionId);

        // Was this exact socket already in the room? (a second call screen /
        // a repeated join must not look like a new participant arriving)
        const alreadyInRoom = socket.rooms.has(room);

        await socket.join(room);

        // remember which calls this socket is part of (for disconnect cleanup)
        if (!socket.friendCallSessions) socket.friendCallSessions = new Set();
        socket.friendCallSessions.add(sessionId);

        const size = io.sockets.adapter.rooms.get(room)?.size || 0;
        // "ready" makes the caller create a WebRTC offer, so it must be sent
        // ONCE per new participant. Repeating it made the caller send several
        // offers and the receiver failed with "Called in wrong state: stable".
        // payload.rejoin = silent re-join after a socket reconnect: no "ready".
        if (size >= 2 && !payload.rejoin && !alreadyInRoom) {
          io.to(room).emit("friend-call:ready", { sessionId });
        }

        success(ack, { sessionId, participants: size }, "Joined friend call.");
      } catch (error) {
        console.error("[FRIEND CALL JOIN]", error);
        failure(ack, error);
      }
    });

    const relay = (eventName, field) => {
      socket.on(eventName, (payload = {}) => {
        const { sessionId } = payload;
        if (!sessionId || !socket.rooms.has(friendRoom(sessionId))) return;
        socket.to(friendRoom(sessionId)).emit(eventName, {
          sessionId,
          [field]: payload[field],
          from: socket.identity?.userId ? String(socket.identity.userId) : undefined,
        });
      });
    };

    socket.on("friend-call:media-status", ({ sessionId, kind, value } = {}) => {
      if (!sessionId || !socket.rooms.has(friendRoom(sessionId))) return;
      if (!["mic", "camera", "face"].includes(kind)) return;
      socket.to(friendRoom(sessionId)).emit("friend-call:media-status", { sessionId, kind, value: Boolean(value) });
    });

    relay("friend-call:offer", "sdp");
    relay("friend-call:answer", "sdp");
    relay("friend-call:ice-candidate", "candidate");

    socket.on("disconnect", () => {
      // Do NOT end the call at once: mobile sockets drop and reconnect all the
      // time, and the app re-joins the room when it comes back. But if the
      // person never returns (app killed/reloaded, phone off), the call would
      // stay "accepted" forever and block every new call for both people.
      const userId = socket.identity?.userId;
      const sessions = [...(socket.friendCallSessions || [])];

      sessions.forEach((sessionId) => {
        const timer = setTimeout(async () => {
          try {
            const roomIds = io.sockets.adapter.rooms.get(friendRoom(sessionId));
            const backAgain =
              roomIds &&
              [...roomIds].some(
                (id) =>
                  String(io.sockets.sockets.get(id)?.identity?.userId) ===
                  String(userId)
              );

            if (backAgain) return;

            const session = await friendCallRepository.findFriendCallByPublicId(sessionId);
            if (!session || session.status !== "accepted") return;

            console.warn(
              "[FRIEND CALL] participant never came back, ending call",
              sessionId
            );

            await friendCallService.endFriendCall({
              sessionPublicId: sessionId,
              endReason: "participant_disconnected",
            });
          } catch (error) {
            console.error("[FRIEND CALL DISCONNECT CLEANUP]", error.message);
          }
        }, DISCONNECT_GRACE_MS);

        if (typeof timer.unref === "function") timer.unref();
      });
    });
  });
}

module.exports = {
  registerFriendCallHandlers,
};
