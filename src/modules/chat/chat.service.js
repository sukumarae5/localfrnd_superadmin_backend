// src/modules/chat/chat.service.js

const ApiError = require("../../utils/apiError.util");
const { HTTP_STATUS } = require("../../constants");
const blockService = require("../blocks/block.service");
const repo = require("./chat.repository");
const chatMediaService = require("./chatMedia.service");
const chatPresence = require("../../socket/chatPresence");

const {
  DEFAULT_MESSAGE_PAGE_SIZE,
  MAX_MESSAGE_PAGE_SIZE,
  MAX_MESSAGE_LENGTH,
} = require("./chat.constants");

function serializeUserSummary(user) {
  if (!user) return null;

  return {
    userId: user.id.toString(),
    publicId: user.publicId,
    fullName: user.fullName,
    avatarUrl: user.avatarUrl,
  };
}

function serializeMessage(message, meId) {
  const readByOther = (message.reads || []).some(
    (read) => read.userId !== BigInt(message.senderId),
  );

  return {
    messageId: message.id.toString(),
    conversationId: message.conversationId.toString(),
    senderId: message.senderId.toString(),

    messageType: message.messageType || "text",
    content: message.content,

    mediaUrl: message.mediaUrl || null,
    mediaMimeType: message.mediaMimeType || null,
    mediaName: message.mediaName || null,

    mediaSize:
      message.mediaSize !== null && message.mediaSize !== undefined
        ? message.mediaSize.toString()
        : null,

    mediaFormat: message.mediaFormat || null,
    duration: message.duration ?? null,

    sentAt: message.sentAt,

    isRead: String(message.senderId) === String(meId) ? readByOther : undefined,

    // Only meaningful for the sender's own messages (tick rendering).
    // A message that was read is always delivered.
    delivered:
      String(message.senderId) === String(meId)
        ? Boolean(message.deliveredAt) || readByOther
        : undefined,
  };
}

async function assertFriends(userA, userB) {
  // Blocking takes priority over friendship.
  await blockService.assertUsersNotBlocked(userA, userB);

  const allowed = await repo.areFriends(userA, userB);

  if (!allowed) {
    throw new ApiError(HTTP_STATUS.FORBIDDEN, "You can only chat with friends");
  }
}

async function sendMessage(senderId, receiverId, content) {
  const trimmed = (content || "").trim();

  if (!trimmed) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, "Message content is required");
  }

  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      `Message is too long (max ${MAX_MESSAGE_LENGTH} characters)`,
    );
  }

  await assertFriends(senderId, receiverId);

  const conversation = await repo.getOrCreateConversation(senderId, receiverId);

  const message = await repo.insertMessage(conversation.id, senderId, trimmed);

  return {
    conversationId: conversation.id.toString(),
    message: serializeMessage({ ...message, reads: [] }, senderId),
  };
}

// Converts the upload middleware's category into the Prisma enum.
function getMessageType(category) {
  const types = {
    image: "image",
    video: "video",
    audio: "audio",
    document: "file",
  };

  return types[category] || null;
}

// Upload media and create its chat message in one service operation.
async function uploadMediaMessage(
  senderId,
  receiverId,
  file,
  category,
  caption = null,
) {
  if (!file || !file.buffer) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      "Please select a file to upload",
    );
  }

  const messageType = getMessageType(category);

  if (!messageType) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, "Unsupported chat media type");
  }

  const trimmedCaption = typeof caption === "string" ? caption.trim() : null;

  if (trimmedCaption && trimmedCaption.length > MAX_MESSAGE_LENGTH) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      `Caption is too long (max ${MAX_MESSAGE_LENGTH} characters)`,
    );
  }

  // Verify friendship before storing anything in Cloudinary.
  await assertFriends(senderId, receiverId);

  const conversation = await repo.getOrCreateConversation(senderId, receiverId);

  let uploadedMedia = null;

  try {
    uploadedMedia = await chatMediaService.uploadChatMedia(file, category);

    const message = await repo.insertMediaMessage(
      conversation.id,
      senderId,
      {
        ...uploadedMedia,
        messageType,
      },
      trimmedCaption || null,
    );

    return {
      conversationId: conversation.id.toString(),
      message: serializeMessage({ ...message, reads: [] }, senderId),
    };
  } catch (error) {
    // If upload succeeded but message creation failed, clean up the asset.
    if (uploadedMedia?.mediaPublicId) {
      await chatMediaService.deleteChatMedia(
        uploadedMedia.mediaPublicId,
        uploadedMedia.mediaResourceType,
      );
    }

    throw error;
  }
}

async function getMessages(meId, otherUserId, query) {
  await assertFriends(meId, otherUserId);

  const requestedLimit = Number(query.limit);
  const requestedOffset = Number(query.offset);

  const limit = Math.min(
    requestedLimit || DEFAULT_MESSAGE_PAGE_SIZE,
    MAX_MESSAGE_PAGE_SIZE,
  );

  const offset = requestedOffset || 0;

  const conversation = await repo.getOrCreateConversation(meId, otherUserId);

  const messages = await repo.getMessages(conversation.id, {
    limit,
    offset,
  });

  return {
    conversationId: conversation.id.toString(),
    messages: messages
      .reverse()
      .map((message) => serializeMessage(message, meId)),
  };
}

async function deleteMessage(messageId, userId) {
  const deletedMessage = await repo.deleteMessage(messageId, userId);

  if (!deletedMessage) {
    throw new ApiError(
      HTTP_STATUS.FORBIDDEN,
      "You can only delete your own messages",
    );
  }

  if (deletedMessage.mediaPublicId && deletedMessage.mediaResourceType) {
    await chatMediaService.deleteChatMedia(
      deletedMessage.mediaPublicId,
      deletedMessage.mediaResourceType,
    );
  }

  return { success: true };
}

