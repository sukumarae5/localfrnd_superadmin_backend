// Admin view of users' friends, statuses and chats (mounted at /admin/social)
const express = require("express");
const { prisma } = require("../../config/database");
const { authenticate, requireRole } = require("../../middleware/auth.middleware");
const asyncHandler = require("../../utils/asyncHandler");
const ApiError = require("../../utils/apiError.util");
const ApiResponse = require("../../utils/apiresponse.util");
const { HTTP_STATUS, ADMIN_ROLES } = require("../../constants");
const media = require("../status/status.media.service");

const router = express.Router();
router.use(authenticate, requireRole(ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ADMIN));

const person = { select: { id: true, fullName: true, displayCode: true, avatarUrl: true, isCustomAvatar: true } };
const toPerson = (u) => ({ ...u, id: u.id.toString() });
const toId = (value) => {
  if (!/^\d+$/.test(String(value))) throw new ApiError(HTTP_STATUS.BAD_REQUEST, "Invalid id");
  return BigInt(value);
};
const send = (res, data) => res.json(new ApiResponse(200, data));
const either = (id) => ({ OR: [{ userId1: id }, { userId2: id }] });

router.get("/users/:userId/friends", asyncHandler(async (req, res) => {
  const id = toId(req.params.userId);
  const rows = await prisma.friendship.findMany({
    where: either(id), include: { user1: person, user2: person },
    orderBy: { updatedAt: "desc" }, take: 200,
  });
  send(res, rows.map((f) => ({
    id: f.publicId, status: f.status, since: f.respondedAt || f.requestedAt,
    sentByThisUser: f.requestedById === id,
    friend: toPerson(f.userId1 === id ? f.user2 : f.user1),
  })));
}));

// Includes expired statuses that the cleanup job has not removed yet.
router.get("/users/:userId/statuses", asyncHandler(async (req, res) => {
  const rows = await prisma.status.findMany({
    where: { userId: toId(req.params.userId) },
    include: { _count: { select: { views: true } } },
    orderBy: { createdAt: "desc" }, take: 100,
  });
  send(res, rows.map((s) => ({
    id: s.publicId, type: s.type, text: s.textContent, caption: s.caption,
    backgroundColor: s.backgroundColor,
    mediaUrl: media.signedMediaUrl(s.mediaPublicId, s.mediaResourceType),
    isVideo: s.mediaResourceType === "video",
    createdAt: s.createdAt, expired: s.expiresAt < new Date(), views: s._count.views,
  })));
}));

router.delete("/statuses/:publicId", asyncHandler(async (req, res) => {
  const status = await prisma.status.findUnique({ where: { publicId: req.params.publicId } });
  if (!status) throw new ApiError(HTTP_STATUS.NOT_FOUND, "Status not found");
  await prisma.status.delete({ where: { id: status.id } });
  if (status.mediaPublicId) await media.deleteStatusMedia(status.mediaPublicId, status.mediaResourceType);
  send(res, null);
}));

router.get("/users/:userId/conversations", asyncHandler(async (req, res) => {
  const id = toId(req.params.userId);
  const rows = await prisma.conversation.findMany({
    where: either(id),
    include: { user1: person, user2: person, _count: { select: { messages: true, reports: true } } },
    take: 200,
  });
  send(res, rows.map((c) => ({
    id: c.publicId, other: toPerson(c.userId1 === id ? c.user2 : c.user1),
    messages: c._count.messages, reports: c._count.reports,
  })));
}));

// Private messages: a reason is required and every open is recorded.
router.get("/conversations/:publicId/messages", asyncHandler(async (req, res) => {
  const reason = String(req.query.reason || "").trim().slice(0, 300);
  if (reason.length < 5) throw new ApiError(HTTP_STATUS.BAD_REQUEST, "Enter a reason for opening this chat");
  const conversation = await prisma.conversation.findUnique({ where: { publicId: req.params.publicId } });
  if (!conversation) throw new ApiError(HTTP_STATUS.NOT_FOUND, "Conversation not found");

  await prisma.adminChatAudit.create({
    data: { adminId: req.admin.adminId, conversationId: conversation.id, reason },
  });

  const rows = await prisma.message.findMany({
    where: { conversationId: conversation.id, ...(req.query.before && { id: { lt: toId(req.query.before) } }) },
    orderBy: { id: "desc" }, take: 50,
  });
  send(res, rows.reverse().map((m) => ({
    id: m.id.toString(), senderId: m.senderId.toString(), type: m.messageType, sentAt: m.sentAt,
    deleted: m.isDeleted,
    content: m.isDeleted ? null : m.content,
    mediaUrl: m.isDeleted ? null : m.mediaUrl,
  })));
}));

module.exports = router;
