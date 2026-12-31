const { randomUUID } = require("crypto");
// Matches your src/config/database.js, which exports { prisma, connectDB, disconnectDB }
const { prisma } = require("../../config/database");

/**
 * Uses the compound unique constraint `uq_users_mobile` defined on
 * (mobileCountryCode, mobileNumber) in your schema.
 */
const findUserByMobile = (mobileCountryCode, mobileNumber) => {
  return prisma.user.findUnique({
    where: { uq_users_mobile: { mobileCountryCode, mobileNumber } },
  });
};

/**
 * Generates a unique LF- display code, retrying on the rare collision.
 */
const generateUniqueDisplayCode = async () => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = `LF-${Math.floor(10000 + Math.random() * 90000)}`;
    const exists = await prisma.user.findUnique({
      where: { displayCode: candidate },
      select: { id: true },
    });
    if (!exists) return candidate;
  }
  throw new Error("Could not generate a unique display code, please retry");
};


const createUser = async (mobileCountryCode, mobileNumber) => {
  try {
    console.log("Creating user in database...");

    const displayCode = await generateUniqueDisplayCode();

    const user = await prisma.user.create({
      data: {
        mobileCountryCode,
        mobileNumber,
        publicId: randomUUID(),
        displayCode,
        status: "active",
      },
    });

    console.log("User created:", user);

    return user;
  } catch (err) {
    console.error("CREATE USER ERROR");
    console.error(err);
    throw err;
  }
};

const markLogin = (userId) => {
  const now = new Date();
  return prisma.user.update({
    where: { id: userId },
    data: { lastLoginAt: now, lastActiveAt: now },
  });
};

/**
 * Reuses your existing UserSession model (already built for the User
 * Activity screen) to also carry the hashed refresh token for this login,
 * instead of introducing a second, overlapping sessions table.
 * Requires `refreshTokenHash` and `expiresAt` columns — see README diff.
 */
const { logActivity } = require("../activity/activity.logger");

const createUserSession = async (data) => {
  try {
    console.log("Creating session...");

    const session = await prisma.userSession.create({
      data,
    });

    await logActivity({
      userId: session.userId, code: "login", label: "Login",
      ipAddress: session.ipAddress, deviceInfo: session.deviceInfo, location: session.location,
    });

    return session;
  } catch (err) {
    console.error("SESSION ERROR");
    console.error(err);
    throw err;
  }
};

/**
 * Best-effort session close for logout — mirrors the fields already used
 * elsewhere for an ended session (isActive/endedAt). Silently matches zero
 * rows if the token doesn't correspond to an active session (e.g. it was
 * already ended, or the client didn't send one) — logout should never fail
 * because of this.
 */
const findActiveSessionByTokenHash = (refreshTokenHash) => {
  return prisma.userSession.findFirst({
    where: { refreshTokenHash, isActive: true, expiresAt: { gt: new Date() } },
    include: { user: { select: { id: true, status: true, deletedAt: true } } },
  });
};

const touchSession = (id) => {
  return prisma.userSession.update({ where: { id }, data: { lastSeenAt: new Date() } });
};

const endSessionByTokenHash = (userId, refreshTokenHash) => {
  return prisma.userSession.updateMany({
    where: { userId, refreshTokenHash, isActive: true },
    data: { isActive: false, endedAt: new Date() },
  });
};

module.exports = {
  findUserByMobile,
  createUser,
  markLogin,
  createUserSession,
  endSessionByTokenHash,
  findActiveSessionByTokenHash,
  touchSession,
};