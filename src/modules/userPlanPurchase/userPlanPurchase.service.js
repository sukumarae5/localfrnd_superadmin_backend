
const crypto = require("crypto");
const axios = require("axios");

const { prisma } = require("../../config/database");
const ApiError = require("../../utils/apiError.util");
const { HTTP_STATUS } = require("../../constants");
const paymentGatewayRepo = require("../paymentGateway/paymentGateway.repository");
const { decryptSecret } = require("../../utils/secretCipher.util");
const razorpayClient = require("../../utils/razorpayClient.util");
const paymentsService = require("../payments/payments.service");
const { applyCoupon, redeemCoupon } = require("./coupon");

// --------------------------------------------------
// GET RAZORPAY CREDENTIALS
// --------------------------------------------------
async function credentials() {
  const config = await paymentGatewayRepo.findByGateway("razorpay");

  if (
    !config ||
    !config.isActive ||
    !config.merchantId ||
    !config.apiKeyEncrypted
  ) {
    throw new ApiError(
      HTTP_STATUS.CONFLICT,
      "Razorpay is not configured or is inactive"
    );
  }

  return {
    keyId: config.merchantId,
    keySecret: decryptSecret(config.apiKeyEncrypted),
  };
}

// --------------------------------------------------
// PAYMENT METHOD MAPPING
// --------------------------------------------------
function getPaymentMethod(method) {
  if (method === "upi") return "upi";
  if (method === "card") return "credit_card";
  if (method === "wallet") return "wallet";

  return "other";
}

// --------------------------------------------------
// INITIATE RECHARGE PLAN PURCHASE
// --------------------------------------------------
// Price preview for the app's checkout sheet. Creates nothing.
async function quotePlanPurchase(userId, publicId, couponCode) {
  const plan = await prisma.subscriptionPlan.findFirst({
    where: { publicId, deletedAt: null, isActive: true, isDraft: false },
  });
  if (!plan) throw new ApiError(404, "Plan not found or unavailable");

  const price = Number(plan.priceAfterDiscount);
  const coins = Number(plan.baseCoins) + Number(plan.bonusCoins);
  const coupon = couponCode
    ? await applyCoupon({ code: couponCode, userId, plan, price, coins })
    : null;

  return {
    price,
    coins,
    discount: coupon?.discount || 0,
    bonusCoins: coupon?.bonusCoins || 0,
    payable: coupon ? coupon.finalPrice : price,
    totalCoins: coins + (coupon?.bonusCoins || 0),
    couponCode: coupon?.offer.couponCode || null,
  };
}

async function initiatePlanPurchase(userId, publicId, couponCode) {
  const plan = await prisma.subscriptionPlan.findFirst({
    where: {
      publicId,
      deletedAt: null,
      isActive: true,
      isDraft: false,
    },
  });

  if (!plan) {
    throw new ApiError(
      HTTP_STATUS.NOT_FOUND,
      "Published recharge plan not found"
    );
  }

  const { keyId, keySecret } = await credentials();

  const price = Number(plan.priceAfterDiscount);

  if (!Number.isFinite(price) || price <= 0) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      "Recharge plan price is invalid"
    );
  }

  const planCoins = Number(plan.baseCoins) + Number(plan.bonusCoins);
  const coupon = couponCode
    ? await applyCoupon({ code: couponCode, userId, plan, price, coins: planCoins })
    : null;
  const payable = coupon ? coupon.finalPrice : price;

  const order = await razorpayClient.createOrder({
    keyId,
    keySecret,
    amountInPaise: Math.round(payable * 100),
    currency: "INR",
    receipt: `rp-${String(userId)}-${Date.now()}`.slice(0, 40),
    notes: {
      userId: String(userId),
      planPublicId: plan.publicId,
    },
  });

  const payment = await paymentsService.recordInitiatedPayment({
    userId,
    type: "subscription",
    gateway: "razorpay",
    orderId: order.id,
    baseAmount: price,
    gstAmount: 0,
    totalAmount: payable,
    currency: "INR",
    rechargePlanId: plan.id,
  });

  if (coupon) {
    await prisma.payment.update({
      where: { id: BigInt(payment.id) },
      data: { offerId: coupon.offer.id, offerBonusCoins: coupon.bonusCoins, offerDiscount: coupon.discount },
    });
  }

  const baseCoins = Number(plan.baseCoins);
  const bonusCoins = Number(plan.bonusCoins);
  const totalCoins = baseCoins + bonusCoins;

  return {
    paymentDisplayCode: payment.displayCode,
    razorpayOrderId: order.id,
    razorpayKeyId: keyId,
    amount: order.amount,
    currency: order.currency,
    coupon: coupon && {
      code: coupon.offer.couponCode,
      originalPrice: price,
      discount: coupon.discount,
      bonusCoins: coupon.bonusCoins,
    },

    plan: {
      publicId: plan.publicId,
      displayName: plan.displayName,
      baseCoins,
      bonusCoins,
      totalCoins: totalCoins + (coupon?.bonusCoins || 0),
      price: payable,
    },
  };
}

