const crypto = require("crypto");
const axios = require("axios");
const { prisma } = require("../../config/database");
const ApiError = require("../../utils/apiError.util");
const { HTTP_STATUS } = require("../../constants");
const paymentGatewayRepo = require("../paymentGateway/paymentGateway.repository");
const { decryptSecret } = require("../../utils/secretCipher.util");
const razorpayClient = require("../../utils/razorpayClient.util");
const paymentsService = require("../payments/payments.service");

async function credentials() {
  const config = await paymentGatewayRepo.findByGateway("razorpay");
  if (!config || !config.isActive || !config.merchantId || !config.apiKeyEncrypted) {
    throw new ApiError(HTTP_STATUS.CONFLICT, "Razorpay is not configured or is inactive");
  }
  return { keyId: config.merchantId, keySecret: decryptSecret(config.apiKeyEncrypted) };
}

async function initiatePlanPurchase(userId, publicId) {
  const plan = await prisma.subscriptionPlan.findFirst({ where: { publicId, deletedAt: null, isActive: true, isDraft: false } });
  if (!plan) throw new ApiError(HTTP_STATUS.NOT_FOUND, "Published recharge plan not found");
  const { keyId, keySecret } = await credentials();
  const price = Number(plan.priceAfterDiscount);
  if (!Number.isFinite(price) || price <= 0) throw new ApiError(HTTP_STATUS.BAD_REQUEST, "Recharge plan price is invalid");
  const order = await razorpayClient.createOrder({
    keyId, keySecret, amountInPaise: Math.round(price * 100), currency: "INR",
    receipt: `rp-${String(userId)}-${Date.now()}`.slice(0, 40),
    notes: { userId: String(userId), planPublicId: plan.publicId },
  });
  const payment = await paymentsService.recordInitiatedPayment({
    userId, type: "subscription", gateway: "razorpay", orderId: order.id,
    baseAmount: price, gstAmount: 0, totalAmount: price, currency: "INR", rechargePlanId: plan.id,
  });
  return {
    paymentDisplayCode: payment.displayCode, razorpayOrderId: order.id,
    razorpayKeyId: keyId, amount: order.amount, currency: order.currency,
    plan: { publicId: plan.publicId, displayName: plan.displayName, baseCoins: plan.baseCoins,
      bonusCoins: plan.bonusCoins, totalCoins: plan.baseCoins + plan.bonusCoins, price },
  };
}

