
// src/modules/blocks/block.repository.js

const { prisma } = require("../../config/database");

async function findUserById(userId) {
  return prisma.user.findUnique({
    where: { id: BigInt(userId) },
    select: { id: true },
  });
}

async function findBlock(blockerId, blockedUserId) {
  return prisma.userBlock.findUnique({
    where: {
      uq_user_block_pair: {
        blockerId: BigInt(blockerId),
        blockedUserId: BigInt(blockedUserId),
      },
    },
  });
}

/**
 * Create the block record only.
 *
 * Friend-call termination is deliberately handled by block.service.js
 * through friendCall.service.js, so accepted calls are settled correctly.
 */
async function createBlock(blockerId, blockedUserId) {
  const blocker = BigInt(blockerId);
  const target = BigInt(blockedUserId);

  return prisma.userBlock.upsert({
    where: {
      uq_user_block_pair: {
        blockerId: blocker,
        blockedUserId: target,
      },
    },
    create: {
      blockerId: blocker,
      blockedUserId: target,
    },
    update: {},
  });
}

async function removeBlock(blockerId, blockedUserId) {
  return prisma.userBlock.deleteMany({
    where: {
      blockerId: BigInt(blockerId),
      blockedUserId: BigInt(blockedUserId),
    },
  });
}

async function isBlockedEitherWay(userA, userB) {
  const block = await prisma.userBlock.findFirst({
    where: {
      OR: [
        {
          blockerId: BigInt(userA),
          blockedUserId: BigInt(userB),
        },
        {
          blockerId: BigInt(userB),
          blockedUserId: BigInt(userA),
        },
      ],
    },
    select: {
      id: true,
    },
  });

  return Boolean(block);
}

async function getBlockedUsers(userId) {
  return prisma.userBlock.findMany({
    where: {
      blockerId: BigInt(userId),
    },
    include: {
      blockedUser: {
        select: {
          id: true,
          publicId: true,
          displayCode: true,
          fullName: true,
          avatarUrl: true,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });
}

module.exports = {
  findUserById,
  findBlock,
  createBlock,
  removeBlock,
  isBlockedEitherWay,
  getBlockedUsers,
};
