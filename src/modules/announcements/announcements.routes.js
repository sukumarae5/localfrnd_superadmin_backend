// Admin announcements. Sending writes one in-app notification per recipient.
const express = require("express");
const Joi = require("joi");
const { authenticate, requireRole } = require("../../middleware/auth.middleware");
const push = require("../../services/push.service");
const validate = require("../../middleware/validation.middleware");
const { prisma } = require("../../config/database");
const ApiResponse = require("../../utils/apiresponse.util");
const ApiError = require("../../utils/apiError.util");
const { HTTP_STATUS, ADMIN_ROLES } = require("../../constants");

const router = express.Router();
router.use(authenticate, requireRole(ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ADMIN));

const schema = Joi.object({
  title: Joi.string().trim().min(2).max(60).required(),
  body: Joi.string().trim().min(2).max(190).required(),
  audience: Joi.string().valid("users", "rjs", "all").required(),
  category: Joi.string().valid("Promotion", "System", "Feature", "General").default("General"),
  priority: Joi.string().valid("High", "Medium", "Normal").default("Normal"),
  push: Joi.boolean().default(false),
});

const serialize = (a) => ({ ...a, id: a.id.toString(), createdById: a.createdById.toString() });
const send = (res, status, data, message) => res.status(status).json(new ApiResponse(status, data, message));

router.get("/", async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));
    const monthAgo = new Date(Date.now() - 30 * 86400000);
    const [rows, total, recent, sent] = await Promise.all([
      prisma.announcement.findMany({ orderBy: { createdAt: "desc" }, skip: (page - 1) * limit, take: limit }),
      prisma.announcement.count(),
      prisma.announcement.count({ where: { createdAt: { gte: monthAgo } } }),
      prisma.announcement.aggregate({ _sum: { recipients: true } }),
    ]);
    send(res, HTTP_STATUS.OK, {
      announcements: rows.map(serialize),
      pagination: { page, limit, total },
      stats: { total, last30Days: recent, delivered: sent._sum.recipients || 0 },
    }, "Announcements fetched");
  } catch (err) {
    next(err);
  }
});

router.post("/", validate(schema), async (req, res, next) => {
  try {
    const { push: withPush, ...fields } = req.body;
    const { title, body, audience } = fields;
    // Guards against a double click sending everything twice.
    const repeat = await prisma.announcement.findFirst({
      where: { title, body, audience, createdAt: { gte: new Date(Date.now() - 60000) } },
    });
    if (repeat) throw new ApiError(409, "This announcement was just sent");

    const message = `${title}: ${body}`;
    const result = await prisma.$transaction(async (tx) => {
      const row = await tx.announcement.create({ data: { ...fields, createdById: BigInt(req.admin.adminId) } });
      const recipients = await tx.$executeRaw`
        INSERT INTO user_notifications (sender_id, receiver_id, type, message)
        SELECT NULL, u.id, 'announcement'::social_notification_type, ${message}
        FROM users u
        WHERE u.deleted_at IS NULL AND u.status::text = 'active'
          AND (${audience} = 'all'
            OR (${audience} = 'rjs') = (COALESCE(u.gender::text, '') = 'female'))`;
      return tx.announcement.update({ where: { id: row.id }, data: { recipients } });
    }, { timeout: 30000 });
    let pushStatus = "not_requested";
    if (withPush) {
      pushStatus = push.isPushEnabled() ? "sending" : "not_configured";
      // Runs after the reply, so a slow Firebase call cannot time out the dashboard.
      push.sendToAudience(audience, title, body).catch((err) => console.error("Push failed:", err.message));
    }
    send(res, HTTP_STATUS.CREATED, { ...serialize(result), pushStatus }, "Announcement sent");
  } catch (err) {
    next(err);
  }
});

module.exports = router;
