
// src/modules/calls/friendCall/friendCall.controller.js

const friendCallService = require("./friendCall.service");

const getActorId = (req) => req.user.id;

const getActorType = (req) => {
  return req.rj ? "rj" : "user";
};

const sendSuccess = (res, statusCode, message, data) => {
  return res.status(statusCode).json({
    success: true,
    statusCode,
    message,
    data,
  });
};

const getPagination = (req) => {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);

  const limit = Math.min(
    Math.max(parseInt(req.query.limit, 10) || 20, 1),
    100
  );

  return { page, limit };
};

// Either male user or female RJ can initiate.
const initiateFriendCall = async (req, res, next) => {
  try {
    const { receiverId, callType } = req.body;

    const result = await friendCallService.initiateFriendCall({
      callerId: getActorId(req),
      receiverId,
      callType,
    });

    return sendSuccess(
      res,
      201,
      result.message,
      result
    );
  } catch (error) {
    next(error);
  }
};

// Either male user or female RJ can accept,
// but only the receiver of this particular call.
const acceptFriendCall = async (req, res, next) => {
  try {
    const result = await friendCallService.acceptFriendCall({
      sessionPublicId: req.params.publicId,
      receiverId: getActorId(req),
    });

    return sendSuccess(
      res,
      200,
      result.message,
      result
    );
  } catch (error) {
    next(error);
  }
};

// Either male user or female RJ can reject,
// but only the receiver of this particular call.
const rejectFriendCall = async (req, res, next) => {
  try {
    const result = await friendCallService.rejectFriendCall({
      sessionPublicId: req.params.publicId,
      receiverId: getActorId(req),
    });

    return sendSuccess(
      res,
      200,
      result.message,
      result
    );
  } catch (error) {
    next(error);
  }
};

// Either male user or female RJ can cancel,
// but only the original caller.
const cancelFriendCall = async (req, res, next) => {
  try {
    const result = await friendCallService.cancelFriendCall({
      sessionPublicId: req.params.publicId,
      callerId: getActorId(req),
    });

    return sendSuccess(
      res,
      200,
      result.message,
      result
    );
  } catch (error) {
    next(error);
  }
};

// Either participant can end the call.
const endFriendCall = async (req, res, next) => {
  try {
    const result = await friendCallService.endFriendCall({
      sessionPublicId: req.params.publicId,
      actorId: getActorId(req),
      endReason: req.body?.reason || "completed",
    });

    return sendSuccess(
      res,
      200,
      "Friend call ended successfully.",
      result
    );
  } catch (error) {
    next(error);
  }
};

// Either participant can view their own call details.
const getFriendCallDetails = async (req, res, next) => {
  try {
    const result = await friendCallService.getFriendCallDetails({
      actorId: getActorId(req),
      actorType: getActorType(req),
      rjId: req.rj?.id,
      publicId: req.params.publicId,
    });

    return sendSuccess(
      res,
      200,
      "Friend call details fetched successfully.",
      result
    );
  } catch (error) {
    next(error);
  }
};

// Either participant can view their call history.
const getFriendCallHistory = async (req, res, next) => {
  try {
    const { page, limit } = getPagination(req);

    const result = await friendCallService.getFriendCallHistory({
      actorId: getActorId(req),
      actorType: getActorType(req),
      page,
      limit,
    });

    return sendSuccess(
      res,
      200,
      "Friend call history fetched successfully.",
      result
    );
  } catch (error) {
    next(error);
  }
};

module.exports = {
  initiateFriendCall,
  acceptFriendCall,
  rejectFriendCall,
  cancelFriendCall,
  endFriendCall,
  getFriendCallDetails,
  getFriendCallHistory,
};
