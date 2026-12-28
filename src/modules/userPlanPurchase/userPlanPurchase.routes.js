const express = require("express");
const { authenticateUser } = require("../../middleware/Userauth.middleware");
const controller = require("./userPlanPurchase.controller");
const router = express.Router();

router.use(authenticateUser);
router.post("/purchase/quote", controller.quote);
router.post("/purchase/initiate", controller.initiate);
router.post("/purchase/verify", controller.verify);

module.exports = router;
