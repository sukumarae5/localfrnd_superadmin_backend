
// src/modules/chat/chat.controller.js

const { HTTP_STATUS } = require("../../constants");
const ApiResponse = require("../../utils/apiresponse.util");
const service = require("./chat.service");
const { getIO } = require("../../socket/io");
const { publishChatMessage } = require("../../socket/chat.socket");


async function getMessages(req, res, next) {
  try {
    const result = await service.getMessages(
      req.user.id,
      req.params.otherUserId,
      req.query
    );

    res
      .status(HTTP_STATUS.OK)
      .json(new ApiResponse(HTTP_STATUS.OK, result, "Messages"));
  } catch (err) {
    next(err);
  }
}

async function listConversations(req, res, next) {
  try {
    const result = await service.listConversations(req.user.id);

    res
      .status(HTTP_STATUS.OK)
      .json(new ApiResponse(HTTP_STATUS.OK, result, "Conversations"));
  } catch (err) {
    next(err);
  }
}


async function uploadMedia(req, res, next) {
  try {
    const { otherUserId } = req.params;
    const caption = req.body?.caption || null;

    const result = await service.uploadMediaMessage(
      req.user.id,
      otherUserId,
      req.file,
      req.chatFileCategory,
      caption
    );

    // The database message has already been saved.
    // A socket failure should not turn a successful upload into
    // a failed HTTP response.
    try {
      await publishChatMessage(
        getIO(),
        req.user.id,
        otherUserId,
        result.message
      );
    } catch (socketError) {
      console.error(
        "Chat media socket delivery failed:",
        socketError.message
      );
    }

    res
      .status(HTTP_STATUS.CREATED)
      .json(
        new ApiResponse(
          HTTP_STATUS.CREATED,
          result,
          "Chat media sent successfully"
        )
      );
  } catch (err) {
    next(err);
  }
}


async function markConversationRead(req, res, next) {
  try {
    const result = await service.markConversationRead(
      req.params.conversationId,
      req.user.id
    );

    res
      .status(HTTP_STATUS.OK)
      .json(
        new ApiResponse(
          HTTP_STATUS.OK,
          result,
          "Marked as read"
        )
      );
  } catch (err) {
    next(err);
  }
}

async function deleteMessage(req, res, next) {
  try {
    const result = await service.deleteMessage(
      req.params.messageId,
      req.user.id
    );

    res
      .status(HTTP_STATUS.OK)
      .json(
        new ApiResponse(
          HTTP_STATUS.OK,
          result,
          "Message deleted"
        )
      );
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getMessages,
  listConversations,
  uploadMedia,
  markConversationRead,
  deleteMessage,
};