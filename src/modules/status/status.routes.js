// src/modules/status/status.routes.js
// Mounted at /api/status. Both male users and RJs (female) are "users" with
// friendships, so everything uses authenticateUser (accepts any active user).
const express = require("express");
const controller = require("./status.controller");
const validate = require("../../middleware/validation.middleware");
const { authenticateUser } = require("../../middleware/Userauth.middleware");
const { uploadStatusFile } = require("../../middleware/statusUpload.middleware");
const {
  uploadBodySchema,
  statusIdParamSchema,
  userIdParamSchema,
  viewersQuerySchema,
} = require("./status.validation");

const router = express.Router();

router.use(authenticateUser);

router.post("/upload", uploadStatusFile, validate(uploadBodySchema), controller.upload);

// Static paths first, then the :statusId routes.
router.get("/privacy", controller.privacy);
router.get("/friends", controller.friends);
router.get("/unseen", controller.unseen);
router.get("/my", controller.mine);
router.get("/user/:userId", validate(userIdParamSchema, "params"), controller.byUser);

router.get("/:statusId", validate(statusIdParamSchema, "params"), controller.getOne);
router.post("/:statusId/view", validate(statusIdParamSchema, "params"), controller.view);
router.get(
  "/:statusId/viewers",
  validate(statusIdParamSchema, "params"),
  validate(viewersQuerySchema, "query"),
  controller.viewers
);
router.delete("/:statusId", validate(statusIdParamSchema, "params"), controller.remove);

module.exports = router;
