const {prisma} = require('../../config/database');

const DAILY_USER_COINS = 10n;
const DAILY_RJ_RINGS = 5n;
const WELCOME_USER_COINS = 10n;
const WELCOME_RJ_RINGS = 5n;

const INDIA_TIME_ZONE = 'Asia/Kolkata';

function getIndiaDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: INDIA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));

  return `${values.year}-${values.month}-${values.day}`;
}

function isDuplicateClaim(error) {
  return error?.code === 'P2002';
}

async function claimDailyRewards(userId) {
  const user = await prisma.user.findUnique({
    where: { id: BigInt(userId) },
    select: {
      id: true,
      fullName: true,
      gender: true,
      avatarUrl: true,
    },
  });

  if (!user) {
    const error = new Error('User not found');
    error.statusCode = 404;
    throw error;
  }

  // Match the profile-completion rule used by the mobile app.
  if (!user.fullName || !user.gender || !user.avatarUrl) {
    return {
      claimed: false,
      reason: 'PROFILE_INCOMPLETE',
      userCoins: 0,
      rjRings: 0,
    };
  }

  const rewardKey = `daily:${getIndiaDateKey()}`;

  // RJ is optional. A male user, or a female user without a linked RJ,
  // receives only the user coin reward.
  const linkedRJ = await prisma.rJ.findUnique({
    where: { userId: BigInt(userId) },
    select: { id: true },
  });

  try {
    return await prisma.$transaction(async tx => {
      // Insert the unique claim before crediting the wallet.
      await tx.userRewardClaim.create({
        data: {
          userId: BigInt(userId),
          rewardKey,
          coins: DAILY_USER_COINS,
        },
      });

      const wallet = await tx.userWallet.findUnique({
        where: { userId: BigInt(userId) },
        select: { isFrozen: true },
      });

      if (wallet?.isFrozen) {
        // Roll back the claim too. A frozen wallet must not consume
        // the user's daily claim.
        const error = new Error('User wallet is frozen');
        error.code = 'WALLET_FROZEN';
        throw error;
      }

      await tx.userWallet.upsert({
        where: { userId: BigInt(userId) },
        create: {
          userId: BigInt(userId),
          coins: DAILY_USER_COINS,
        },
        update: {
          coins: { increment: DAILY_USER_COINS },
        },
      });

      await tx.rewardLedger.create({
        data: {
          actorType: 'user',
          actorId: BigInt(userId),
          rewardKey,
          rewardType: 'daily',
          amount: DAILY_USER_COINS,
          description: 'Daily login reward',
        },
      });

      let rjRings = 0n;

      if (linkedRJ?.id) {
        await tx.rJRewardClaim.create({
          data: {
            rjId: linkedRJ.id,
            rewardKey,
            rings: DAILY_RJ_RINGS,
          },
        });

        await tx.rJWallet.upsert({
          where: { rjId: linkedRJ.id },
          create: {
            rjId: linkedRJ.id,
            ringsBalance: DAILY_RJ_RINGS,
          },
          update: {
            ringsBalance: { increment: DAILY_RJ_RINGS },
          },
        });

        await tx.rewardLedger.create({
          data: {
            actorType: 'rj',
            actorId: linkedRJ.id,
            rewardKey,
            rewardType: 'daily',
            amount: DAILY_RJ_RINGS,
            description: 'Daily linked RJ reward',
          },
        });

        rjRings = DAILY_RJ_RINGS;
      }

      return {
        claimed: true,
        rewardKey,
        userCoins: Number(DAILY_USER_COINS),
        rjRings: Number(rjRings),
      };
    });
  } catch (error) {
    if (isDuplicateClaim(error)) {
      return {
        claimed: false,
        reason: 'ALREADY_CLAIMED_TODAY',
        rewardKey,
        userCoins: 0,
        rjRings: 0,
      };
    }

    throw error;
  }
}

async function awardUserWelcomeReward(tx, userId) {
  const rewardKey = 'welcome';

  await tx.userRewardClaim.create({
    data: {
      userId: BigInt(userId),
      rewardKey,
      coins: WELCOME_USER_COINS,
    },
  });

  const wallet = await tx.userWallet.findUnique({
    where: { userId: BigInt(userId) },
    select: { isFrozen: true },
  });

  if (wallet?.isFrozen) {
    throw new Error('User wallet is frozen; welcome reward was not credited');
  }

  await tx.userWallet.upsert({
    where: { userId: BigInt(userId) },
    create: {
      userId: BigInt(userId),
      coins: WELCOME_USER_COINS,
    },
    update: {
      coins: { increment: WELCOME_USER_COINS },
    },
  });

  await tx.rewardLedger.create({
    data: {
      actorType: 'user',
      actorId: BigInt(userId),
      rewardKey,
      rewardType: 'welcome',
      amount: WELCOME_USER_COINS,
      description: 'First completed user profile reward',
    },
  });
}

async function awardRJWelcomeReward(tx, rjId) {
  const rewardKey = 'welcome';

  await tx.rJRewardClaim.create({
    data: {
      rjId: BigInt(rjId),
      rewardKey,
      rings: WELCOME_RJ_RINGS,
    },
  });

  await tx.rJWallet.upsert({
    where: { rjId: BigInt(rjId) },
    create: {
      rjId: BigInt(rjId),
      ringsBalance: WELCOME_RJ_RINGS,
    },
    update: {
      ringsBalance: { increment: WELCOME_RJ_RINGS },
    },
  });

  await tx.rewardLedger.create({
    data: {
      actorType: 'rj',
      actorId: BigInt(rjId),
      rewardKey,
      rewardType: 'welcome',
      amount: WELCOME_RJ_RINGS,
      description: 'First completed RJ profile rewards',
    },
  });
}

module.exports = {
  claimDailyRewards,
  awardUserWelcomeReward,
  awardRJWelcomeReward,
  getIndiaDateKey,
};