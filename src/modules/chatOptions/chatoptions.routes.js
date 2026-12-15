
// src/modules/chatOptions/chatoptions.routes.js

const express = require("express");

const controller = require("./chatoptions.controller");

const {
  authenticateUser,
} = require("../../middleware/Userauth.middleware");

const {
  authenticateRJ,
} = require("../../middleware/rjAuth.middleware");

function mount(authMiddleware) {
  const router = express.Router();

  router.use(authMiddleware);

  // Block options
  router.post("/block/:targetUserId", controller.blockUser);
  router.delete("/block/:targetUserId", controller.unblockUser);
  router.get("/block/:targetUserId", controller.getBlockStatus);

  // Mute options
  router.post("/mute/:conversationId", controller.muteConversation);
  router.delete("/mute/:conversationId", controller.unmuteConversation);
  router.get("/mute/:conversationId", controller.getMuteStatus);

  // Report options
  router.post("/report/:targetUserId", controller.reportUser);

  return router;
}

const userChatOptionsRouter = mount(authenticateUser);
const rjChatOptionsRouter = mount(authenticateRJ);

module.exports = {
  userChatOptionsRouter,
  rjChatOptionsRouter,
};
