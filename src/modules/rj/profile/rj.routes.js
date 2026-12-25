// src/modules/rj/profile/rj.routes.js
const express = require("express");
const controller = require("./rj.controller");
const validate = require("../../../middleware/validation.middleware");
const { authenticate, requireRole } = require("../../../middleware/auth.middleware");
const { ADMIN_ROLES } = require("../../../constants");
const {
  updateRJSchema,
  updateAccountStatusSchema,
  updatePresenceStatusSchema,
  updateVerificationSchema,
  addNoteSchema,
  listRJsQuerySchema,
} = require("./rj.validation");

const router = express.Router();
const { prisma } = require("../../../config/database");

router.use(authenticate);

// GET /api/rj?page=&limit=&search=&status=&verificationStatus=&tier=&categoryId=&onlineOnly=&sortBy=&sortOrder=
router.get("/", validate(listRJsQuerySchema, "query"), controller.list);

// Rings per RJ for the admin dashboard (must stay above "/:id")
router.get("/rings-summary", async (req, res, next) => {
  try {
    const [wallets, earned, converted] = await Promise.all([
      prisma.rJWallet.findMany({ select: { rjId: true, ringsBalance: true, balance: true } }),
      prisma.rJRingTransaction.groupBy({ by: ["rjId"], where: { rings: { gt: 0 }, conversionId: null }, _sum: { rings: true } }),
      prisma.rJRingConversion.groupBy({ by: ["rjId"], _sum: { ringsConverted: true } }),
    ]);
    const data = {};
    const row = (id) => (data[String(id)] ||= { earned: 0, inWallet: 0, converted: 0, walletAmount: 0 });
    wallets.forEach((w) => Object.assign(row(w.rjId), { inWallet: Number(w.ringsBalance), walletAmount: Number(w.balance) }));
    earned.forEach((e) => (row(e.rjId).earned = Number(e._sum.rings || 0)));
    converted.forEach((c) => (row(c.rjId).converted = Number(c._sum.ringsConverted || 0)));
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

// GET /api/rj/:id
router.get("/:id", controller.getOne);

// PUT /api/rj/:id — update profile fields (bio, categoryIds, commissionRate, tier...)
router.put(
  "/:id",
  requireRole(ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ADMIN),
  validate(updateRJSchema),
  controller.update
);

// PATCH /api/rj/:id/account-status — active/suspend/block (moderation, mandatory reason)
router.patch(
  "/:id/account-status",
  requireRole(ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ADMIN),
  validate(updateAccountStatusSchema),
  controller.updateAccountStatus
);

// PATCH /api/rj/:id/presence-status — online/offline/busy/on_call (admin override)
router.patch(
  "/:id/presence-status",
  requireRole(ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ADMIN),
  validate(updatePresenceStatusSchema),
  controller.updatePresenceStatus
);

// PATCH /api/rj/:id/verification
router.patch(
  "/:id/verification",
  requireRole(ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ADMIN),
  validate(updateVerificationSchema),
  controller.updateVerification
);


// DELETE /api/rj/:id — soft delete, super_admin only
router.delete("/:id", requireRole(ADMIN_ROLES.SUPER_ADMIN), controller.remove);

// Admin notes on an RJ (RJAdminNote model)
router.get("/:id/notes", controller.listNotes);
router.post("/:id/notes", validate(addNoteSchema), controller.addNote);

module.exports = router;