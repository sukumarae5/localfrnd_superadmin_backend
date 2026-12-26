
const express = require("express");
const controller = require("./plans.controller");
const validate = require("../../middleware/validation.middleware");
const {
  authenticate,
  requireRole,
} = require("../../middleware/auth.middleware");
const { verifyAccessToken } = require("../../utils/token.util");
const uploadMemory = require("../../middleware/avatarUpload.middleware");
const { ADMIN_ROLES } = require("../../constants");

const {
  publicIdParam,
  createPlanSchema,
  updatePlanSchema,
  setPlanActiveSchema,
  listPlansQuerySchema,
  refundPurchaseSchema,
  assignSubscriptionSchema,
  listSubscriptionsQuerySchema,
} = require("./plans.validation");

const router = express.Router();

// The list is public (the mobile app uses it), but only admins may see drafts and inactive plans.
function publishedOnlyUnlessAdmin(req, res, next) {
  try {
    const token = (req.headers.authorization || "").split(" ")[1];
    if (token && verifyAccessToken(token)?.adminId) return next();
  } catch (err) {
    // Not an admin token: fall through to the public view.
  }
  Object.defineProperty(req, "query", {
    value: { limit: 100, ...req.query, isActive: true, isDraft: false },
    writable: true,
    enumerable: true,
    configurable: true,
  });
  next();
}

const planAssetUpload = uploadMemory.fields([
  { name: "icon", maxCount: 1 },
  { name: "banner", maxCount: 1 },
]);

// ==========================================
// PUBLIC MOBILE APP APIs
// No admin token required
// ==========================================

// Get active recharge plans
router.get(
  "/",
  publishedOnlyUnlessAdmin,
  validate(listPlansQuerySchema, "query"),
  controller.list
);

// Dashboard
router.get(
  "/dashboard",
  authenticate,
  controller.dashboard
);

// Get one plan
router.get(
  "/:publicId",
  validate(publicIdParam, "params"),
  controller.getOne
);

// Record plan view
router.post(
  "/:publicId/view",
  validate(publicIdParam, "params"),
  controller.recordView
);

// ==========================================
// ADMIN APIs
// Admin authentication required
// ==========================================

// Recharge Plan purchases are handled only by /user/plans/purchase/*
// after Razorpay verification. No direct-credit purchase endpoint here.

// Refund purchase
router.post(
  "/purchases/refund",
  authenticate,
  requireRole(ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ADMIN),
  validate(refundPurchaseSchema),
  controller.refund
);

// Legacy subscription APIs
router.get(
  "/subscriptions/list",
  authenticate,
  validate(listSubscriptionsQuerySchema, "query"),
  controller.listSubscriptions
);

router.post(
  "/subscriptions/assign",
  authenticate,
  requireRole(ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ADMIN),
  validate(assignSubscriptionSchema),
  controller.assign
);

// Create plan
router.post(
  "/",
  authenticate,
  requireRole(ADMIN_ROLES.SUPER_ADMIN),
  planAssetUpload,
  validate(createPlanSchema),
  controller.create
);

// Update plan
router.put(
  "/:publicId",
  authenticate,
  requireRole(ADMIN_ROLES.SUPER_ADMIN),
  validate(publicIdParam, "params"),
  planAssetUpload,
  validate(updatePlanSchema),
  controller.update
);

// Delete plan
router.delete(
  "/:publicId",
  authenticate,
  requireRole(ADMIN_ROLES.SUPER_ADMIN),
  validate(publicIdParam, "params"),
  controller.remove
);

// Activate/deactivate plan
router.patch(
  "/:publicId/status",
  authenticate,
  requireRole(ADMIN_ROLES.SUPER_ADMIN),
  validate(publicIdParam, "params"),
  validate(setPlanActiveSchema),
  controller.setActive
);

// Publish plan
router.post(
  "/:publicId/publish",
  authenticate,
  requireRole(ADMIN_ROLES.SUPER_ADMIN),
  validate(publicIdParam, "params"),
  controller.publish
);

// Duplicate plan
router.post(
  "/:publicId/duplicate",
  authenticate,
  requireRole(ADMIN_ROLES.SUPER_ADMIN),
  validate(publicIdParam, "params"),
  controller.duplicate
);

module.exports = router;
