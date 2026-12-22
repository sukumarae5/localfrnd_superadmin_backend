// PAN KYC for payouts: RJ submits PAN + name as per PAN, an admin verifies it.
const crypto = require("crypto");
const { prisma } = require("../../config/database");
const ApiError = require("../../utils/apiError.util");
const { HTTP_STATUS } = require("../../constants");
const { encryptSecret, decryptSecret, maskSecret } = require("../../utils/secretCipher.util");

// Same PAN -> same hash, so one PAN cannot be used on two RJ accounts.
const hashPan = (pan) =>
  crypto.createHmac("sha256", process.env.GATEWAY_SECRET_ENCRYPTION_KEY).update(pan).digest("hex");

const forRj = (k) =>
  k
    ? { status: k.status, maskedPan: `XXXXXX${k.panLast4}`, nameAsPerPan: k.nameAsPerPan, rejectionReason: k.rejectionReason }
    : { status: "not_submitted" };

async function getMine(rjId) {
  return forRj(await prisma.rJPanKyc.findUnique({ where: { rjId: BigInt(rjId) } }));
}

async function submit(rjId, { pan, nameAsPerPan }) {
  const id = BigInt(rjId);
  const data = {
    panEncrypted: encryptSecret(pan),
    panHash: hashPan(pan),
    panLast4: maskSecret(pan).slice(-4),
    nameAsPerPan,
    status: "pending",
    rejectionReason: null,
    reviewedById: null,
    reviewedAt: null,
  };
  try {
    const existing = await prisma.rJPanKyc.findUnique({ where: { rjId: id } });
    if (existing?.status === "verified") {
      throw new ApiError(HTTP_STATUS.CONFLICT, "Your PAN is already verified");
    }
    return forRj(await prisma.rJPanKyc.upsert({ where: { rjId: id }, create: { rjId: id, ...data }, update: data }));
  } catch (err) {
    if (err.code === "P2002") throw new ApiError(HTTP_STATUS.CONFLICT, "This PAN could not be submitted. Contact support.");
    throw err;
  }
}

async function list(status = "pending") {
  const rows = await prisma.rJPanKyc.findMany({
    where: { status },
    orderBy: { updatedAt: "asc" },
    take: 100,
    include: { rj: { select: { displayCode: true, user: { select: { fullName: true } } } } },
  });
  return rows.map((k) => ({
    rjId: k.rjId.toString(),
    rjCode: k.rj.displayCode,
    rjName: k.rj.user.fullName,
    pan: decryptSecret(k.panEncrypted), // admin needs the full PAN to verify it
    nameAsPerPan: k.nameAsPerPan,
    status: k.status,
  }));
}

async function review(rjId, { decision, reason, nameAsPerPan }, adminId) {
  // nameAsPerPan is echoed back so an admin cannot approve details the RJ changed meanwhile
  const done = await prisma.rJPanKyc.updateMany({
    where: { rjId: BigInt(rjId), status: "pending", nameAsPerPan },
    data: {
      status: decision,
      rejectionReason: decision === "rejected" ? reason : null,
      reviewedById: adminId ? BigInt(adminId) : null,
      reviewedAt: new Date(),
    },
  });
  if (!done.count) throw new ApiError(HTTP_STATUS.CONFLICT, "No matching pending PAN request. Refresh the list.");
  return { rjId: String(rjId), status: decision };
}

module.exports = { getMine, submit, list, review };
