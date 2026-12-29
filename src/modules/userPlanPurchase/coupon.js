// Coupon rules for recharge purchases.
const { prisma } = require("../../config/database");
const ApiError = require("../../utils/apiError.util");

const reject = (message) => {
  throw new ApiError(400, message);
};
const round = (n) => Math.round(n * 100) / 100;

// What a coupon is worth on one plan. `price` is in rupees, `coins` is the plan total.
function computeBenefit(offer, price, coins) {
  const value = Number(offer.discountValue);
  const percent = offer.discountType === "PERCENTAGE";
  let discount = 0;
  let bonusCoins = 0;

  if (offer.discountType === "BONUS_COINS") bonusCoins = value;
  else if (offer.discountType === "MULTIPLIER") bonusCoins = coins * (value - 1);
  else if (offer.offerType === "CASHBACK" || offer.offerType === "BONUS_COINS") {
    // Full price; the value comes back as coins at this plan's coins-per-rupee rate.
    if (percent) bonusCoins = (coins * value) / 100;
    else bonusCoins = offer.offerType === "CASHBACK" ? (value * coins) / price : value;
  } else discount = percent ? (price * value) / 100 : value;

  discount = round(discount);
  return { discount, finalPrice: round(price - discount), bonusCoins: Math.floor(bonusCoins) };
}

const userRedemptions = (client, offerId, userId) =>
  client.offerRedemption.count({ where: { offerId, userId: BigInt(userId) } });

// Checks a code before an order is created.
async function applyCoupon({ code, userId, plan, price, coins }) {
  const offer = await prisma.offer.findFirst({
    where: { couponCode: String(code).trim().toUpperCase(), isDeleted: false },
  });
  const now = new Date();
  if (!offer || offer.status === "DRAFT") reject("Invalid coupon code");
  if (offer.status === "EXPIRED" || (offer.endAt && offer.endAt < now)) reject("This coupon has expired");
  if (offer.isPaused || (offer.startAt && offer.startAt > now)) reject("This coupon is not active");
  if (!offer.applicableToAll && !offer.applicablePlanIds.includes(plan.id)) reject("This coupon is not valid for this plan");
  if (offer.minPurchaseAmount && price < Number(offer.minPurchaseAmount)) {
    reject(`This coupon needs a plan of ₹${Number(offer.minPurchaseAmount)} or more`);
  }
  if (offer.maxRedemptions && offer.redemptionsCount >= offer.maxRedemptions) reject("This coupon is fully used");
  if (offer.maxRedemptionsPerUser && (await userRedemptions(prisma, offer.id, userId)) >= offer.maxRedemptionsPerUser) {
    reject("You have already used this coupon");
  }

  const benefit = computeBenefit(offer, price, coins);
  if (benefit.finalPrice < 1) reject("This coupon cannot be used on this plan"); // Razorpay minimum is ₹1
  return { offer, ...benefit };
}

// Runs inside the payment transaction. Returns the coins to credit.
async function redeemCoupon(tx, payment, planCoins, subscriptionId) {
  if (!payment.offerId) return planCoins;
  await tx.$queryRaw`SELECT id FROM recharge_offers WHERE id = ${payment.offerId} FOR UPDATE`;
  const offer = await tx.offer.findUnique({ where: { id: payment.offerId } });
  if (!offer) return planCoins;

  const limit = offer.maxRedemptionsPerUser;
  if (limit && (await userRedemptions(tx, offer.id, payment.userId)) >= limit) {
    // Several open orders were paid for a limited coupon: give only what was paid for.
    return Math.floor((planCoins * Number(payment.totalAmount)) / Number(payment.baseAmount));
  }

  const bonus = payment.offerBonusCoins;
  await tx.userSubscription.update({ where: { id: subscriptionId }, data: { offerId: offer.id, couponCode: offer.couponCode } });
  await tx.offerRedemption.create({
    data: {
      offerId: offer.id,
      userId: payment.userId,
      subscriptionId,
      discountApplied: payment.offerDiscount,
      bonusCoinsGiven: bonus,
    },
  });
  await tx.offer.update({
    where: { id: offer.id },
    data: {
      redemptionsCount: { increment: 1 },
      revenueGenerated: { increment: payment.totalAmount },
      bonusCoinsIssued: { increment: bonus },
    },
  });
  await tx.offerAuditLog.create({ data: { offerId: offer.id, action: "REDEEMED", note: `Payment ${payment.displayCode}` } });
  return planCoins + bonus;
}

module.exports = { computeBenefit, applyCoupon, redeemCoupon };
