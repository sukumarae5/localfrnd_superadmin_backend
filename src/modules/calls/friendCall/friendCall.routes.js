
// src/modules/calls/friendCall/friendCall.routes.js

const express = require("express");

const controller = require("./friendCall.controller");

const {
  authenticateUser,
} = require("../../../middleware/Userauth.middleware");

const {
  authenticateRJ,
} = require("../../../middleware/rjAuth.middleware");

const router = express.Router();

/*
|--------------------------------------------------------------------------
| MALE USER ROUTES
|--------------------------------------------------------------------------
*/

router.post(
  "/user",
  authenticateUser,
  controller.initiateFriendCall
);

router.post(
  "/user/:publicId/accept",
  authenticateUser,
  controller.acceptFriendCall
);

router.post(
  "/user/:publicId/reject",
  authenticateUser,
  controller.rejectFriendCall
);

router.post(
  "/user/:publicId/cancel",
  authenticateUser,
  controller.cancelFriendCall
);

router.post(
  "/user/:publicId/end",
  authenticateUser,
  controller.endFriendCall
);

router.get(
  "/user/history",
  authenticateUser,
  controller.getFriendCallHistory
);

router.get(
  "/user/:publicId",
  authenticateUser,
  controller.getFriendCallDetails
);

/*
|--------------------------------------------------------------------------
| FEMALE RJ ROUTES
|--------------------------------------------------------------------------
*/

router.post(
  "/rj",
  authenticateRJ,
  controller.initiateFriendCall
);

router.post(
  "/rj/:publicId/accept",
  authenticateRJ,
  controller.acceptFriendCall
);

router.post(
  "/rj/:publicId/reject",
  authenticateRJ,
  controller.rejectFriendCall
);

router.post(
  "/rj/:publicId/cancel",
  authenticateRJ,
  controller.cancelFriendCall
);

router.post(
  "/rj/:publicId/end",
  authenticateRJ,
  controller.endFriendCall
);

router.get(
  "/rj/history",
  authenticateRJ,
  controller.getFriendCallHistory
);

router.get(
  "/rj/:publicId",
  authenticateRJ,
  controller.getFriendCallDetails
);

module.exports = router;
