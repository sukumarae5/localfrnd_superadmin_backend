const ApiError = require("../../utils/apiError.util");
const { HTTP_STATUS } = require("../../constants");
const repo = require("./withdrawal.repository");

function buildTimeline(p) {
  const t = [{ key: "requested", label: "Request submitted", at: p.createdAt }];
  if (p.approvedAt) t.push({ key: "approved", label: "Approved by admin", at: p.approvedAt });
  if (p.status === "success") {
    t.push({ key: "paid", label: "Payment sent", at: p.processedAt, reference: p.paymentReference || null });
  }
  if (p.status === "failed") {
    t.push({ key: "failed", label: "Payment failed - amount returned to wallet", at: p.failedAt, reason: p.failureReason || null });
  }
  if (p.rejectedAt) t.push({ key: "rejected", label: "Rejected", at: p.rejectedAt, reason: p.rejectionReason || null });
  return t;
}

// Live update to the RJ's phone ("withdrawal:updated"). Best-effort: never
// throws, so it can't break the admin action that triggered it.
function pushToRJ(payout, extra = {}) {
  try {
    const io = require("../../socket/io").getIO();
    io.to(`rj:${payout.rjId}`).emit("withdrawal:updated", {
      id: payout.id.toString(),
      displayCode: payout.displayCode,
      status: payout.status,
      statusLabel: STATUS_LABEL[payout.status] || payout.status,
      amount: payout.amount,
      paymentReference: payout.status === "success" ? payout.paymentReference || null : null,
      failureReason: payout.status === "failed" ? payout.failureReason || null : null,
      rejectionReason: payout.status === "rejected" ? payout.rejectionReason || null : null,
      updatedAt: new Date().toISOString(),
      ...extra,
    });
  } catch (_) { /* socket not ready - the RJ will still see it on next fetch */ }
}

// Admin routes receive the numeric id (as returned by the list). Also accept the
// publicId / displayCode so a typo in the client can't turn into a 500.
async function resolveId(idOrCode) {
  if (/^\d+$/.test(String(idOrCode))) return idOrCode;
  const p = await repo.findByPublicOrDisplayId(String(idOrCode));
  if (!p) throw new ApiError(HTTP_STATUS.NOT_FOUND, "Withdrawal request not found");
  return p.id.toString();
}

function serializeListItem(p) {
  return {
    id: p.id.toString(),
    displayCode: p.displayCode,
    status: p.status,
    amount: p.amount,
    withdrawableBalance: p.withdrawableBalance,
    method: p.method,
    vpa: p.vpa,
    isHighPriority: p.isHighPriority,
    statusLabel: STATUS_LABEL[p.status] || p.status,
    paymentReference: p.paymentReference || null,
    failureReason: p.failureReason || null,
    approvedAt: p.approvedAt,
    paidAt: p.status === "success" ? p.processedAt : null,
    failedAt: p.failedAt,
    createdAt: p.createdAt,
    rj: {
      id: p.rj.id.toString(),
      displayCode: p.rj.displayCode,
      fullName: p.rj.user.fullName,
      avatarUrl: p.rj.user.avatarUrl,
      avgRating: p.rj.avgRating,
      category: p.rj.categories?.[0]?.category?.name || null,
      kycVerified: p.rj.verificationStatus === "verified",
    },
  };
}

function serializeDetail(p) {
  return {
    id: p.id.toString(),
    displayCode: p.displayCode,
    status: p.status,
    amount: p.amount,
    withdrawableBalance: p.withdrawableBalance,
    method: p.method,
    vpa: p.vpa,
    bankAccountMasked: p.bankAccountMasked,
    ifscCode: p.ifscCode,
    verificationPct: p.verificationPct,
    verificationChecklist: p.verificationChecklist,
    riskScore: p.riskScore,
    riskFlags: p.riskFlags,
    rejectionCode: p.rejectionCode,
    rejectionReason: p.rejectionReason,
    appealStatus: p.appealStatus,
    appealMessage: p.appealMessage,
    statusLabel: STATUS_LABEL[p.status] || p.status,
    paymentReference: p.paymentReference || null,
    failureReason: p.failureReason || null,
    refundedToWallet: p.status === "failed",
    createdAt: p.createdAt,
    approvedAt: p.approvedAt,
    rejectedAt: p.rejectedAt,
    paidAt: p.status === "success" ? p.processedAt : null,
    failedAt: p.failedAt,
    processedBy: p.processedBy?.fullName || null,
    completedBy: p.completedBy?.fullName || null,
    timeline: buildTimeline(p),
    rj: {
      id: p.rj.id.toString(),
      displayCode: p.rj.displayCode,
      fullName: p.rj.user.fullName,
      avatarUrl: p.rj.user.avatarUrl,
      bio: p.rj.user.bio,
      avgRating: p.rj.avgRating,
      totalCallsCount: p.rj.totalCallsCount,
    },
  };
}

