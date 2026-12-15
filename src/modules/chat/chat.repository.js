
// src/modules/chat/chat.repository.js

const { prisma } = require("../../config/database");

const USER_SUMMARY_SELECT = {
  id: true,
  publicId: true,
  fullName: true,
  avatarUrl: true,
};

function normalizePair(a, b) {
  const x = BigInt(a);
  const y = BigInt(b);

  return x < y
    ? { userId1: x, userId2: y }
    : { userId1: y, userId2: x };
}

async function areFriends(userA, userB) {
  const { userId1, userId2 } = normalizePair(userA, userB);

  const friendship = await prisma.friendship.findUnique({
    where: {
      uq_friendship_pair: { userId1, userId2 },
    },
    select: { status: true },
  });

  return friendship?.status === "accepted";
}

async function getOrCreateConversation(userA, userB) {
  const { userId1, userId2 } = normalizePair(userA, userB);

  return prisma.conversation.upsert({
    where: {
      uq_conversation_pair: { userId1, userId2 },
    },
    create: { userId1, userId2 },
    update: {},
  });
}

function findConversation(userA, userB) {
  const { userId1, userId2 } = normalizePair(userA, userB);

  return prisma.conversation.findUnique({
    where: {
      uq_conversation_pair: { userId1, userId2 },
    },
  });
}

function findConversationById(conversationId) {
  return prisma.conversation.findUnique({
    where: { id: BigInt(conversationId) },
  });
}

function insertMessage(conversationId, senderId, content) {
  return prisma.message.create({
    data: {
      conversationId: BigInt(conversationId),
      senderId: BigInt(senderId),
      content,
      messageType: "text",
    },
  });
}

// Creates a media message after the file has been uploaded to Cloudinary.
function insertMediaMessage(conversationId, senderId, media, caption = null) {
  return prisma.message.create({
    data: {
      conversationId: BigInt(conversationId),
      senderId: BigInt(senderId),
      content: caption,
      messageType: media.messageType,
      mediaUrl: media.mediaUrl,
      mediaPublicId: media.mediaPublicId,
      mediaResourceType: media.mediaResourceType,
      mediaMimeType: media.mediaMimeType,
      mediaName: media.mediaName,
      mediaSize: media.mediaSize,
      mediaFormat: media.mediaFormat,
      duration: media.duration,
    },
  });
}

function getMessages(conversationId, { limit, offset }) {
  return prisma.message.findMany({
    where: {
      conversationId: BigInt(conversationId),
      isDeleted: false,
    },
    orderBy: { sentAt: "desc" },
    take: limit,
    skip: offset,
    include: {
      reads: {
        select: { userId: true },
      },
    },
  });
}


function findMessageById(messageId) {
  return prisma.message.findUnique({
    where: { id: BigInt(messageId) },
    include: {
      conversation: {
        select: {
          userId1: true,
          userId2: true,
        },
      },
    },
  });
}

// Soft-delete only the sender's own message.
// Return media metadata so the service can clean up Cloudinary.
async function deleteMessage(messageId, senderId) {
  const id = BigInt(messageId);
  const ownerId = BigInt(senderId);

  return prisma.$transaction(async (tx) => {
    const message = await tx.message.findFirst({
      where: {
        id,
        senderId: ownerId,
        isDeleted: false,
      },
      select: {
        id: true,
        mediaPublicId: true,
        mediaResourceType: true,
      },
    });

    if (!message) return null;

    const result = await tx.message.updateMany({
      where: {
        id,
        senderId: ownerId,
        isDeleted: false,
      },
      data: {
        isDeleted: true,
      },
    });

    return result.count > 0 ? message : null;
  });
}

function markRead(messageId, userId) {
  return prisma.messageRead.upsert({
    where: {
      messageId_userId: {
        messageId: BigInt(messageId),
        userId: BigInt(userId),
      },
    },
    create: {
      messageId: BigInt(messageId),
      userId: BigInt(userId),
    },
    update: {},
  });
}

async function markConversationRead(conversationId, userId) {
  const unread = await prisma.message.findMany({
    where: {
      conversationId: BigInt(conversationId),
      senderId: { not: BigInt(userId) },
      isDeleted: false,
      reads: {
        none: { userId: BigInt(userId) },
      },
    },
    select: {
      id: true,
      senderId: true,
    },
  });

  if (unread.length === 0) return [];

  await prisma.messageRead.createMany({
    data: unread.map((message) => ({
      messageId: message.id,
      userId: BigInt(userId),
    })),
    skipDuplicates: true,
  });

  return unread;
}

async function listConversationsForUser(userId) {
  const id = BigInt(userId);

  const conversations = await prisma.conversation.findMany({
    where: {
      OR: [{ userId1: id }, { userId2: id }],
    },
    include: {
      user1: { select: USER_SUMMARY_SELECT },
      user2: { select: USER_SUMMARY_SELECT },
    },
  });

  return Promise.all(
    conversations.map(async (conversation) => {
      const [lastMessage, unreadCount] = await Promise.all([
        prisma.message.findFirst({
          where: {
            conversationId: conversation.id,
            isDeleted: false,
          },
          orderBy: { sentAt: "desc" },
        }),

        prisma.message.count({
          where: {
            conversationId: conversation.id,
            senderId: { not: id },
            isDeleted: false,
            reads: {
              none: { userId: id },
            },
          },
        }),
      ]);

      return {
        conversation,
        lastMessage,
        unreadCount,
      };
    })
  );
}

module.exports = {
  normalizePair,
  areFriends,
  getOrCreateConversation,
  findConversation,
  findConversationById,
  insertMessage,
  insertMediaMessage,
  getMessages,
  findMessageById,
  deleteMessage,
  markRead,
  markConversationRead,
  listConversationsForUser,
};