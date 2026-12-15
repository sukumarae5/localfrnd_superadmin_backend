
// src/modules/chatOptions/chatoptions.controller.js

const service = require("./chatoptions.service");

async function blockUser(req, res, next) {
  try {
    const result = await service.blockUser(
      req.user.id,
      req.params.targetUserId
    );

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "User blocked successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

async function unblockUser(req, res, next) {
  try {
    const result = await service.unblockUser(
      req.user.id,
      req.params.targetUserId
    );

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: result.unblocked
        ? "User unblocked successfully."
        : "User was not blocked.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

async function getBlockStatus(req, res, next) {
  try {
    const result = await service.getBlockStatus(
      req.user.id,
      req.params.targetUserId
    );

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Block status fetched successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

async function muteConversation(req, res, next) {
  try {
    const result = await service.muteConversation(
      req.user.id,
      req.params.conversationId
    );

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Conversation muted successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

async function unmuteConversation(req, res, next) {
  try {
    const result = await service.unmuteConversation(
      req.user.id,
      req.params.conversationId
    );

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: result.unmuted
        ? "Conversation unmuted successfully."
        : "Conversation was not muted.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

async function getMuteStatus(req, res, next) {
  try {
    const result = await service.getMuteStatus(
      req.user.id,
      req.params.conversationId
    );

    return res.status(200).json({
      success: true,
      statusCode: 200,
      message: "Mute status fetched successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

async function reportUser(req, res, next) {
  try {
    const result = await service.reportUser(
      req.user.id,
      req.params.targetUserId,
      req.body
    );

    return res.status(201).json({
      success: true,
      statusCode: 201,
      message: "Report submitted successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  blockUser,
  unblockUser,
  getBlockStatus,
  muteConversation,
  unmuteConversation,
  getMuteStatus,
  reportUser,
};
