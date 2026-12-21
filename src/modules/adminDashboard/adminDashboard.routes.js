// Mounted at /admin/dashboard — any logged-in admin, read-only.
const express = require("express");
const controller = require("./adminDashboard.controller");
const validate = require("../../middleware/validation.middleware");
const { authenticate } = require("../../middleware/auth.middleware");
const { trendsQuerySchema, topRJsQuerySchema } = require("./adminDashboard.validation");

const router = express.Router();
router.use(authenticate);

// What the logged-in admin may see/do — the frontend uses this to hide cards/buttons.
router.get("/permissions", controller.permissions);
router.get("/overview", controller.overview);
router.get("/pending-actions", controller.pending);
router.get("/trends", validate(trendsQuerySchema, "query"), controller.trends);
router.get("/top-rjs", validate(topRJsQuerySchema, "query"), controller.topRJs);

module.exports = router;
