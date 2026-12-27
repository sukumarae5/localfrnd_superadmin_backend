const express = require("express");
const Joi = require("joi");
const { prisma } = require("../../config/database");
const controller = require("./notification.controller");
const validate = require("../../middleware/validation.middleware");
const { authenticateRJ } = require("../../middleware/rjAuth.middleware");
const { authenticateUser } = require("../../middleware/Userauth.middleware");
const { listQuerySchema } = require("./notifications.validation");

function mount(authMiddleware) {
  const router = express.Router();
  router.use(authMiddleware); // must run before the routes below, not after
  router.get("/", validate(listQuerySchema, "query"), controller.listNotifications);
  router.post("/read", controller.markAllRead);
  router.get("/unread-count", controller.unreadCount);
  return router;
}

// Mounted at /user/notifications
const userNotificationsRouter = mount(authenticateUser);

// Phone registration for push. A token belongs to whoever logged in on that phone last.
const deviceSchema = Joi.object({
  token: Joi.string().max(512).required(),
  platform: Joi.string().valid("android", "ios").required(),
});

userNotificationsRouter.post("/device", validate(deviceSchema), async (req, res, next) => {
  try {
    const { token, platform } = req.body;
    const data = { userId: BigInt(req.user.id), platform };
    await prisma.deviceToken.upsert({ where: { token }, create: { token, ...data }, update: data });
    res.status(200).json({ success: true });
  } catch (err) {
    next(err);
  }
});

userNotificationsRouter.delete("/device", async (req, res, next) => {
  try {
    await prisma.deviceToken.deleteMany({ where: { token: String(req.body?.token || ""), userId: BigInt(req.user.id) } });
    res.status(200).json({ success: true });
  } catch (err) {
    next(err);
  }
});

// Mounted at /rj/notifications
const rjNotificationsRouter = mount(authenticateRJ);

module.exports = { userNotificationsRouter, rjNotificationsRouter };