// Every repository "business" error is a plain Error thrown with a known
// message code — translate those into the right ApiError/status here so
// the repository stays free of HTTP concerns.
function mapKnownErrors(err) {
  const map = {
    WITHDRAWAL_NOT_FOUND: [HTTP_STATUS.NOT_FOUND, "Withdrawal request not found"],
    INVALID_STATUS_TRANSITION: [HTTP_STATUS.BAD_REQUEST, "This request has already been processed"],
    NOT_AWAITING_PAYMENT: [HTTP_STATUS.BAD_REQUEST, "Only an approved withdrawal that is awaiting payment can be marked paid or failed"],
    DUPLICATE_PAYMENT_REFERENCE: [HTTP_STATUS.CONFLICT, "This payment reference is already used on another withdrawal"],
    INSUFFICIENT_RJ_BALANCE: [HTTP_STATUS.BAD_REQUEST, "Wallet balance is insufficient for this payout"],
    RJ_WALLET_NOT_FOUND: [HTTP_STATUS.NOT_FOUND, "RJ wallet not found"],
    PENDING_REQUEST_EXISTS: [HTTP_STATUS.CONFLICT, "You already have a pending withdrawal request — wait for it to be processed before raising another"],
    DISPLAY_CODE_GENERATION_FAILED: [HTTP_STATUS.INTERNAL_SERVER_ERROR, "Could not generate a withdrawal reference — please try again"],
    ONLY_REJECTED_CAN_APPEAL: [HTTP_STATUS.BAD_REQUEST, "Only a rejected withdrawal can be appealed"],
    APPEAL_ALREADY_PENDING: [HTTP_STATUS.CONFLICT, "An appeal is already pending review on this request"],
    INSUFFICIENT_BALANCE: [HTTP_STATUS.BAD_REQUEST, "Insufficient wallet balance for this payout"],
    KYC_VERIFICATION_REQUIRED: [HTTP_STATUS.BAD_REQUEST, "KYC verification required for withdrawals of 100 ruppes or more. Please complete KYC first."],
  };
  if (map[err.message]) throw new ApiError(...map[err.message]);
  throw err;
}

