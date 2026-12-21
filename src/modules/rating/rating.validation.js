// src/modules/rating/rating.validation.js
const Joi = require("joi");

// What the app sends after a call ends:
//   { session_id: "<call public uuid>", rating: 1..5, to_user: "<id>" }
// `to_user` is deliberately NOT validated or used: the app is inconsistent about
// it (user id for some calls, RJ id for others). The person being rated is
// always derived from the call session on the server.
const submitRatingSchema = Joi.object({
  session_id: Joi.string().guid().required(),
  rating: Joi.number().integer().min(1).max(5).required(),
  review_text: Joi.string().trim().max(2000).allow("", null).optional(),
});

module.exports = { submitRatingSchema };
