// Mounted at /admin/call-monitor — ADMIN-only, read-only.
const express = require("express");
const controller = require("./callMonitor.controller");
const validate = require("../../middleware/validation.middleware");
const { authenticate, requireRole } = require("../../middleware/auth.middleware");
const { ADMIN_ROLES } = require("../../constants");
const { liveQuerySchema, friendCallsQuerySchema, publicIdParamSchema } = require("./callMonitor.validation");

const router = express.Router();
router.use(authenticate);

router.get("/live", validate(liveQuerySchema, "query"), controller.live);
router.get("/summary", controller.summary);
router.get("/friend-calls", validate(friendCallsQuerySchema, "query"), controller.friendCalls);
router.get("/friend-calls/:publicId", validate(publicIdParamSchema, "params"), controller.friendCallDetail);

// Force-end any live call (friend or regular). super_admin / admin only.
router.post(
  "/calls/:publicId/force-end",
  requireRole(ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ADMIN),
  validate(publicIdParamSchema, "params"),
  controller.forceEnd
);

module.exports = router;
