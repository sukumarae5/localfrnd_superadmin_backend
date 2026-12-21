const Joi = require("joi");

const listQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  unreadOnly: Joi.boolean().default(false),
});

// no ids = mark ALL of my unread alerts as read
const markReadSchema = Joi.object({
  ids: Joi.array().items(Joi.number().integer().positive()).max(200).optional(),
});

module.exports = { listQuerySchema, markReadSchema };
