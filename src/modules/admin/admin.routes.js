const express = require("express");
const controller = require("./admin.controller");
const validate = require("../../middleware/validation.middleware");
const { authenticate, requireRole } = require("../../middleware/auth.middleware");
const { ADMIN_ROLES, HTTP_STATUS } = require("../../constants");
const { prisma } = require("../../config/database");
const asyncHandler = require("../../utils/asyncHandler");
const ApiError = require("../../utils/apiError.util");
const {
  createAdminSchema,
  updateAdminSchema,
  changeOwnPasswordSchema,
  resetAdminPasswordSchema,
} = require("./admin.validation");

const router = express.Router();

// The token lasts a day, so re-check the role in the database. Also stop a
// super admin from removing their own access (so one super admin always remains).
const guardSuperAdmin = asyncHandler(async (req, res, next) => {
  const actor = await prisma.admin.findUnique({ where: { id: req.admin.adminId }, include: { role: true } });
  if (actor?.deletedAt || actor?.status !== "active" || actor.role?.code !== ADMIN_ROLES.SUPER_ADMIN) {
    throw new ApiError(HTTP_STATUS.FORBIDDEN, "You don't have permission to perform this action");
  }
  const changesAccess = req.method === "DELETE" || req.body?.roleCode || req.body?.status;
  if (changesAccess && req.path.split("/")[1] === actor.publicId) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, "You can't change your own access");
  }
  next();
});

router.patch(
  "/me/password",
  authenticate,
  validate(changeOwnPasswordSchema),
  controller.changeOwnPassword
);

router.post(
  "/",
  authenticate,
  requireRole(ADMIN_ROLES.SUPER_ADMIN), guardSuperAdmin,
  validate(createAdminSchema),
  controller.create
);

router.get("/", authenticate, requireRole(ADMIN_ROLES.SUPER_ADMIN), guardSuperAdmin, controller.list);

router.get("/:publicId", authenticate, requireRole(ADMIN_ROLES.SUPER_ADMIN), guardSuperAdmin, controller.getOne);

router.patch(
  "/:publicId",
  authenticate,
  requireRole(ADMIN_ROLES.SUPER_ADMIN), guardSuperAdmin,
  validate(updateAdminSchema),
  controller.update
);

router.patch(
  "/:publicId/password",
  authenticate,
  requireRole(ADMIN_ROLES.SUPER_ADMIN), guardSuperAdmin,
  validate(resetAdminPasswordSchema),
  controller.resetPassword
);

router.delete(
  "/:publicId",
  authenticate,
  requireRole(ADMIN_ROLES.SUPER_ADMIN), guardSuperAdmin,
  controller.deactivate
);

module.exports = router;