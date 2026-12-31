// ASSUMPTION: this is the same Upstash Redis REST client instance you already
// use for the login rate limiter. Adjust the import path if different.
const {redis} = require("../../config/redis");
const { generateOtp } = require("../../utils/otp");
const ApiError = require("../../utils/apiError.util");
const { signUserAccessToken, generateUserRefreshToken } = require("../../utils/userAuthToken.util");
const { hashToken } = require("../../utils/token.util");
const { HTTP_STATUS } = require("../../constants");
const { resolveActorType } = require("../../utils/resolveActorType.util");
const presenceService = require("../../socket/presence.service");
const repository = require("./userAuth.repository");
const { isAccountBlocked } = require("../../utils/userStatus.util");

const OTP_LENGTH = 6;
const OTP_TTL_SECONDS = 10 * 60; // 10 minutes
const RESEND_COOLDOWN_SECONDS = 60; // 1 minute between sends
const MAX_VERIFY_ATTEMPTS = 5;
const MAX_SENDS_PER_HOUR = 5;
const BLOCKED_MESSAGE = "Your account has been blocked. Please contact support.";

// mobileCountryCode + mobileNumber together form the identity for OTP purposes,
// matching the `uq_users_mobile` compound unique constraint on User.
const identity = (mobileCountryCode, mobileNumber) => `${mobileCountryCode}${mobileNumber}`;

const keys = {
  otp: (id) => `otp:${id}`,
  cooldown: (id) => `otp:cooldown:${id}`,
  attempts: (id) => `otp:attempts:${id}`,
  sends: (id) => `otp:sends:${id}`,
};

/**
 * Generates and "sends" an OTP. For now this logs the OTP to the console
 * instead of calling Twilio — swap the console.log for an actual SMS send
 * once that's wired up, the rest of the flow won't change.
 */
const sendOtp = async (mobileCountryCode, mobileNumber) => {
  const id = identity(mobileCountryCode, mobileNumber);

  const onCooldown = await redis.get(keys.cooldown(id));
  if (onCooldown) {
    const ttl = await redis.ttl(keys.cooldown(id));
    throw new ApiError(
      HTTP_STATUS.TOO_MANY_REQUESTS,
      `Please wait ${ttl}s before requesting another OTP`
    );
  }

  // Caps how many fresh codes (and so fresh sets of guesses) one number gets.
  const sends = await redis.incr(keys.sends(id));
  if (sends === 1) await redis.expire(keys.sends(id), 60 * 60);
  if (sends > MAX_SENDS_PER_HOUR) {
    throw new ApiError(HTTP_STATUS.TOO_MANY_REQUESTS, "Too many OTP requests. Please try again in an hour.");
  }

  const otp = generateOtp(OTP_LENGTH);

  // Upstash REST client syntax: redis.set(key, value, { ex: seconds })
  await redis.set(keys.otp(id), otp, { ex: OTP_TTL_SECONDS });
  await redis.set(keys.cooldown(id), "1", { ex: RESEND_COOLDOWN_SECONDS });
  await redis.del(keys.attempts(id));

  // TODO: replace with Twilio SMS send. Gate this log behind
  // NODE_ENV !== 'production' once Twilio is wired in.
  // eslint-disable-next-line no-console
  // TODO: send the OTP by SMS here. Until then it is only readable in the log:
  // always outside production, and in production only when LOG_OTP=true.
  if (process.env.NODE_ENV !== "production" || process.env.LOG_OTP === "true") {
    console.log(`[OTP] mobile=${id} otp=${otp} expiresIn=${OTP_TTL_SECONDS}s`);
  }

  return { mobileCountryCode, mobileNumber, expiresInSeconds: OTP_TTL_SECONDS };
};

/**
 * Pulls basic device/platform info from request headers. Native mobile apps
 * typically send custom headers rather than a browser user-agent — ADJUST
 * these header names (`x-platform`, `x-device-os`, `x-device-model`) to
 * whatever your actual mobile app sends. Falls back to user-agent parsing
 * only for the raw deviceInfo string.
 */
