// src/modules/status/status.repository.js
const { prisma } = require("../../config/database");

// Reuse the existing friendship + block logic (single source of truth).
const friendsRepository = require("../friends/friends.repository");
const blockRepository = require("../blocks/block.repository");

const OWNER_SELECT = {
  id: true,
  publicId: true,
  fullName: true,
  avatarUrl: true,
  displayCode: true,
  status: true,
  deletedAt: true,
};

// Only owners that can still be shown to others.
const ACTIVE_OWNER = { deletedAt: null, status: "active" };

// ---------------------------------------------------------------------------
// Relationship helpers
// ---------------------------------------------------------------------------

async function findAcceptedFriendship(a, b) {
  const friendship = await friendsRepository.findByPair(a, b);
  return friendship && friendship.status === "accepted" ? friendship : null;
}

function isBlockedEitherWay(a, b) {
  return blockRepository.isBlockedEitherWay(a, b);
}

async function listAcceptedFriendIds(userId) {
  const id = BigInt(userId);

  const rows = await prisma.friendship.findMany({
    where: {
      status: "accepted",
      OR: [{ userId1: id }, { userId2: id }],
    },
    select: { userId1: true, userId2: true },
  });

  return rows.map((row) => (row.userId1 === id ? row.userId2 : row.userId1));
}

// Everyone who blocked me or whom I blocked.
async function listBlockedPeerIds(userId) {
  const id = BigInt(userId);

  const rows = await prisma.userBlock.findMany({
    where: { OR: [{ blockerId: id }, { blockedUserId: id }] },
    select: { blockerId: true, blockedUserId: true },
  });

  return new Set(
    rows.map((row) => (row.blockerId === id ? row.blockedUserId : row.blockerId).toString())
  );
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

function createStatus(data) {
  return prisma.status.create({
    data,
    include: { user: { select: OWNER_SELECT }, _count: { select: { views: true } } },
  });
}

function countActiveByUser(userId, now) {
  return prisma.status.count({
    where: { userId: BigInt(userId), expiresAt: { gt: now } },
  });
}

// Active = not expired. Every read path uses this so expired statuses never
// leave the API, even before the cleanup job removes them.
function findActiveByPublicId(publicId, now, viewerId) {
  return prisma.status.findFirst({
    where: { publicId, expiresAt: { gt: now } },
    include: {
      user: { select: OWNER_SELECT },
      _count: { select: { views: true } },
      views: { where: { viewerId: BigInt(viewerId) }, select: { viewedAt: true }, take: 1 },
    },
  });
}

function findAnyByPublicId(publicId) {
  return prisma.status.findUnique({ where: { publicId } });
}

function listActiveByOwners(ownerIds, viewerId, now) {
  if (!ownerIds.length) return Promise.resolve([]);

  return prisma.status.findMany({
    where: {
      userId: { in: ownerIds },
      expiresAt: { gt: now },
      user: ACTIVE_OWNER,
    },
    include: {
      user: { select: OWNER_SELECT },
      views: { where: { viewerId: BigInt(viewerId) }, select: { viewedAt: true }, take: 1 },
    },
    orderBy: { createdAt: "asc" },
  });
}

function listMyActive(userId, now) {
  return prisma.status.findMany({
    where: { userId: BigInt(userId), expiresAt: { gt: now } },
    include: { user: { select: OWNER_SELECT }, _count: { select: { views: true } } },
    orderBy: { createdAt: "asc" },
  });
}

function deleteById(id) {
  return prisma.status.delete({ where: { id } });
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

// INSERT ... ON CONFLICT DO NOTHING via the unique (statusId, viewerId):
// safe under concurrent requests. Returns true only for the FIRST view.
async function insertViewIfAbsent(statusId, viewerId) {
  const result = await prisma.statusView.createMany({
    data: [{ statusId, viewerId: BigInt(viewerId) }],
    skipDuplicates: true,
  });
  return result.count > 0;
}

function countViews(statusId) {
  return prisma.statusView.count({ where: { statusId } });
}

const VIEWER_WHERE = (statusId) => ({
  statusId,
  viewer: { deletedAt: null },
});

async function listViewers(statusId, { limit, offset }) {
  const [rows, total] = await Promise.all([
    prisma.statusView.findMany({
      where: VIEWER_WHERE(statusId),
      include: { viewer: { select: OWNER_SELECT } },
      orderBy: [{ viewedAt: "desc" }, { id: "desc" }],
      take: limit,
      skip: offset,
    }),
    prisma.statusView.count({ where: VIEWER_WHERE(statusId) }),
  ]);

  return { rows, total };
}

// ---------------------------------------------------------------------------
// Expiry cleanup
// ---------------------------------------------------------------------------

function findExpired(now, take) {
  return prisma.status.findMany({
    where: { expiresAt: { lte: now } },
    select: { id: true, mediaPublicId: true, mediaResourceType: true },
    orderBy: { expiresAt: "asc" },
    take,
  });
}

function deleteManyByIds(ids) {
  return prisma.status.deleteMany({ where: { id: { in: ids } } });
}

module.exports = {
  OWNER_SELECT,
  findAcceptedFriendship,
  isBlockedEitherWay,
  listAcceptedFriendIds,
  listBlockedPeerIds,
  createStatus,
  countActiveByUser,
  findActiveByPublicId,
  findAnyByPublicId,
  listActiveByOwners,
  listMyActive,
  deleteById,
  insertViewIfAbsent,
  countViews,
  listViewers,
  findExpired,
  deleteManyByIds,
};
