// src/modules/status/status.validation.js
const Joi = require("joi");
const {
  STATUS_TYPES,
  MAX_CAPTION_LENGTH,
  MAX_TEXT_LENGTH,
  DEFAULT_VIEWERS_PAGE_SIZE,
  MAX_VIEWERS_PAGE_SIZE,
} = require("./status.constants");

// multipart text fields arrive as strings. File-dependent rules (type vs file,
// size, duration) are enforced in status.service.js.
const uploadBodySchema = Joi.object({
  type: Joi.string()
    .uppercase()
    .valid(...STATUS_TYPES)
    .optional(),
  caption: Joi.string().trim().max(MAX_CAPTION_LENGTH).allow("").optional(),
  textContent: Joi.string().trim().max(MAX_TEXT_LENGTH).allow("").optional(),
  backgroundColor: Joi.string()
    .pattern(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/)
    .messages({ "string.pattern.base": "backgroundColor must be a hex colour like #RRGGBB" })
    .optional(),
});

const statusIdParamSchema = Joi.object({
  statusId: Joi.string().guid({ version: ["uuidv4", "uuidv5", "uuidv1"] }).required(),
});

const userIdParamSchema = Joi.object({
  userId: Joi.string().pattern(/^\d{1,19}$/).required(),
});

const viewersQuerySchema = Joi.object({
  limit: Joi.number().integer().min(1).max(MAX_VIEWERS_PAGE_SIZE).default(DEFAULT_VIEWERS_PAGE_SIZE),
  offset: Joi.number().integer().min(0).default(0),
});

module.exports = {
  uploadBodySchema,
  statusIdParamSchema,
  userIdParamSchema,
  viewersQuerySchema,
};
