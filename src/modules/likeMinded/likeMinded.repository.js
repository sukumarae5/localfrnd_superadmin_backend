const { prisma } = require("../../config/database");

const MAX_CANDIDATES = 500;

const getUserInterestIds = async (tx, userId) => {
  const rows = await tx.userInterest.findMany({
    where: { userId: BigInt(userId) },
    select: { interestCategoryId: true },
  });
  return rows.map((row) => row.interestCategoryId);
};

const getRjInterestIds = async (tx, rjId) => {
  const rows = await tx.rJInterest.findMany({
    where: { rjId: BigInt(rjId) },
    select: { interestCategoryId: true },
  });
  return rows.map((row) => row.interestCategoryId);
};

const getLifestyleIds = async (tx, userId) => {
  const rows = await tx.userLifestyle.findMany({
    where: {
      userId: BigInt(userId),
      lifestyle: {
        deletedAt: null,
        status: "active",
        category: { deletedAt: null, status: "active" },
      },
    },
    select: { lifestyleId: true },
  });
  return rows.map((row) => row.lifestyleId);
};

const getViewerPreferences = async ({ userId, rjId = null }) => {
  return prisma.$transaction(async (tx) => {
    const [userInterestIds, rjInterestIds, lifestyleIds] = await Promise.all([
      getUserInterestIds(tx, userId),
      rjId ? getRjInterestIds(tx, rjId) : Promise.resolve([]),
      getLifestyleIds(tx, userId),
    ]);

    return {
      interestIds: [...new Set([...userInterestIds, ...rjInterestIds])],
      lifestyleIds: [...new Set(lifestyleIds)],
    };
  });
};

const findMatchingRjs = async ({ interestIds, lifestyleIds }) => {
  const OR = [];
  if (interestIds.length) {
    OR.push({ interests: { some: { interestCategoryId: { in: interestIds } } } });
  }
  if (lifestyleIds.length) {
    OR.push({
      user: {
        userLifestyles: {
          some: {
            lifestyleId: { in: lifestyleIds },
            lifestyle: {
              deletedAt: null,
              status: "active",
              category: { deletedAt: null, status: "active" },
            },
          },
        },
      },
    });
  }
  if (!OR.length) return [];

  return prisma.rJ.findMany({
    where: {
      deletedAt: null,
      verificationStatus: "verified",
      user: {
        deletedAt: null,
        status: "active",
        gender: "female",
      },
      OR,
    },
    take: MAX_CANDIDATES,
    select: {
      id: true,
      publicId: true,
      displayCode: true,
      status: true,
      interests: {
        where: {
          interestCategory: { deletedAt: null, status: "active" },
        },
        select: {
          interestCategory: { select: { id: true, name: true } },
        },
      },
      user: {
        select: {
          id: true,
          publicId: true,
          fullName: true,
          avatarUrl: true,
          bio: true,
          userLifestyles: {
            where: {
              lifestyle: {
                deletedAt: null,
                status: "active",
                category: { deletedAt: null, status: "active" },
              },
            },
            select: {
              lifestyle: { select: { id: true, name: true } },
            },
          },
        },
      },
    },
  });
};

const findMatchingMaleUsers = async ({ interestIds, lifestyleIds }) => {
  const OR = [];
  if (interestIds.length) {
    OR.push({ interests: { some: { interestCategoryId: { in: interestIds } } } });
  }
  if (lifestyleIds.length) {
    OR.push({
      userLifestyles: {
        some: {
          lifestyleId: { in: lifestyleIds },
          lifestyle: {
            deletedAt: null,
            status: "active",
            category: { deletedAt: null, status: "active" },
          },
        },
      },
    });
  }
  if (!OR.length) return [];

  return prisma.user.findMany({
    where: {
      deletedAt: null,
      status: "active",
      gender: "male",
      OR,
    },
    take: MAX_CANDIDATES,
    select: {
      id: true,
      publicId: true,
      displayCode: true,
      fullName: true,
      avatarUrl: true,
      bio: true,
      interests: {
        where: {
          interestCategory: { deletedAt: null, status: "active" },
        },
        select: {
          interestCategory: { select: { id: true, name: true } },
        },
      },
      userLifestyles: {
        where: {
          lifestyle: {
            deletedAt: null,
            status: "active",
            category: { deletedAt: null, status: "active" },
          },
        },
        select: {
          lifestyle: { select: { id: true, name: true } },
        },
      },
    },
  });
};

module.exports = {
  getViewerPreferences,
  findMatchingRjs,
  findMatchingMaleUsers,
};