// src/socket/adminAlerts.socket.js
// Puts each connected ADMIN socket into its role room so notifyAdmins() can
// target alerts by role (e.g. money alerts never reach `support`).
// Client listens for: socket.on("admin:alert", ({ type, title, body, route, meta, createdAt }) => ...)
const { roomForRole } = require("../modules/adminAlerts/adminAlerts.constants");

function registerAdminAlerts(io) {
  io.on("connection", (socket) => {
    const identity = socket.identity;
    if (identity?.type !== "admin" || !identity.role) return;
    socket.join(roomForRole(identity.role));
  });
}

module.exports = { registerAdminAlerts };
