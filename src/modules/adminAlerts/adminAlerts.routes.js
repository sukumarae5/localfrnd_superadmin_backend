// Mounted at /admin/alerts — each admin only ever sees their own alerts.
const express = require("express");
const controller = require("./adminAlerts.controller");
const validate = require("../../middleware/validation.middleware");
const { authenticate } = require("../../middleware/auth.middleware");
const { listQuerySchema, markReadSchema } = require("./adminAlerts.validation");

const router = express.Router();
router.use(authenticate);

router.get("/", validate(listQuerySchema, "query"), controller.list);
router.get("/unread-count", controller.unread);
router.post("/read", validate(markReadSchema), controller.read);

module.exports = router;
