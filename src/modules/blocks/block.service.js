
// src/modules/blocks/block.service.js

const repository = require("./block.repository");
const ApiError = require("../../utils/apiError.util");
const { HTTP_STATUS } = require("../../constants");

function createError(message, statusCode = HTTP_STATUS.BAD_REQUEST) {
  return new ApiError(statusCode, message);
}

// A block changes whose statuses are visible: tell both clients to refresh.
// Lazy require avoids a circular dependency; failures never affect blocking.
function notifyStatusAvailability(userA, userB) {
  try {
    require("../status/status.service").notifyAvailabilityChanged(userA, userB);
  } catch (err) {
    // best-effort realtime only
  }
}

async function blockUser(blockerId, targetUserId) {
  const actorId = BigInt(blockerId);
  const targetId = BigInt(targetUserId);

  if (actorId === targetId) {
    throw createError(
      "You cannot block yourself.",
      HTTP_STATUS.BAD_REQUEST
    );
  }

  const target = await repository.findUserById(targetId);

  if (!target) {
    throw createError(
      "User not found.",
      HTTP_STATUS.NOT_FOUND
    );
  }

  // Create the block record first so new interactions are rejected.
  const block = await repository.createBlock(actorId, targetId);

  // Lazy require avoids circular dependency:
  // friendCall.service.js imports block.service.js.
  const friendCallService = require("../calls/friendCall/friendCall.service");

  // End active friend calls through the proper settlement flow.
  const endedCalls =
    await friendCallService.endActiveCallsBetweenUsers(
      actorId,
      targetId
    );

  notifyStatusAvailability(actorId, targetId);

  return {
    blocked: true,
    blockedUserId: block.blockedUserId.toString(),
    endedCalls: endedCalls.length,
  };
}

async function unblockUser(blockerId, targetUserId) {
  const result = await repository.removeBlock(
    blockerId,
    targetUserId
  );

  if (result.count > 0) notifyStatusAvailability(blockerId, targetUserId);

  return {
    unblocked: result.count > 0,
  };
}

async function assertUsersNotBlocked(userA, userB) {
  const blocked = await repository.isBlockedEitherWay(
    userA,
    userB
  );

  if (blocked) {
    throw createError(
      "You cannot interact with this user because a block exists.",
      HTTP_STATUS.FORBIDDEN
    );
  }
}

async function listBlockedUsers(userId) {
  const rows = await repository.getBlockedUsers(userId);

  return rows.map((row) => ({
    userId: row.blockedUser.id.toString(),
    publicId: row.blockedUser.publicId,
    displayCode: row.blockedUser.displayCode,
    fullName: row.blockedUser.fullName,
    avatar: row.blockedUser.avatarUrl,
    blockedAt: row.createdAt,
  }));
}

module.exports = {
  blockUser,
  unblockUser,
  assertUsersNotBlocked,
  listBlockedUsers,
};