// --------------------------------------------------
// VERIFY PAYMENT AND CREDIT COINS
// --------------------------------------------------
async function fulfilPlanPayment(paymentRecord, paymentEntity) {
  if (
    !paymentRecord ||
    paymentRecord.type !== "subscription" ||
    !paymentRecord.orderId ||
    !paymentEntity?.id ||
    paymentEntity.order_id !== paymentRecord.orderId
  ) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      "Payment does not match a Recharge Plan order"
    );
  }

  const { keyId, keySecret } = await credentials();

  // Fetch payment details directly from Razorpay
  let gatewayResponse;
  try {
    gatewayResponse = await axios.get(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(
        paymentEntity.id
      )}`,
      {
        auth: {
          username: keyId,
          password: keySecret,
        },
        timeout: 15000,
      }
    );
  } catch (error) {
    // The axios error object carries the key secret; never let it reach a log.
    console.error("Razorpay payment lookup failed:", error.response?.status || error.message);
    throw new ApiError(502, "Could not confirm the payment with Razorpay. Please try again shortly.");
  }

  const verified = gatewayResponse.data;

  // Verify payment amount, order and captured status
  if (
    verified.order_id !== paymentRecord.orderId ||
    Number(verified.amount) !==
      Math.round(Number(paymentRecord.totalAmount) * 100) ||
    verified.status !== "captured"
  ) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      "Razorpay payment is not captured or its amount/order does not match"
    );
  }

  const paymentMethod = getPaymentMethod(verified.method);

  // All database changes happen in one transaction
  return prisma.$transaction(async (tx) => {
    const current = await tx.payment.findUnique({
      where: {
        id: paymentRecord.id,
      },
    });

    if (!current) {
      throw new ApiError(
        HTTP_STATUS.NOT_FOUND,
        "Payment record not found"
      );
    }

    // Prevent duplicate coin credit
    if (current.status === "success") {
      if (current.paymentId !== verified.id) {
        throw new ApiError(
          HTTP_STATUS.CONFLICT,
          "This order was completed with a different payment"
        );
      }

      return {
        alreadyProcessed: true,
      };
    }

    // "failed" counts as pending: Razorpay lets the customer retry on the same
    // order, and the lookup above has confirmed this payment was captured.
    if (!["initiated", "authorized", "failed"].includes(current.status)) {
      throw new ApiError(
        HTTP_STATUS.CONFLICT,
        "Payment is not pending"
      );
    }

    // Claim this payment so it cannot be processed twice
    const claim = await tx.payment.updateMany({
      where: {
        id: current.id,
        status: {
          in: ["initiated", "authorized", "failed"],
        },
      },
      data: {
        status: "success",
        gatewayRef: verified.id,
        paymentId: verified.id,
        completedAt: new Date(),
        paymentMethod,
        failureCode: null,
        failureReason: null,
      },
    });

    if (claim.count !== 1) {
      const latest = await tx.payment.findUnique({
        where: {
          id: current.id,
        },
      });

      if (latest?.status === "success") {
        return {
          alreadyProcessed: true,
        };
      }

      throw new ApiError(
        HTTP_STATUS.CONFLICT,
        "Payment is already being processed"
      );
    }

    // Get the original plan, even if it was deactivated after checkout
    const plan = await tx.subscriptionPlan.findUnique({
      where: {
        id: current.rechargePlanId,
      },
    });

    if (!plan) {
      throw new ApiError(
        HTTP_STATUS.NOT_FOUND,
        "Recharge Plan is unavailable"
      );
    }

    // Calculate coins
    let coins = Number(plan.baseCoins) + Number(plan.bonusCoins);

    if (!Number.isSafeInteger(coins) || coins <= 0) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        "Recharge plan coin amount is invalid"
      );
    }


    // Deactivate previous current subscription
    await tx.userSubscription.updateMany({
      where: {
        userId: current.userId,
        isCurrent: true,
      },
      data: {
        isCurrent: false,
      },
    });

    // Create new subscription
    const subscription = await tx.userSubscription.create({
      data: {
        userId: current.userId,
        planId: plan.id,
        isCurrent: true,
        pricePaid: current.totalAmount,
        paymentMethod: "razorpay",
        expiresAt: plan.validityDays
          ? new Date(
              Date.now() + plan.validityDays * 86400000
            )
          : null,
      },
    });

    // Update user's current subscription
    coins = await redeemCoupon(tx, current, coins, subscription.id);
    const coinsToCredit = BigInt(coins);

    await tx.user.update({
      where: {
        id: current.userId,
      },
      data: {
        currentSubscriptionId: plan.id,
      },
    });

    // Create wallet if missing; otherwise add purchased coins
    const walletAfter = await tx.userWallet.upsert({
      where: {
        userId: current.userId,
      },
      create: {
        userId: current.userId,
        balance: current.totalAmount,
        coins: coinsToCredit,
      },
      update: {
        balance: {
          increment: current.totalAmount,
        },
        coins: {
          increment: coinsToCredit,
        },
      },
    });

    // Record wallet transaction
    await tx.walletTransaction.create({
      data: {
        userId: current.userId,
        type: "recharge",
        status: "completed",
        amount: current.totalAmount,
        coins: coinsToCredit,
        balanceAfter: walletAfter.balance,
        paymentMethod,
        description: `Recharge — ${plan.displayName}`,
        referenceId: subscription.id.toString(),
      },
    });

    // Update plan purchase statistics
    await tx.subscriptionPlan.update({
      where: {
        id: plan.id,
      },
      data: {
        purchasesCount: {
          increment: 1,
        },
        revenueTotal: {
          increment: Number(current.totalAmount),
        },
      },
    });

    // Link subscription to payment
    await tx.payment.update({
      where: {
        id: current.id,
      },
      data: {
        subscriptionId: subscription.id,
      },
    });

    return {
      alreadyProcessed: false,
      subscriptionId: subscription.id.toString(),
      coinsCredited: coins,
      coinBalance: walletAfter.coins.toString(),
      walletBalance: Number(walletAfter.balance),
    };
  });
}

// --------------------------------------------------
// VERIFY RAZORPAY CHECKOUT SIGNATURE
// --------------------------------------------------
async function verifyPlanPurchase(userId, body) {
  const {
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: signature,
  } = body || {};

  if (!orderId || !paymentId || !signature) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      "Razorpay order, payment and signature are required"
    );
  }

  const payment = await prisma.payment.findFirst({
    where: {
      orderId,
      userId: BigInt(userId),
      type: "subscription",
    },
  });

  if (!payment) {
    throw new ApiError(
      HTTP_STATUS.NOT_FOUND,
      "Recharge Plan payment order not found"
    );
  }

  const { keySecret } = await credentials();

  const expected = crypto
    .createHmac("sha256", keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

  // Validate signature format and compare safely
  if (!/^[a-f0-9]{64}$/i.test(String(signature))) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      "Invalid Razorpay payment signature"
    );
  }

  const expectedBuffer = Buffer.from(expected, "hex");
  const receivedBuffer = Buffer.from(signature, "hex");

  if (
    expectedBuffer.length !== receivedBuffer.length ||
    !crypto.timingSafeEqual(expectedBuffer, receivedBuffer)
  ) {
    throw new ApiError(
      HTTP_STATUS.BAD_REQUEST,
      "Invalid Razorpay payment signature"
    );
  }

  const result = await fulfilPlanPayment(payment, {
    id: paymentId,
    order_id: orderId,
  });

  return {
    ...result,
    message: result.alreadyProcessed
      ? "Payment already processed"
      : "Payment verified and coins credited",
  };
}

module.exports = {
  quotePlanPurchase,
  initiatePlanPurchase,
  verifyPlanPurchase,
  fulfilPlanPayment,
};
