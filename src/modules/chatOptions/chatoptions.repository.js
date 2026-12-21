
// src/modules/chatOptions/chatoptions.repository.js

const { prisma } = require("../../config/database");

// -------------------- USER --------------------

async function findUserById(userId) {
  return prisma.user.findUnique({
    where: { id: BigInt(userId) },
    select: { id: true },
  });
}

// -------------------- CONVERSATION --------------------

async function findConversation(conversationId) {
  return prisma.conversation.findUnique({
    where: { id: BigInt(conversationId) },
    select: {
      id: true,
      userId1: true,
      userId2: true,
    },
  });
}

async function findMessage(messageId) {
  return prisma.message.findUnique({
    where: { id: BigInt(messageId) },
    select: {
      id: true,
      conversationId: true,
      senderId: true,
    },
  });
}

// -------------------- MUTE --------------------

async function findMute(userId, conversationId) {
  return prisma.conversationMute.findUnique({
    where: {
      uq_conversation_mute: {
        userId: BigInt(userId),
        conversationId: BigInt(conversationId),
      },
    },
  });
}

async function createMute(userId, conversationId) {
  return prisma.conversationMute.upsert({
    where: {
      uq_conversation_mute: {
        userId: BigInt(userId),
        conversationId: BigInt(conversationId),
      },
    },
    create: {
      userId: BigInt(userId),
      conversationId: BigInt(conversationId),
    },
    update: {},
  });
}

async function removeMute(userId, conversationId) {
  return prisma.conversationMute.deleteMany({
    where: {
      userId: BigInt(userId),
      conversationId: BigInt(conversationId),
    },
  });
}

// -------------------- REPORT --------------------

async function createReport(data) {
  const created = await prisma.userReport.create({
    data: {
      reporterId: BigInt(data.reporterId),
      reportedUserId: BigInt(data.reportedUserId),
      conversationId: data.conversationId
        ? BigInt(data.conversationId)
        : null,
      messageId: data.messageId
        ? BigInt(data.messageId)
        : null,
      reason: data.reason,
      description: data.description || null,
    },
    select: {
      id: true,
      reporterId: true,
      reportedUserId: true,
      conversationId: true,
      messageId: true,
      reason: true,
      description: true,
      status: true,
      createdAt: true,
    },
  });

  require("../adminAlerts/adminAlerts.service").notifyAdmins("chat_report", `New chat report: ${data.reason}`, { reportId: String(created.id) });
  return created;
}

module.exports = {
  findUserById,
  findConversation,
  findMessage,
  findMute,
  createMute,
  removeMute,
  createReport,
};
