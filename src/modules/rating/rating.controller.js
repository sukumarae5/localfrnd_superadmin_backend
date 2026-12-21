// src/modules/rating/rating.controller.js
const ratingService = require("./rating.service");

const submit = async (req, res, next) => {
  try {
    const data = await ratingService.submitRating({
      raterId: req.user.id,
      sessionPublicId: req.body.session_id,
      rating: req.body.rating,
      reviewText: req.body.review_text,
    });

    return res.status(201).json({
      success: true,
      statusCode: 201,
      message: "Rating submitted.",
      data,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { submit };