const extractDeviceMeta = (req) => ({
  deviceInfo: req.headers["x-device-model"] || req.headers["user-agent"] || null,
  platform: req.headers["x-platform"] || null, // e.g. "Mobile App"
  os: req.headers["x-device-os"] || null, // e.g. "iOS 17"
  ipAddress: req.ip,
  location: null, // populate via IP geolocation later if needed
});

/**
 * Verifies the OTP and either registers a new user or logs in an existing
 * one, issuing an access + refresh token pair either way.
 */
const verifyOtp = async (mobileCountryCode, mobileNumber, submittedOtp, deviceMeta = {}) => {
  const id = identity(mobileCountryCode, mobileNumber);
  const storedOtp = await redis.get(keys.otp(id));

  if (!storedOtp) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, "OTP expired or not requested.");
  }

  // Counted before comparing, so parallel guesses can't slip past the limit.
  const attempts = await redis.incr(keys.attempts(id));
  if (attempts === 1) await redis.expire(keys.attempts(id), OTP_TTL_SECONDS);
  if (attempts > MAX_VERIFY_ATTEMPTS) {
    await redis.del(keys.otp(id));
    throw new ApiError(HTTP_STATUS.TOO_MANY_REQUESTS, "Too many incorrect attempts. Please request a new OTP.");
  }

  if (String(storedOtp) !== String(submittedOtp)) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, "Incorrect OTP");
  }

  await redis.del(keys.otp(id));
  await redis.del(keys.attempts(id));
  await redis.del(keys.cooldown(id));

  let user = await repository.findUserByMobile(mobileCountryCode, mobileNumber);
  let isNewUser = false;

  if (!user) {
    user = await repository.createUser(mobileCountryCode, mobileNumber);
    isNewUser = true;
  } else {
    if (isAccountBlocked(user)) throw new ApiError(HTTP_STATUS.FORBIDDEN, BLOCKED_MESSAGE);
    user = await repository.markLogin(user.id);
  }

  const accessToken = signUserAccessToken(user);
  const { rawToken: refreshToken, tokenHash, expiresAt } = generateUserRefreshToken();

  await repository.createUserSession({
    userId: user.id,
    refreshTokenHash: tokenHash,
    expiresAt,
    deviceInfo: deviceMeta.deviceInfo,
    platform: deviceMeta.platform,
    os: deviceMeta.os,
    ipAddress: deviceMeta.ipAddress,
    location: deviceMeta.location,
  });

  try {
    const actor = await resolveActorType(user.id);
    const presenceId = actor.type === "rj" ? actor.rjId : String(user.id);
    await presenceService.forceOnline(actor.type, presenceId);
  } catch (presenceErr) {
    console.error("PRESENCE forceOnline ERROR (login still succeeds):", presenceErr.message);
  }

  return { user, isNewUser, accessToken, refreshToken };
};

// New access token for a session that is still active. The refresh token itself
// is not rotated and still expires 30 days after sign-in.
const refresh = async (refreshToken) => {
  const session = await repository.findActiveSessionByTokenHash(hashToken(refreshToken));

  if (!session || session.user.deletedAt) {
    throw new ApiError(HTTP_STATUS.UNAUTHORIZED, "Session expired. Please log in again.");
  }
  if (isAccountBlocked(session.user)) {
    throw new ApiError(HTTP_STATUS.FORBIDDEN, BLOCKED_MESSAGE);
  }

  await repository.touchSession(session.id);
  return { accessToken: signUserAccessToken(session.user) };
};

const logout = async (userId, refreshToken) => {
  if (refreshToken) {
    try {
      await repository.endSessionByTokenHash(BigInt(userId), hashToken(refreshToken));
    } catch (err) {
      console.error("LOGOUT session-end ERROR (logout still proceeds):", err.message);
    }
  }

  const actor = await resolveActorType(userId);
  const presenceId = actor.type === "rj" ? actor.rjId : String(userId);
  await presenceService.forceOffline(actor.type, presenceId, "logged_out");

  return { loggedOut: true };
};

module.exports = { sendOtp, verifyOtp, refresh, extractDeviceMeta, logout };
