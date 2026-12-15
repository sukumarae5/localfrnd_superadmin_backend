
const express = require("express");

const controller = require("./block.controller");

const {
  authenticateUser,
} = require("../../middleware/Userauth.middleware");

const {
  authenticateRJ,
} = require("../../middleware/rjAuth.middleware");

function mount(authMiddleware) {
  const router = express.Router();

  router.use(authMiddleware);

  router.post("/:targetUserId", controller.blockUser);
  router.delete("/:targetUserId", controller.unblockUser);
  router.get("/", controller.listBlockedUsers);

  return router;
}

const userBlocksRouter = mount(authenticateUser);
const rjBlocksRouter = mount(authenticateRJ);

module.exports = {
  userBlocksRouter,
  rjBlocksRouter,
};
