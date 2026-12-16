// src/modules/status/status.controller.js
const { HTTP_STATUS } = require("../../constants");
const ApiResponse = require("../../utils/apiresponse.util");
const service = require("./status.service");

// Same shape as the other modules:
//   { success, statusCode, message, data }
const send = (res, code, data, message) =>
  res.status(code).json(new ApiResponse(code, data, message));

// The acting user is ALWAYS req.user.id (set by authenticateUser from the
// verified token) — never an id taken from the body/query.

async function upload(req, res, next) {
  try {
    const result = await service.createStatus(req.user.id, req.file, req.body);
    send(res, HTTP_STATUS.CREATED, result, "Status posted");
  } catch (err) {
    next(err);
  }
}

async function friends(req, res, next) {
  try {
    send(res, HTTP_STATUS.OK, await service.listFriendsStatuses(req.user.id), "Friends' statuses");
  } catch (err) {
    next(err);
  }
}

async function unseen(req, res, next) {
  try {
    send(res, HTTP_STATUS.OK, await service.listUnseen(req.user.id), "Unseen statuses");
  } catch (err) {
    next(err);
  }
}

async function mine(req, res, next) {
  try {
    send(res, HTTP_STATUS.OK, await service.listMyStatuses(req.user.id), "My statuses");
  } catch (err) {
    next(err);
  }
}

async function byUser(req, res, next) {
  try {
    send(res, HTTP_STATUS.OK, await service.listUserStatuses(req.user.id, req.params.userId), "User statuses");
  } catch (err) {
    next(err);
  }
}

async function getOne(req, res, next) {
  try {
    send(res, HTTP_STATUS.OK, await service.getStatus(req.user.id, req.params.statusId), "Status");
  } catch (err) {
    next(err);
  }
}

async function view(req, res, next) {
  try {
    send(res, HTTP_STATUS.OK, await service.recordView(req.user.id, req.params.statusId), "Status view recorded");
  } catch (err) {
    next(err);
  }
}

async function viewers(req, res, next) {
  try {
    send(
      res,
      HTTP_STATUS.OK,
      await service.listViewers(req.user.id, req.params.statusId, req.query),
      "Status viewers"
    );
  } catch (err) {
    next(err);
  }
}

async function remove(req, res, next) {
  try {
    send(res, HTTP_STATUS.OK, await service.deleteStatus(req.user.id, req.params.statusId), "Status deleted");
  } catch (err) {
    next(err);
  }
}

async function privacy(req, res, next) {
  try {
    send(res, HTTP_STATUS.OK, service.getPrivacy(), "Status privacy");
  } catch (err) {
    next(err);
  }
}

module.exports = { upload, friends, unseen, mine, byUser, getOne, view, viewers, remove, privacy };
