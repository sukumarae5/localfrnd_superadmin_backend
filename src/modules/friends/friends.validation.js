
const Joi = require("joi");

const BIGINT_ID = Joi.string()
  .pattern(/^[1-9]\d*$/)
  .required();

const sendRequestSchema = Joi.object({
  toUserId: BIGINT_ID,
});

const requestPublicIdSchema = Joi.object({
  requestPublicId: Joi.string().uuid().required(),
});

const otherUserIdParamSchema = Joi.object({
  otherUserId: BIGINT_ID,
});

const unfriendSchema = Joi.object({
  otherUserId: BIGINT_ID,
});

const listQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).optional(),
  limit: Joi.number().integer().min(1).max(100).optional(),
});

module.exports = {
  sendRequestSchema,
  requestPublicIdSchema,
  otherUserIdParamSchema,
  unfriendSchema,
  listQuerySchema,
};
