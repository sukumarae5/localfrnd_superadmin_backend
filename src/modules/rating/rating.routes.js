// src/modules/rating/rating.routes.js
//
// POST /api/rating/submit   (male users AND female RJ accounts - same app token)
const express = require("express");
const controller = require("./rating.controller");
const validate = require("../../middleware/validation.middleware");
const { authenticateUser } = require("../../middleware/Userauth.middleware");
const { submitRatingSchema } = require("./rating.validation");

const router = express.Router();

router.post(
  "/submit",
  authenticateUser,
  validate(submitRatingSchema),
  controller.submit
);

module.exports = router;
