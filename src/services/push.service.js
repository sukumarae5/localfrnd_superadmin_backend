// Phone push through Firebase. Does nothing until FIREBASE_SERVICE_ACCOUNT is set.
const { prisma } = require("../config/database");

let messaging = null;

function getMessaging() {
  if (messaging) return messaging;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT; // base64 of the service account JSON
  if (!raw) return null;
  try {
    const { initializeApp, cert } = require("firebase-admin/app");
    const app = initializeApp({ credential: cert(JSON.parse(Buffer.from(raw, "base64").toString("utf8"))) });
    messaging = require("firebase-admin/messaging").getMessaging(app);
  } catch (err) {
    console.error("Push disabled, invalid FIREBASE_SERVICE_ACCOUNT:", err.message);
  }
  return messaging;
}

async function findTokens(audience) {
  const rows = await prisma.$queryRaw`
    SELECT d.token FROM device_tokens d JOIN users u ON u.id = d.user_id
    WHERE u.deleted_at IS NULL AND u.status::text = 'active'
      AND (${audience} = 'all'
        OR (${audience} = 'rjs') = (COALESCE(u.gender::text, '') = 'female'))`;
  return rows.map((r) => r.token);
}

async function sendToTokens(tokens, title, body, extra = {}) {
  const fcm = getMessaging();
  if (!fcm) return;
  let sent = 0;
  for (let i = 0; i < tokens.length; i += 500) { // Firebase limit per call
    const batch = tokens.slice(i, i + 500);
    const result = await fcm.sendEachForMulticast({ tokens: batch, notification: { title, body }, ...extra });
    sent += result.successCount;
    const dead = batch.filter((_, n) => result.responses[n].error?.code === "messaging/registration-token-not-registered");
    if (dead.length) await prisma.deviceToken.deleteMany({ where: { token: { in: dead } } });
  }
  console.log(`Push sent to ${sent} of ${tokens.length} devices`);
}

async function sendToAudience(audience, title, body) {
  if (getMessaging()) await sendToTokens(await findTokens(audience), title, body);
}

async function sendToUser(userId, title, body, extra) {
  if (!getMessaging()) return;
  const rows = await prisma.deviceToken.findMany({ where: { userId }, select: { token: true } });
  await sendToTokens(rows.map((r) => r.token), title, body, extra);
}

// A ringing call: delivered at once, and dropped if it can't arrive while the
// phone would still be ringing.
function sendIncomingCall(userId, callerName, callType, sessionId, ringMs) {
  sendToUser(userId, callerName || "Local Frnd", `Incoming ${callType} call`, {
    data: { type: "incoming_call", sessionId: String(sessionId), callType: String(callType) },
    android: { priority: "high", ttl: ringMs, notification: { sound: "default" } },
    apns: {
      headers: { "apns-priority": "10", "apns-expiration": String(Math.floor((Date.now() + ringMs) / 1000)) },
      payload: { aps: { sound: "default" } },
    },
  }).catch((err) => console.error("Call push failed:", err.message));
}

module.exports = { isPushEnabled: () => Boolean(getMessaging()), sendToAudience, sendToUser, sendIncomingCall };
