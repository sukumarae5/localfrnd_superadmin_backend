// src/modules/adminAlerts/adminAlerts.service.js
//
// Admin alert hub. Two jobs:
//   1. push a live "admin:alert" socket event to every connected admin whose
//      role is allowed to see that alert type;
//   2. store one AdminNotification row per eligible active admin so an admin
//      who was offline still sees it later (GET /api/admin/alerts).
//
// notifyAdmins() is FIRE-AND-FORGET and NEVER throws, so hooking it into an
// existing flow can't break or slow that flow.

const { prisma } = require("../../config/database");
const { ALERT_TYPES, roomForRole } = require("./adminAlerts.constants");

function getIO() {
  try { return require("../../socket/io").getIO(); } catch (_) { return null; }
}

async function deliver(type, body, meta) {
  const cfg = ALERT_TYPES[type];
  if (!cfg) return;

  const createdAt = new Date().toISOString();
  const payload = { type, title: cfg.title, body: body || null, route: cfg.route, meta: meta || null, createdAt };

  // 1) live push, per allowed role
  const io = getIO();
  if (io) cfg.roles.forEach((role) => io.to(roomForRole(role)).emit("admin:alert", payload));

  // 2) persist for admins who are offline / open the dashboard later
  const admins = await prisma.admin.findMany({
    where: { status: "active", role: { code: { in: cfg.roles } } },
    select: { id: true },
  });
  if (admins.length) {
    await prisma.adminNotification.createMany({
      data: admins.map((a) => ({ adminId: a.id, type, title: cfg.title, body: body || null })),
    });
  }
}

function notifyAdmins(type, body, meta) {
  deliver(type, body, meta).catch((err) => console.error(`[ADMIN ALERT] ${type} failed:`, err.message));
}

// ---- inbox (per logged-in admin) -------------------------------------------

function serialize(n) {
  return {
    id: n.id.toString(),
    type: n.type,
    title: n.title,
    body: n.body,
    route: ALERT_TYPES[n.type]?.route || null,
    isRead: n.isRead,
    readAt: n.readAt,
    createdAt: n.createdAt,
  };
}

async function listMine(adminId, { page = 1, limit = 20, unreadOnly = false }) {
  const where = { adminId, ...(unreadOnly ? { isRead: false } : {}) };
  const [rows, total, unread] = await prisma.$transaction([
    prisma.adminNotification.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit }),
    prisma.adminNotification.count({ where }),
    prisma.adminNotification.count({ where: { adminId, isRead: false } }),
  ]);
  return { alerts: rows.map(serialize), unreadCount: unread, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

async function unreadCount(adminId) {
  return { unreadCount: await prisma.adminNotification.count({ where: { adminId, isRead: false } }) };
}

async function markRead(adminId, ids) {
  const where = { adminId, isRead: false, ...(ids?.length ? { id: { in: ids.map((i) => BigInt(i)) } } : {}) };
  const r = await prisma.adminNotification.updateMany({ where, data: { isRead: true, readAt: new Date() } });
  return { updated: r.count };
}

module.exports = { notifyAdmins, listMine, unreadCount, markRead };