async function markConversationRead(conversationId, userId) {
  const conversation = await repo.findConversationById(conversationId);

  if (!conversation) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, "Conversation not found");
  }

  const currentUserId = BigInt(userId);

  if (
    conversation.userId1 !== currentUserId &&
    conversation.userId2 !== currentUserId
  ) {
    throw new ApiError(HTTP_STATUS.FORBIDDEN, "Not your conversation");
  }

  const otherUserId =
    conversation.userId1 === currentUserId
      ? conversation.userId2
      : conversation.userId1;

  await blockService.assertUsersNotBlocked(currentUserId, otherUserId);

  const nowRead = await repo.markConversationRead(conversationId, userId);

  return {
    conversationId: String(conversationId),
    otherUserId,
    messageIds: nowRead.map((message) => message.id.toString()),
  };
}

async function markMessageRead(messageId, userId) {
  const message = await repo.findMessageById(messageId);

  if (!message || message.isDeleted) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, "Message not found");
  }

  const currentUserId = BigInt(userId);

  if (
    message.conversation.userId1 !== currentUserId &&
    message.conversation.userId2 !== currentUserId
  ) {
    throw new ApiError(HTTP_STATUS.FORBIDDEN, "Not your conversation");
  }

  if (message.senderId === currentUserId) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      "You cannot mark your own message as read",
    );
  }

  await blockService.assertUsersNotBlocked(currentUserId, message.senderId);

  await repo.markRead(messageId, userId);

  return {
    senderId: message.senderId.toString(),
    conversationId: message.conversationId.toString(),
  };
}

// Receiver's device confirms it received a message (double grey tick).
async function acknowledgeDelivery(messageId, userId) {
  const result = await repo.markDelivered(messageId, userId);

  if (!result) {
    throw new ApiError(HTTP_STATUS.NOT_FOUND, "Message not found");
  }

  return {
    changed: result.changed,
    senderId: result.message.senderId.toString(),
    conversationId: result.message.conversationId.toString(),
  };
}

// Marks everything addressed to this user that is still undelivered as
// delivered (user came back online). Grouped by sender + conversation so the
// caller can emit one update per sender.
async function acknowledgePendingDeliveries(userId) {
  const rows = await repo.markAllDeliveredForUser(userId);
  const groups = new Map();

  rows.forEach((row) => {
    const key = `${row.senderId}:${row.conversationId}`;

    if (!groups.has(key)) {
      groups.set(key, {
        senderId: row.senderId.toString(),
        conversationId: row.conversationId.toString(),
        messageIds: [],
      });
    }

    groups.get(key).messageIds.push(row.id.toString());
  });

  return [...groups.values()];
}

// Authoritative unread count for one conversation, from this user's view.
function getUnreadCount(conversationId, userId) {
  return repo.countUnread(conversationId, userId);
}

async function openConversation(myUserId, otherUserId) {
  await assertFriends(myUserId, otherUserId);

  const conversation = await repo.getOrCreateConversation(
    myUserId,
    otherUserId,
  );

  const result = await markConversationRead(conversation.id, myUserId);

  return {
    conversationId: conversation.id.toString(),
    ...result,
  };
}

async function listConversations(userId) {
  const rows = await repo.listConversationsForUser(userId);

  const currentUserId = BigInt(userId);

  const visibleRows = [];

  for (const row of rows) {
    const otherUserId =
      row.conversation.userId1 === currentUserId
        ? row.conversation.userId2
        : row.conversation.userId1;

    const blocked = await blockService
      .assertUsersNotBlocked(currentUserId, otherUserId)
      .then(() => false)
      .catch((error) => {
        if (error.statusCode === HTTP_STATUS.FORBIDDEN) {
          return true;
        }

        throw error;
      });

    if (!blocked) {
      visibleRows.push(row);
    }
  }

  let presence = {};
  try {
    presence = await chatPresence.statusesFor(
      visibleRows.map(({ conversation }) =>
        conversation.userId1 === currentUserId
          ? conversation.userId2
          : conversation.userId1,
      ),
    );
  } catch (error) {
    console.error("Chat list presence lookup failed:", error.message);
  }

  return visibleRows
    .map(({ conversation, lastMessage, unreadCount }) => {
      const other =
        conversation.userId1 === currentUserId
          ? conversation.user2
          : conversation.user1;

      const status = presence[String(other.id)] || {}; // ➕

      return {
        conversationId: conversation.id.toString(),
        with: {
          // 🔁 was: with: serializeUserSummary(other),
          ...serializeUserSummary(other),
          isOnline: Boolean(status.isOnline),
          lastSeen: status.lastSeen ?? null,
        },
        lastMessage: lastMessage
          ? {
              messageId: lastMessage.id.toString(),
              content: lastMessage.content,
              messageType: lastMessage.messageType || "text",
              mediaUrl: lastMessage.mediaUrl || null,
              mediaName: lastMessage.mediaName || null,
              senderId: lastMessage.senderId.toString(),
              sentAt: lastMessage.sentAt,
            }
          : null,

        unreadCount,
        lastActivityAt: lastMessage?.sentAt || conversation.createdAt,
      };
    })
    .sort((a, b) => new Date(b.lastActivityAt) - new Date(a.lastActivityAt));
}

module.exports = {
  assertFriends,
  sendMessage,
  uploadMediaMessage,
  getMessages,
  deleteMessage,
  markConversationRead,
  markMessageRead,
  acknowledgeDelivery,
  acknowledgePendingDeliveries,
  getUnreadCount,
  openConversation,
  listConversations,
};
