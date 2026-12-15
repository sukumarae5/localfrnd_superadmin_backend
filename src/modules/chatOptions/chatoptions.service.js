
// src/modules/chatOptions/chatoptions.service.js

const repository = require("./chatoptions.repository");
const blockService = require("../blocks/block.service");
const blockRepository = require("../blocks/block.repository");

const ApiError = require("../../utils/apiError.util");
const { HTTP_STATUS } = require("../../constants");

function createError(message, statusCode = HTTP_STATUS.BAD_REQUEST) {
  return new ApiError(statusCode, message);
}

function validateId(value, fieldName = "ID") {
  const id = String(value || "");

  if (!/^[1-9]\d*$/.test(id)) {
    throw createError(`Invalid ${fieldName}.`);
  }

  return id;
}

function isConversationParticipant(conversation, userId) {
  const currentId = BigInt(userId);

  return (
    conversation.userId1 === currentId ||
    conversation.userId2 === currentId
  );
}

async function getConversationForUser(userId, conversationId) {
  const id = validateId(conversationId, "conversation ID");

  const conversation = await repository.findConversation(id);

  if (!conversation) {
    throw createError(
      "Conversation not found.",
      HTTP_STATUS.NOT_FOUND
    );
  }

  if (!isConversationParticipant(conversation, userId)) {
    throw createError(
      "You are not a participant in this conversation.",
      HTTP_STATUS.FORBIDDEN
    );
  }

  return conversation;
}

// -------------------- BLOCK --------------------

async function blockUser(userId, targetUserId) {
  return blockService.blockUser(
    validateId(userId, "user ID"),
    validateId(targetUserId, "target user ID")
  );
}

async function unblockUser(userId, targetUserId) {
  return blockService.unblockUser(
    validateId(userId, "user ID"),
    validateId(targetUserId, "target user ID")
  );
}

async function getBlockStatus(userId, targetUserId) {
  const actorId = validateId(userId, "user ID");
  const targetId = validateId(targetUserId, "target user ID");

  if (actorId === targetId) {
    throw createError("You cannot check a block status against yourself.");
  }

  const target = await repository.findUserById(targetId);

  if (!target) {
    throw createError(
      "User not found.",
      HTTP_STATUS.NOT_FOUND
    );
  }

  const [blockedByMe, blockedMe] = await Promise.all([
    blockRepository.findBlock(actorId, targetId),
    blockRepository.findBlock(targetId, actorId),
  ]);

  return {
    blockedByMe: Boolean(blockedByMe),
    blockedMe: Boolean(blockedMe),
    blocked: Boolean(blockedByMe || blockedMe),
  };
}

// -------------------- MUTE --------------------

async function muteConversation(userId, conversationId) {
  const actorId = validateId(userId, "user ID");

  await getConversationForUser(actorId, conversationId);

  const mute = await repository.createMute(
    actorId,
    conversationId
  );

  return {
    muted: true,
    conversationId: mute.conversationId.toString(),
    mutedAt: mute.createdAt,
  };
}

async function unmuteConversation(userId, conversationId) {
  const actorId = validateId(userId, "user ID");

  await getConversationForUser(actorId, conversationId);

  const result = await repository.removeMute(
    actorId,
    conversationId
  );

  return {
    muted: false,
    conversationId: String(conversationId),
    unmuted: result.count > 0,
  };
}

async function getMuteStatus(userId, conversationId) {
  const actorId = validateId(userId, "user ID");

  await getConversationForUser(actorId, conversationId);

  const mute = await repository.findMute(
    actorId,
    conversationId
  );

  return {
    conversationId: String(conversationId),
    muted: Boolean(mute),
    mutedAt: mute?.createdAt || null,
  };
}

// -------------------- REPORT --------------------

async function reportUser(userId, targetUserId, payload = {}) {
  const reporterId = validateId(userId, "user ID");
  const reportedId = validateId(targetUserId, "target user ID");

  if (reporterId === reportedId) {
    throw createError("You cannot report yourself.");
  }

  const target = await repository.findUserById(reportedId);

  if (!target) {
    throw createError(
      "Reported user not found.",
      HTTP_STATUS.NOT_FOUND
    );
  }

  const reason = String(payload.reason || "").trim();
  const description = String(
    payload.description || payload.details || ""
  ).trim();

  if (!reason) {
    throw createError("Report reason is required.");
  }

  if (reason.length > 100) {
    throw createError("Report reason cannot exceed 100 characters.");
  }

  if (description.length > 2000) {
    throw createError("Report description cannot exceed 2000 characters.");
  }

  let conversationId = null;
  let messageId = null;

  if (payload.conversationId) {
    const conversation = await getConversationForUser(
      reporterId,
      payload.conversationId
    );

    const targetIsParticipant =
      conversation.userId1 === BigInt(reportedId) ||
      conversation.userId2 === BigInt(reportedId);

    if (!targetIsParticipant) {
      throw createError(
        "The reported user does not belong to this conversation."
      );
    }

    conversationId = String(payload.conversationId);
  }

  if (payload.messageId) {
    const messageIdValue = validateId(
      payload.messageId,
      "message ID"
    );

    const message = await repository.findMessage(messageIdValue);

    if (!message) {
      throw createError(
        "Message not found.",
        HTTP_STATUS.NOT_FOUND
      );
    }

    if (message.senderId !== BigInt(reportedId)) {
      throw createError(
        "You can only report a message sent by the reported user."
      );
    }

    // A message report must belong to a conversation the reporter
    // participates in.
    const messageConversation = await getConversationForUser(
      reporterId,
      message.conversationId.toString()
    );

    const targetIsParticipant =
      messageConversation.userId1 === BigInt(reportedId) ||
      messageConversation.userId2 === BigInt(reportedId);

    if (!targetIsParticipant) {
      throw createError(
        "The reported user does not belong to this conversation."
      );
    }

    if (
      conversationId &&
      BigInt(conversationId) !== message.conversationId
    ) {
      throw createError(
        "The message does not belong to the supplied conversation."
      );
    }

    conversationId = message.conversationId.toString();
    messageId = messageIdValue;
  }

  const report = await repository.createReport({
    reporterId,
    reportedUserId: reportedId,
    conversationId,
    messageId,
    reason,
    description,
  });

  return {
    reportId: report.id.toString(),
    reportedUserId: report.reportedUserId.toString(),
    conversationId: report.conversationId?.toString() || null,
    messageId: report.messageId?.toString() || null,
    reason: report.reason,
    description: report.description,
    status: report.status,
    createdAt: report.createdAt,
  };
}

module.exports = {
  blockUser,
  unblockUser,
  getBlockStatus,
  muteConversation,
  unmuteConversation,
  getMuteStatus,
  reportUser,
};