async function listWithdrawals(query) {
  const page = Number(query.page) || 1;
  const limit = Math.min(Number(query.limit) || 20, 100);
  const status = query.status || "pending";

  const [{ rows, total }, stats] = await Promise.all([
    repo.listWithdrawals({
      page,
      limit,
      status,
      search: query.search,
      category: query.category,
      amountMin: query.amountMin ? Number(query.amountMin) : undefined,
      amountMax: query.amountMax ? Number(query.amountMax) : undefined,
      kycStatus: query.kycStatus,
      paymentMethod: query.paymentMethod,
    }),
    ["approved", "processing", "success", "failed"].includes(status)
      ? repo.getApprovedStats()
      : status === "rejected"
      ? repo.getRejectedStats()
      : repo.getPendingStats(),
  ]);

  return {
    withdrawals: rows.map(serializeListItem),
    stats,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

async function getDetail(idOrCode) {
  const payout = await repo.findByPublicOrDisplayId(idOrCode);
  if (!payout) throw new ApiError(HTTP_STATUS.NOT_FOUND, "Withdrawal request not found");
  return serializeDetail(payout);
}

async function approve(id, adminId) {
  try {
    const payout = await repo.approve(id, adminId);
    pushToRJ(payout);
    return serializeDetail(payout);
  } catch (err) {
    mapKnownErrors(err);
  }
}

async function reject(id, body, adminId) {
  try {
    const payout = await repo.reject(id, body, adminId);
    pushToRJ(payout);
    return serializeDetail(payout);
  } catch (err) {
    mapKnownErrors(err);
  }
}

async function bulkApprove(ids, adminId) {
  return repo.bulkApprove(ids, adminId);
}

async function bulkReject(ids, body, adminId) {
  return repo.bulkReject(ids, body, adminId);
}

async function dismissAppeal(id, adminId) {
  try {
    const payout = await repo.dismissAppeal(id, adminId);
    pushToRJ(payout);
    return serializeDetail(payout);
  } catch (err) {
    mapKnownErrors(err);
  }
}

async function approveOverrule(id, adminId) {
  try {
    const payout = await repo.approveOverrule(id, adminId);
    pushToRJ(payout);
    return serializeDetail(payout);
  } catch (err) {
    mapKnownErrors(err);
  }
}

async function createWithdrawalRequest(rjId, body) {
  try {
    // Feature: KYC check for withdrawals >= 100 ruppes
    const wallet = await repo.findWallet(rjId);
    if (!wallet) throw new ApiError(HTTP_STATUS.NOT_FOUND, "Wallet not found for this RJ");

    const amount = Number(body.amount);

    // If withdrawal is 100 ruppes or more, KYC verification is required
    if (amount >= 100) {
      const appRepo = require("../profile/application.repository");
      const latestApp = await appRepo.findLatestByUserId(rjId);
      if (!latestApp) {
        throw new ApiError(HTTP_STATUS.BAD_REQUEST, "KYC verification required for withdrawals of 100 ruppes or more. Please complete KYC first. No application found.");
      }
      if (!latestApp.panMatch) {
        throw new ApiError(HTTP_STATUS.BAD_REQUEST, "KYC verification required for withdrawals of 100 ruppes or more. PAN number must be verified. Please provide PAN details.");
      }
      if (!latestApp.aadhaarMatch) {
        throw new ApiError(HTTP_STATUS.BAD_REQUEST, "KYC verification required for withdrawals of 100 ruppes or more. Aadhaar must be verified. Please complete Aadhaar verification.");
      }
    }

    // For withdrawals < 100 ruppes, allow UPI without KYC
    // (the existing balance check in the repository handles this)

    const payout = await repo.createWithdrawalRequest(rjId, body);
    // after the DB transaction has committed
    require("../adminAlerts/adminAlerts.service").notifyAdmins("withdrawal_request", `New withdrawal request ${payout.displayCode || ""}`.trim(), { displayCode: payout.displayCode || null });
    return serializeDetail(payout);
  } catch (err) {
    mapKnownErrors(err);
  }
}

async function listMyWithdrawals(rjId, query) {
  const page = Number(query.page) || 1;
  const limit = Math.min(Number(query.limit) || 20, 100);

  const [rows, total] = await repo.listForRj(rjId, { page, limit, status: query.status });

  return {
    withdrawals: rows.map((p) => ({
      id: p.id.toString(),
      displayCode: p.displayCode,
      status: p.status,
      amount: p.amount,
      method: p.method,
      statusLabel: STATUS_LABEL[p.status] || p.status,
      rejectionReason: p.rejectionReason,
      appealStatus: p.appealStatus,
      paymentReference: p.status === "success" ? p.paymentReference || null : null,
      failureReason: p.status === "failed" ? p.failureReason || null : null,
      refundedToWallet: p.status === "failed",
      approvedAt: p.approvedAt,
      paidAt: p.status === "success" ? p.processedAt : null,
      failedAt: p.failedAt,
      createdAt: p.createdAt,
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

async function getMyWithdrawalDetail(rjId, idOrCode) {
  const payout = await repo.findForRj(rjId, idOrCode);
  if (!payout) throw new ApiError(HTTP_STATUS.NOT_FOUND, "Withdrawal request not found");
  return serializeDetail(payout);
}

async function raiseAppeal(rjId, idOrCode, appealMessage) {
  try {
    const payout = await repo.raiseAppeal(rjId, idOrCode, appealMessage);
    require("../adminAlerts/adminAlerts.service").notifyAdmins("withdrawal_appeal", `Appeal raised on withdrawal ${payout.displayCode || ""}`.trim(), { displayCode: payout.displayCode || null });
    return serializeDetail(payout);
  } catch (err) {
    mapKnownErrors(err);
  }
}

// Admin confirms the money really reached the RJ (UPI / bank).
async function markPaid(id, body, adminId) {
  try {
    const payout = await repo.markPaid(await resolveId(id), body, adminId);
    pushToRJ(payout);
    return serializeDetail(payout);
  } catch (err) {
    mapKnownErrors(err);
  }
}

// The transfer failed: the amount goes back to the RJ's wallet (done atomically in the repo).
async function markFailed(id, body, adminId) {
  try {
    const { payout, walletBalanceAfter } = await repo.markFailed(await resolveId(id), body, adminId);
    pushToRJ(payout, { refundedToWallet: true, walletBalance: walletBalanceAfter });
    return { ...serializeDetail(payout), walletBalanceAfter };
  } catch (err) {
    mapKnownErrors(err);
  }
}

module.exports = {
  markPaid,
  markFailed,
  listWithdrawals,
  getDetail,
  approve,
  reject,
  bulkApprove,
  bulkReject,
  dismissAppeal,
  approveOverrule,
  createWithdrawalRequest,
  listMyWithdrawals,
  getMyWithdrawalDetail,
  raiseAppeal,
};