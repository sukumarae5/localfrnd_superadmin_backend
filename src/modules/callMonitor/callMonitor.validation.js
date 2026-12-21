const Joi = require("joi");

const liveQuerySchema = Joi.object({
  callType: Joi.string().valid("audio", "video").optional(),
  source: Joi.string().valid("regular", "friend").optional(),
  status: Joi.string().valid("ringing", "ongoing").optional(),
});

const friendCallsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).optional(),
  limit: Joi.number().integer().min(1).max(100).optional(),
  userId: Joi.number().integer().positive().optional(),
  status: Joi.string().valid("ringing", "accepted", "rejected", "cancelled", "missed", "ended").optional(),
  callType: Joi.string().valid("audio", "video").optional(),
  dateFrom: Joi.date().iso().optional(),
  dateTo: Joi.date().iso().optional(),
});

const publicIdParamSchema = Joi.object({
  publicId: Joi.string().uuid().required(),
});

module.exports = { liveQuerySchema, friendCallsQuerySchema, publicIdParamSchema };
