const repo = require("../modules/calls/calls.repository");

const {
  INITIAL_BILLING_DELAY_MS,
  BILLING_INTERVAL_MS,
  END_REASONS,
} = require("../modules/calls/calls.constants");

const activeTimers = new Map();

async function billOneTick(io, session) {
  const {
    userId,
    rjId,
    coinRatePerMinute,
    rjEarnRatePerMinute,
    id: sessionId,
    publicId,
  } = session;

  let updatedWallet;

  try {
    updatedWallet = await repo.debitCallCoins({
      userId,
      rate: coinRatePerMinute,
      sessionPublicId: publicId,
    });
  } catch (err) {
    stopBilling(publicId);

    const callsService = require("../modules/calls/calls.service");

    await callsService.endCall(
      publicId,
      "system",
      END_REASONS.INSUFFICIENT_COINS
    );

    return;
  }

  const updatedRJWallet = await repo.creditRJRingEarning({
    rjId,
    rings: rjEarnRatePerMinute,
    sessionId,
  });

  await repo.incrementSessionTotals(sessionId, {
    coinsSpentDelta: coinRatePerMinute,
    earningsAmountDelta: rjEarnRatePerMinute,
  });

  io.to(`user:${userId}`).emit("call:billing-tick", {
    sessionPublicId: publicId,
    coinsDeducted: coinRatePerMinute,
    coinsRemaining: updatedWallet.coins.toString(),
  });

  io.to(`rj:${rjId}`).emit("call:billing-tick", {
    sessionPublicId: publicId,
    ringsCredited: rjEarnRatePerMinute,
    ringsBalance: updatedRJWallet.ringsBalance.toString(),
  });
}

function stopBilling(sessionPublicId) {
  const state = activeTimers.get(sessionPublicId);

  if (!state) return;

  if (state.initialTimer) {
    clearTimeout(state.initialTimer);
  }

  if (state.intervalTimer) {
    clearInterval(state.intervalTimer);
  }

  activeTimers.delete(sessionPublicId);
}

function startBilling(io, session) {
  if (activeTimers.has(session.publicId)) return;

  const state = {
    initialTimer: null,
    intervalTimer: null,
    inFlight: false,
  };

  activeTimers.set(session.publicId, state);

  async function runBillingTick() {
    if (state.inFlight) return;
    if (activeTimers.get(session.publicId) !== state) return;

    state.inFlight = true;

    try {
      await billOneTick(io, session);
    } catch (err) {
      console.error(
        `Call billing tick failed for session ${session.publicId}:`,
        err.message
      );
    } finally {
      state.inFlight = false;
    }
  }

  // First charge at 3 seconds.
  state.initialTimer = setTimeout(async () => {
    if (activeTimers.get(session.publicId) !== state) return;

    await runBillingTick();

    // Subsequent charges every 60 seconds.
    if (activeTimers.get(session.publicId) !== state) return;

    state.intervalTimer = setInterval(() => {
      runBillingTick();
    }, BILLING_INTERVAL_MS);
  }, INITIAL_BILLING_DELAY_MS);
}

module.exports = {
  startBilling,
  stopBilling,
};