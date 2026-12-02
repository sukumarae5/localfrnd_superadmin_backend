
const { randomUUID } = require("crypto");
const { redis } = require("../config/redis");
const {
  REDIS_KEYS,
  SEARCH_TTL_SECONDS,
} = require("../modules/calls/calls.constants");

const MAX_POP_ATTEMPTS = 50;
const LOCK_TTL_SECONDS = 30;
const LOCK_RETRIES = 50;
const LOCK_RETRY_DELAY_MS = 100;

function queueKeyFor(actorType, callType) {
  return actorType === "rj"
    ? REDIS_KEYS.rjQueue(callType)
    : REDIS_KEYS.userQueue(callType);
}

function markerKeyFor(actorType, actorId) {
  return actorType === "rj"
    ? REDIS_KEYS.rjSearching(actorId)
    : REDIS_KEYS.userSearching(actorId);
}

// Serialize matching operations for each call type.
// Both user and RJ searches must use this same lock.
async function withMatchLock(callType, callback) {
  const lockKey = `call:matching:lock:${callType}`;
  const token = randomUUID();

  let acquired = false;

  for (let i = 0; i < LOCK_RETRIES; i++) {
    const result = await redis.set(lockKey, token, {
      nx: true,
      ex: LOCK_TTL_SECONDS,
    });

    if (result === "OK") {
      acquired = true;
      break;
    }

    await new Promise(resolve =>
      setTimeout(resolve, LOCK_RETRY_DELAY_MS)
    );
  }

  if (!acquired) {
    const error = new Error("Call matching is busy. Please retry.");
    error.statusCode = 503;
    throw error;
  }

  try {
    return await callback();
  } finally {
    // Only the process that owns the lock may release it.
    await redis.eval(
      `if redis.call("GET", KEYS[1]) == ARGV[1] then
         return redis.call("DEL", KEYS[1])
       else
         return 0
       end`,
      [lockKey],
      [token]
    );
  }
}

async function enqueueWaiting(actorType, actorId, callType) {
  const id = String(actorId);
  const queueKey = queueKeyFor(actorType, callType);
  const markerKey = markerKeyFor(actorType, actorId);

  // Prevent duplicate queue entries.
  await redis.lrem(queueKey, 0, id);

  // LPUSH + RPOP = FIFO.
  await redis.lpush(queueKey, id);

  await redis.set(markerKey, callType, {
    ex: SEARCH_TTL_SECONDS,
  });
}

async function dequeueWaiting(actorType, callType) {
  const queueKey = queueKeyFor(actorType, callType);

  for (let attempt = 0; attempt < MAX_POP_ATTEMPTS; attempt++) {
    const actorId = await redis.rpop(queueKey);

    if (!actorId) return null;

    const id = String(actorId);
    const markerKey = markerKeyFor(actorType, id);
    const markedType = await redis.get(markerKey);

    if (markedType === callType) {
      await redis.del(markerKey);
      return id;
    }
  }

  return null;
}

async function cancelWaiting(actorType, actorId, callType) {
  const queueKey = queueKeyFor(actorType, callType);
  const markerKey = markerKeyFor(actorType, actorId);

  await redis.lrem(queueKey, 0, String(actorId));
  await redis.del(markerKey);
}

async function isSearching(actorType, actorId) {
  return redis.get(markerKeyFor(actorType, actorId));
}

async function peekWaitingOldestFirst(actorType, callType) {
  const queueKey = queueKeyFor(actorType, callType);
  const members = await redis.lrange(queueKey, 0, -1);

  return members.map(String).reverse();
}

async function claimWaiting(actorType, actorId, callType) {
  const queueKey = queueKeyFor(actorType, callType);
  const markerKey = markerKeyFor(actorType, actorId);

  const markedType = await redis.get(markerKey);

  if (markedType !== callType) return false;

  const removed = await redis.lrem(
    queueKey,
    0,
    String(actorId)
  );

  if (removed === 0) return false;

  await redis.del(markerKey);

  return true;
}

module.exports = {
  enqueueWaiting,
  dequeueWaiting,
  cancelWaiting,
  isSearching,
  peekWaitingOldestFirst,
  claimWaiting,
  withMatchLock,
};
