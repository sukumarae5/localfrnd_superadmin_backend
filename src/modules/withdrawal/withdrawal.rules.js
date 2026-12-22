// Money rules for RJ withdrawals (rupees). The app reads these from the rings
// summary API, so change them here (or in .env) and both sides follow.
const MIN_WITHDRAWAL_ABOVE = 2; // amount must be MORE than this

// A single request ABOVE this amount needs verified PAN KYC.
// Change it from .env: PAN_KYC_REQUIRED_ABOVE=100  (default 200)
const envLimit = Number(process.env.PAN_KYC_REQUIRED_ABOVE);
const PAN_KYC_REQUIRED_ABOVE = Number.isFinite(envLimit) && envLimit > MIN_WITHDRAWAL_ABOVE ? envLimit : 200;

module.exports = { MIN_WITHDRAWAL_ABOVE, PAN_KYC_REQUIRED_ABOVE };
