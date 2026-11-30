const { HTTP_STATUS } = require("../../constants");
const ApiResponse = require("../../utils/apiresponse.util");
const likeMindedService = require("./likeMinded.service");

const getLikeMinded = async (req, res, next) => {
  try {
    const result = await likeMindedService.getLikeMindedUsers({
      userId: req.user.id,
      gender: req.user.gender,
      limit: req.query.limit,
    });

    return res
      .status(HTTP_STATUS.OK)
      .json(new ApiResponse(HTTP_STATUS.OK, result, "Like-minded users fetched"));
  } catch (error) {
    next(error);
  }
};

module.exports = { getLikeMinded };