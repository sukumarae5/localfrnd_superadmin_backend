// Approving a refund: take back the coins bought, then return the money.
const { lockUserWallet } = require("../../utils/walletLock.util");
const axios = require("axios");
const { prisma } = require("../../config/database");
const ApiError = require("../../utils/apiError.util");
const paymentGatewayRepo = require("../paymentGateway/paymentGateway.repository");
const { decryptSecret } = require("../../utils/secretCipher.util");
const repo = require("./refunds.repository");

const fail = (status, message) => {
  throw new ApiError(status, message);
};

// Asks Razorpay what was already returned first, so a retry can never pay twice.
async function sendThroughRazorpay(payment, amount) {
  const config = await paymentGatewayRepo.findByGateway("razorpay");
  if (!config?.isActive || !config.apiKeyEncrypted) fail(409, "Razorpay is not configured or is inactive");
  const options = { auth: { username: config.merchantId, password: decryptSecret(config.apiKeyEncrypted) }, timeout: 15000 };
  const url = `https://api.razorpay.com/v1/payments/${encodeURIComponent(payment.paymentId)}`;
  try {
    const { data } = await axios.get(url, options);
    const paise = Math.round(amount * 100);
    const done = Number(data.amount_refunded || 0);
    if (done === paise) return "already sent by Razorpay";
    if (done > 0) fail(409, `Razorpay already refunded ₹${done / 100} of this payment. Check it there, then use MANUAL.`);
    const res = await axios.post(`${url}/refund`, { amount: paise }, options);
    return res.data.id;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    fail(502, error.response?.data?.error?.description || "Razorpay refund failed. Nothing was changed.");
  }
}

async function approveRefund(id, { approvedAmount, resolutionNote, moneyBack }, adminId) {
  const publicId = await prisma.$transaction(async (tx) => {
    // Claiming the row first stops two admins approving the same refund.
    const claim = await tx.refund.updateMany({ where: { id: BigInt(id), status: "pending" }, data: { status: "completed" } });
    if (claim.count !== 1) fail(409, "Only pending refunds can be resolved");

    const refund = await tx.refund.findUnique({ where: { id: BigInt(id) }, include: { payment: true } });
    const { payment } = refund;
    const paid = Number(payment.totalAmount);
    const amount = Number(approvedAmount || refund.requestedAmount);
    if (payment.status !== "success") fail(409, "Only successful payments can be refunded");
    if (!(amount > 0) || amount > paid) fail(422, "Refund amount cannot exceed the original payment");
    if (payment.type !== "subscription" || !payment.subscriptionId) fail(409, "Only recharge plan payments can be refunded here");

    const subscription = await tx.userSubscription.findUnique({ where: { id: payment.subscriptionId } });
    if (subscription.isRefunded) fail(409, "This purchase was already refunded");
    const recharge = await tx.walletTransaction.findFirst({
      where: { userId: payment.userId, type: "recharge", referenceId: subscription.id.toString() },
    });
    if (!recharge) fail(409, "The coins for this payment could not be found, so nothing was changed");

    const credited = Number(recharge.coins);
    const coins = Math.ceil((credited * amount) / paid);
    const taken = await tx.userWallet.updateMany({
      where: { userId: payment.userId, coins: { gte: BigInt(coins) } },
      data: { coins: { decrement: BigInt(coins) } },
    });
    if (taken.count !== 1) {
      const wallet = await tx.userWallet.findUnique({ where: { userId: payment.userId } });
      const left = Number(wallet?.coins || 0);
      const most = Math.floor((left * paid) / credited);
      fail(409, `User has only ${left} of the ${coins} coins left. The most you can refund is ₹${most}.`);
    }

    // The recharge added the amount to `balance`, so reverse that too.
    await lockUserWallet(tx, payment.userId);
    const wallet = await tx.userWallet.findUnique({ where: { userId: payment.userId } });
    const balance = Math.max(0, Number(wallet.balance) - amount);
    await tx.userWallet.update({ where: { userId: payment.userId }, data: { balance } });

    if (amount === paid) {
      await tx.userSubscription.update({
        where: { id: subscription.id },
        data: { isRefunded: true, refundedAt: new Date(), isCurrent: false },
      });
    }
    await tx.subscriptionPlan.update({
      where: { id: subscription.planId },
      data: { refundsCount: { increment: 1 }, revenueTotal: { decrement: amount } },
    });
    await tx.payment.update({ where: { id: payment.id }, data: { status: "refunded" } });

    // Last step: if Razorpay refuses, everything above is rolled back.
    const reference = moneyBack === "razorpay" ? await sendThroughRazorpay(payment, amount) : "returned manually";

    await tx.walletTransaction.create({
      data: {
        userId: payment.userId,
        type: "debit",
        status: "completed",
        amount,
        coins: BigInt(coins),
        balanceAfter: balance,
        description: `Refund of ${payment.displayCode}: coins removed (${reference})`,
        referenceId: refund.displayCode,
        initiatedById: BigInt(adminId),
      },
    });
    await tx.refund.update({
      where: { id: refund.id },
      data: {
        approvedAmount: amount,
        resolutionNote: resolutionNote || null,
        resolvedById: BigInt(adminId),
        resolvedAt: new Date(),
      },
    });
    return refund.publicId;
  }, { timeout: 45000 });

  return repo.findByIdOrCode(publicId);
}

module.exports = { approveRefund };
