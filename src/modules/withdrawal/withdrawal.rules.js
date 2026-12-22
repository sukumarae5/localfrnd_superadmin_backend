// Money rules for RJ withdrawals (rupees). Keep the app's withdrawUtils.js in step.
const MIN_WITHDRAWAL_ABOVE = 2;     // amount must be MORE than this
const PAN_KYC_REQUIRED_ABOVE = 200; // a single request above this needs verified PAN KYC

module.exports = { MIN_WITHDRAWAL_ABOVE, PAN_KYC_REQUIRED_ABOVE };
