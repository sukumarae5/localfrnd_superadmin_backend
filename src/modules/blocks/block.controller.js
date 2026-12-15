
const blockService = require("./block.service");

function getTargetUserId(req) {
  const value = req.params.targetUserId;

  if (!/^[1-9]\d*$/.test(value || "")) {
    const error = new Error("Invalid target user ID");
    error.statusCode = 400;
    throw error;
  }

  return value;
}

async function blockUser(req, res, next) {
  try {
    const result = await blockService.blockUser(
      req.user.id,
      getTargetUserId(req)
    );

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "User blocked successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

async function unblockUser(req, res, next) {
  try {
    const result = await blockService.unblockUser(
      req.user.id,
      getTargetUserId(req)
    );

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: result.unblocked
        ? "User unblocked successfully"
        : "User was not blocked",
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

async function listBlockedUsers(req, res, next) {
  try {
    const result = await blockService.listBlockedUsers(req.user.id);

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Blocked users fetched successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  blockUser,
  unblockUser,
  listBlockedUsers,
};
