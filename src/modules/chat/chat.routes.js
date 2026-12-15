
const express = require("express");
const controller = require("./chat.controller");
const validate = require("../../middleware/validation.middleware");

const { authenticateRJ } = require("../../middleware/rjAuth.middleware");
const { authenticateUser } = require("../../middleware/Userauth.middleware");

const { uploadChatFile } = require("../../middleware/chatUpload.middleware");

const {
  otherUserIdParamSchema,
  messagesQuerySchema,
  conversationIdParamSchema,
  messageIdParamSchema,
} = require("./chat.validation");

function mount(authMiddleware) {
  const router = express.Router();

  router.use(authMiddleware);

  router.get("/list", controller.listConversations);

  router.get(
    "/messages/:otherUserId",
    validate(otherUserIdParamSchema, "params"),
    validate(messagesQuerySchema, "query"),
    controller.getMessages
  );

  // Upload and create a chat media message.
  router.post(
    "/media/:otherUserId",
    validate(otherUserIdParamSchema, "params"),
    uploadChatFile,
    controller.uploadMedia
  );

  router.post(
    "/read/:conversationId",
    validate(conversationIdParamSchema, "params"),
    controller.markConversationRead
  );

  router.delete(
    "/messages/:messageId",
    validate(messageIdParamSchema, "params"),
    controller.deleteMessage
  );

  return router;
}

const userChatRouter = mount(authenticateUser);
const rjChatRouter = mount(authenticateRJ);

module.exports = {
  userChatRouter,
  rjChatRouter,
};
