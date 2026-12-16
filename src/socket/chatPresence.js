const { prisma } = require("../config/database");
const presenceService = require("./presence.service");

const roomFor = (userId) => `chatpresence:${userId}`;

async function friendIdsAmong(me, ids) {
  const wanted = new Set(ids.map(String));
  if (wanted.size === 0) return [];

  const myId = BigInt(me);
  const rows = await prisma.friendship.findMany({
    where: {
      status: "accepted",
      OR: [{ userId1: myId }, { userId2: myId }],
    },
    select: { userId1: true, userId2: true },
  });

  return rows
    .map((r) => String(r.userId1 === myId ? r.userId2 : r.userId1))
    .filter((id) => wanted.has(id));
}

async function statusesFor(userIds) {
  const ids = [...new Set(userIds.map(String))].map((x) => BigInt(x));
  if (ids.length === 0) return {};

  const [users, rjs] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, lastActiveAt: true },
    }),
    prisma.rJ.findMany({
      where: { userId: { in: ids }, deletedAt: null },
      select: { id: true, userId: true, lastActiveAt: true },
    }),
  ]);

  const rjByUser = new Map(rjs.map((r) => [String(r.userId), r]));
  const result = {};

  await Promise.all(
    users.map(async (u) => {
      const rj = rjByUser.get(String(u.id));
      // RJ accounts (your female users) are online as rj:<rjId>, not user:<id>
      const online = rj
        ? await presenceService.isOnline("rj", String(rj.id))
        : await presenceService.isOnline("user", String(u.id));

      const seen = [u.lastActiveAt, rj?.lastActiveAt]
        .filter(Boolean)
        .sort((a, b) => b - a)[0];

      result[String(u.id)] = {
        isOnline: Boolean(online),
        lastSeen: online ? null : seen ? seen.toISOString() : null,
      };
    })
  );

  return result;
}

async function notifyPresenceChange(io, type, id, status) {
  if (!io || (type !== "user" && type !== "rj")) return;

  let userId = String(id);

  if (type === "rj") {
    const rj = await prisma.rJ.findUnique({
      where: { id: BigInt(id) },
      select: { userId: true },
    });
    if (!rj) return;
    userId = String(rj.userId);
  }

  const online = status === "online";

  io.to(roomFor(userId)).emit("chat_presence_update", {
    userId,
    isOnline: online,
    lastSeen: online ? null : new Date().toISOString(),
  });
}

module.exports = { roomFor, friendIdsAmong, statusesFor, notifyPresenceChange };
