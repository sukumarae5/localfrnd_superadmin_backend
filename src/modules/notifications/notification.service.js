// src/modules/notifications/notifications.service.js
// DB-only, like the reference app's notificationService minus the FCM push
// (this project has no Firebase config yet — delivery is DB + Socket.IO).
// Socket emission is the caller's job (friends.service.js, chat.socket.js),
// same separation the reference app used: this module never touches `io`.
const repo = require("./notification.repository");
const push = require("../../services/push.service");
const { prisma } = require("../../config/database");
const { NOTIFICATION_TYPES } = require("./notification.constants");

function serializeNotification(n) {
  // The app merges items with the same sender and type, so each announcement gets its own id.
  const fromAdmin = n.type === "announcement" && !n.sender;
  return {
    id: n.id.toString(),
    type: n.type,
    message: n.message,
    isRead: n.isRead,
    createdAt: n.createdAt,
    sender: fromAdmin
      ? { userId: `announcement-${n.id}`, publicId: null, fullName: "Local Frnd", avatarUrl: null }
      : n.sender
      ? {
          userId: n.sender.id.toString(),
          publicId: n.sender.publicId,
          fullName: n.sender.fullName,
          avatarUrl: n.sender.avatarUrl,
        }
      : null,
  };
}

async function createNotification(senderId, receiverId, type, message) {
  const notification = await repo.create(senderId, receiverId, type, message);
  // Not awaited: a slow or failed push must not delay the chat or friend request.
  pushNotification(senderId, receiverId, message).catch((err) => console.error("Push failed:", err.message));
  return notification;
}

async function pushNotification(senderId, receiverId, message) {
  if (!push.isPushEnabled()) return;
  const sender = senderId
    ? await prisma.user.findUnique({ where: { id: BigInt(senderId) }, select: { fullName: true } })
    : null;
  await push.sendToUser(BigInt(receiverId), sender?.fullName || "Local Frnd", message);
}

async function listNotifications(userId, query) {
  const page = Number(query.page) || 1;
  const limit = Math.min(Number(query.limit) || 30, 100);

  const [notifications, total] = await repo.listByUser(userId, { page, limit });

  return {
    notifications: notifications.map(serializeNotification),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

async function markAllRead(userId) {
  await repo.markAllRead(userId);
  return { success: true };
}

async function getUnreadCount(userId) {
  const unread = await repo.unreadCount(userId);
  return { unread };
}

async function deleteFriendRequestNotification(senderId, receiverId) {
  await repo.deleteByTypeAndPair(senderId, receiverId, NOTIFICATION_TYPES.FRIEND_REQUEST);
}

async function deleteMessageNotification(senderId, receiverId) {
  await repo.deleteByTypeAndPair(senderId, receiverId, NOTIFICATION_TYPES.MESSAGE);
}

module.exports = {
  createNotification,
  listNotifications,
  markAllRead,
  getUnreadCount,
  deleteFriendRequestNotification,
  deleteMessageNotification,
};