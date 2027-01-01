const repo = require("../modules/calls/calls.repository");

const {
  INITIAL_BILLING_DELAY_MS,
  BILLING_INTERVAL_MS,
  END_REASONS,
} = require("../modules/calls/calls.constants");

const activeTimers = new Map();

// Errors that mean the caller can't pay: the call ends immediately.
const CANNOT_PAY = ["INSUFFICIENT_COINS", "WALLET_FROZEN", "WALLET_NOT_FOUND"];
// Anything else (e.g. a database blip) charges nothing and is retried next
// minute; after this many failures in a row the call is ended.
const MAX_CONSECUTIVE_FAILURES = 3;

async function billOneTick(io, session, state) {
  const { userId, rjId, id: sessionId, publicId } = session;

  let charge;

  try {
    charge = await repo.chargeCallMinute(sessionId);
    state.failures = 0;
  } catch (err) {
    const cannotPay = CANNOT_PAY.includes(err.message);
    if (!cannotPay) {
      state.failures += 1;
      console.error(`Call charge failed for session ${publicId}:`, err.message);
      if (state.failures < MAX_CONSECUTIVE_FAILURES) return;
    }

    const callsService = require("../modules/calls/calls.service");
    await callsService.endCall(
      publicId,
      "system",
      cannotPay ? END_REASONS.INSUFFICIENT_COINS : END_REASONS.BILLING_ERROR
    );
    return;
  }

  // The call ended some other way — stop the timer.
  if (!charge) {
    stopBilling(publicId);
    return;
  }

  io.to(`user:${userId}`).emit("call:billing-tick", {
    sessionPublicId: publicId,
    coinsDeducted: charge.coins,
    coinsRemaining: charge.userWallet.coins.toString(),
  });

  io.to(`rj:${rjId}`).emit("call:billing-tick", {
    sessionPublicId: publicId,
    ringsCredited: charge.rings,
    ringsBalance: charge.rjWallet.ringsBalance.toString(),
  });
}

function holdBilling(sessionPublicId, who) {
  activeTimers.get(sessionPublicId)?.holds.add(who);
}

function releaseBilling(sessionPublicId, who) {
  const state = activeTimers.get(sessionPublicId);
  if (!state) return;
  state.holds.delete(who);
  if (state.holds.size === 0 && state.due) {
    state.due = false;
    state.run();
  }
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
    failures: 0,
    holds: new Set(), // participants currently disconnected
    due: false, // a charge was postponed by a hold
  };

  activeTimers.set(session.publicId, state);

  async function runBillingTick() {
    if (state.inFlight) return;
    if (activeTimers.get(session.publicId) !== state) return;

    // Don't charge while someone is disconnected. Charged if they come back.
    if (state.holds.size > 0) {
      state.due = true;
      return;
    }

    state.inFlight = true;

    try {
      await billOneTick(io, session, state);
    } catch (err) {
      console.error(
        `Call billing tick failed for session ${session.publicId}:`,
        err.message
      );
    } finally {
      state.inFlight = false;
    }
  }

  state.run = runBillingTick;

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
  holdBilling,
  releaseBilling,
};