async function fulfilPlanPayment(paymentRecord, paymentEntity) {
  if (!paymentRecord || paymentRecord.type !== "subscription" || !paymentRecord.orderId || !paymentEntity?.id || paymentEntity.order_id !== paymentRecord.orderId) {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, "Payment does not match a Recharge Plan order");
  }
  const { keyId, keySecret } = await credentials();
  const gatewayResponse = await axios.get(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentEntity.id)}`, {
    auth: { username: keyId, password: keySecret }, timeout: 15000,
  });
  const verified = gatewayResponse.data;
  if (verified.order_id !== paymentRecord.orderId || Number(verified.amount) !== Math.round(Number(paymentRecord.totalAmount) * 100) || verified.status !== "captured") {
    throw new ApiError(HTTP_STATUS.BAD_REQUEST, "Razorpay payment is not captured or its amount/order does not match");
  }

  return prisma.$transaction(async (tx) => {
    const current = await tx.payment.findUnique({ where: { id: paymentRecord.id } });
    if (!current) throw new ApiError(HTTP_STATUS.NOT_FOUND, "Payment record not found");
    if (current.status === "success") {
      if (current.paymentId !== verified.id) throw new ApiError(HTTP_STATUS.CONFLICT, "This order was completed with a different payment");
      return { alreadyProcessed: true };
    }
    if (!["initiated", "authorized"].includes(current.status)) throw new ApiError(HTTP_STATUS.CONFLICT, "Payment is not pending");
    const claim = await tx.payment.updateMany({
      where: { id: current.id, status: { in: ["initiated", "authorized"] } },
      data: { status: "success", gatewayRef: verified.id, paymentId: verified.id, completedAt: new Date(),
        paymentMethod: verified.method === "upi" ? "upi" : verified.method === "card" ? "credit_card" : verified.method === "wallet" ? "wallet" : "other" },
    });
    if (claim.count !== 1) {
      const latest = await tx.payment.findUnique({ where: { id: current.id } });
      if (latest?.status === "success") return { alreadyProcessed: true };
      throw new ApiError(HTTP_STATUS.CONFLICT, "Payment is already being processed");
    }

    // A plan may be deactivated after checkout begins. Honour an already-created
    // paid order using the original plan record; do not reject captured money.
    const plan = await tx.subscriptionPlan.findUnique({ where: { id: current.rechargePlanId } });
    if (!plan) throw new ApiError(HTTP_STATUS.NOT_FOUND, "Recharge Plan is unavailable");
    const wallet = await tx.userWallet.findUnique({ where: { userId: current.userId } });
    if (!wallet) throw new ApiError(HTTP_STATUS.NOT_FOUND, "Wallet not found for this user");
    await tx.userSubscription.updateMany({ where: { userId: current.userId, isCurrent: true }, data: { isCurrent: false } });
    const subscription = await tx.userSubscription.create({ data: {
      userId: current.userId, planId: plan.id, isCurrent: true, pricePaid: current.totalAmount,
      paymentMethod: "razorpay", expiresAt: plan.validityDays ? new Date(Date.now() + plan.validityDays * 86400000) : null,
    } });
    await tx.user.update({ where: { id: current.userId }, data: { currentSubscriptionId: plan.id } });
    const coins = plan.baseCoins + plan.bonusCoins;
    const walletAfter = await tx.userWallet.update({ where: { userId: current.userId }, data: {
      balance: Number(wallet.balance) + Number(current.totalAmount), coins: wallet.coins + BigInt(coins),
    } });
    await tx.walletTransaction.create({ data: {
      userId: current.userId, type: "recharge", status: "completed", amount: current.totalAmount,
      coins: BigInt(coins), balanceAfter: walletAfter.balance,
      paymentMethod: verified.method === "upi" ? "upi" : verified.method === "card" ? "credit_card" : verified.method === "wallet" ? "wallet" : "other",
      description: `Recharge — ${plan.displayName}`, referenceId: subscription.id.toString(),
    } });
    await tx.subscriptionPlan.update({ where: { id: plan.id }, data: { purchasesCount: { increment: 1 }, revenueTotal: { increment: Number(current.totalAmount) } } });
    await tx.payment.update({ where: { id: current.id }, data: { subscriptionId: subscription.id } });
    return { alreadyProcessed: false, subscriptionId: subscription.id.toString(), coinsCredited: coins, coinBalance: walletAfter.coins.toString(), walletBalance: Number(walletAfter.balance) };
  });
}

async function verifyPlanPurchase(userId, body) {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = body || {};
  if (!orderId || !paymentId || !signature) throw new ApiError(HTTP_STATUS.BAD_REQUEST, "Razorpay order, payment and signature are required");
  const payment = await prisma.payment.findFirst({ where: { orderId, userId: BigInt(userId), type: "subscription" } });
  if (!payment) throw new ApiError(HTTP_STATUS.NOT_FOUND, "Recharge Plan payment order not found");
  const { keySecret } = await credentials();
  const expected = crypto.createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest("hex");
  const a = Buffer.from(expected); const b = Buffer.from(String(signature));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new ApiError(HTTP_STATUS.BAD_REQUEST, "Invalid Razorpay payment signature");
  const result = await fulfilPlanPayment(payment, { id: paymentId, order_id: orderId });
  return { ...result, message: result.alreadyProcessed ? "Payment already processed" : "Payment verified and coins credited" };
}

module.exports = { initiatePlanPurchase, verifyPlanPurchase, fulfilPlanPayment };
