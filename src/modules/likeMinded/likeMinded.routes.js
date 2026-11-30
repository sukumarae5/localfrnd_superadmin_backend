const express = require("express");
const Joi = require("joi");
const { authenticateUser } = require("../../middleware/Userauth.middleware");
const validate = require("../../middleware/validation.middleware");
const controller = require("./likeMinded.controller");

const router = express.Router();

const querySchema = Joi.object({
  limit: Joi.number().integer().min(1).max(50).default(10),
});

router.get("/", authenticateUser, validate(querySchema, "query"), controller.getLikeMinded);

module.exports = router;