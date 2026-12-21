// src/socket/adminCallMonitor.socket.js
//
// Live "who is on a call right now" feed for the admin dashboard.
//
// Design: this does NOT hook into the user/RJ call flows at all. While at
// least one admin is subscribed, the server re-reads the live calls every
// few seconds and pushes a snapshot ONLY when something changed. That keeps
// every existing call API/socket event exactly as it was, and means the
// dashboard also stays correct for calls started by any code path.
//
// Admin client:
//   socket.emit("admin-calls:subscribe", (ack) => ack.data = { calls, live, serverTime })
//   socket.on("admin-calls:update", ({ calls, live, serverTime }) => ...)
//   socket.emit("admin-calls:unsubscribe")
// Show a running timer on the client from `startedAt` (durationSecs is only a
// server-side snapshot and is ignored for change detection).

const service = require("../modules/callMonitor/callMonitor.service");

const ROOM = "admin-calls";
const POLL_MS = Number(process.env.ADMIN_CALL_MONITOR_POLL_MS) || 3000;

let timer = null;
let lastSignature = null;
let polling = false;

function signature(snapshot) {
  return JSON.stringify(snapshot.calls.map((c) => [c.sessionPublicId, c.status, c.callType]));
}

function roomSize(io) {
  const room = io.sockets.adapter.rooms.get(ROOM);
  return room ? room.size : 0;
}

function stopPolling() {
  if (timer) clearInterval(timer);
  timer = null;
  lastSignature = null;
}

function startPolling(io) {
  if (timer) return;
  timer = setInterval(async () => {
    if (polling) return;
    if (roomSize(io) === 0) return stopPolling();
    polling = true;
    try {
      const snapshot = await service.getSnapshot();
      const sig = signature(snapshot);
      if (sig !== lastSignature) {
        lastSignature = sig;
        io.to(ROOM).emit("admin-calls:update", snapshot);
      }
    } catch (err) {
      console.error("admin call monitor poll failed:", err.message);
    } finally {
      polling = false;
    }
  }, POLL_MS);
}

function registerAdminCallMonitor(io) {
  io.on("connection", (socket) => {
    if (socket.identity?.type !== "admin") return; // admins only

    socket.on("admin-calls:subscribe", async (_payload, ack) => {
      try {
        socket.join(ROOM);
        const snapshot = await service.getSnapshot();
        if (typeof ack === "function") ack({ success: true, data: snapshot });
        else socket.emit("admin-calls:update", snapshot);
        startPolling(io);
      } catch (err) {
        if (typeof ack === "function") ack({ success: false, message: err.message });
      }
    });

    socket.on("admin-calls:unsubscribe", () => socket.leave(ROOM));
  });
}

module.exports = { registerAdminCallMonitor };
