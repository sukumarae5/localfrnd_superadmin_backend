const Joi = require("joi");

const trendsQuerySchema = Joi.object({
  days: Joi.number().integer().valid(7, 14, 30, 90).default(7),
});

const topRJsQuerySchema = Joi.object({
  days: Joi.number().integer().valid(7, 14, 30, 90).default(7),
  limit: Joi.number().integer().min(1).max(20).default(5),
});

module.exports = { trendsQuerySchema, topRJsQuerySchema };
