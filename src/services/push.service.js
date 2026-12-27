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
        OR (${audience} = 'rjs') = EXISTS (SELECT 1 FROM rjs r WHERE r.user_id = u.id))`;
  return rows.map((r) => r.token);
}

async function sendToAudience(audience, title, body) {
  const fcm = getMessaging();
  if (!fcm) return;
  const tokens = await findTokens(audience);
  let sent = 0;
  for (let i = 0; i < tokens.length; i += 500) { // Firebase limit per call
    const batch = tokens.slice(i, i + 500);
    const result = await fcm.sendEachForMulticast({ tokens: batch, notification: { title, body } });
    sent += result.successCount;
    const dead = batch.filter((_, n) => result.responses[n].error?.code === "messaging/registration-token-not-registered");
    if (dead.length) await prisma.deviceToken.deleteMany({ where: { token: { in: dead } } });
  }
  console.log(`Push sent to ${sent} of ${tokens.length} devices`);
}

module.exports = { isPushEnabled: () => Boolean(getMessaging()), sendToAudience };
