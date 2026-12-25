const { prisma } = require("../../config/database");

// Records an event. It never throws, so it cannot break login or other flows.
async function logActivity({ userId, code, label, ipAddress, deviceInfo, location, riskLevel = "low", metadata = {} }) {
  try {
    const type = await prisma.activityType.upsert({ where: { code }, update: {}, create: { code, label } });
    await prisma.userActivityLog.create({
      data: { userId: BigInt(userId), activityTypeId: type.id, ipAddress, deviceInfo, location, riskLevel, metadata },
    });
  } catch (error) {
    console.error("ACTIVITY LOG ERROR:", error.message);
  }
}

module.exports = { logActivity };