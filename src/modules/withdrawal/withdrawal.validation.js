const Joi = require("joi");
const { WITHDRAWAL_STATUSES, REJECTION_CODES } = require("./withdrawal.constants");
const { PAYMENT_METHODS } = require("../wallet/wallet.constants");
const { MIN_WITHDRAWAL_ABOVE } = require("./withdrawal.rules");

const listWithdrawalsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).optional(),
  limit: Joi.number().integer().min(1).max(100).optional(),
  status: Joi.string().valid(...WITHDRAWAL_STATUSES).optional(),
  search: Joi.string().trim().max(150).optional(),
  category: Joi.string().trim().max(50).optional(),
  amountMin: Joi.number().min(0).optional(),
  amountMax: Joi.number().min(0).optional(),
  kycStatus: Joi.string().valid("unverified", "pending", "verified").optional(),
  paymentMethod: Joi.string().valid(...PAYMENT_METHODS).optional(),
});

const rejectSchema = Joi.object({
  rejectionCode: Joi.string().valid(...REJECTION_CODES).required(),
  rejectionReason: Joi.string().trim().max(500).required(),
});

const bulkIdsSchema = Joi.object({
  ids: Joi.array().items(Joi.string()).min(1).required(),
});

const bulkRejectSchema = bulkIdsSchema.keys({
  rejectionCode: Joi.string().valid(...REJECTION_CODES).required(),
  rejectionReason: Joi.string().trim().max(500).required(),
});

// ---- RJ-facing (mobile app) ----
// withdrawal.routes.js has imported these three since it was written —
// they just never existed here, which made every /withdrawals/mine* route
// throw "Cannot read properties of undefined (reading 'validate')" on every
// call. repository.createWithdrawalRequest() destructures
// { amount, method, vpa, bankAccountMasked, ifscCode } from the body, so
// those are the real fields the service layer expects.
const createWithdrawalSchema = Joi.object({
  amount: Joi.number().greater(MIN_WITHDRAWAL_ABOVE).precision(2).required(),
  method: Joi.string().valid("upi").required(),
  vpa: Joi.string().trim().max(150).pattern(/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/, "UPI ID").required(),
});

const submitPanSchema = Joi.object({
  pan: Joi.string().trim().uppercase().pattern(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "PAN").required(),
  nameAsPerPan: Joi.string().trim().min(2).max(100).required(),
});

const reviewPanSchema = Joi.object({
  decision: Joi.string().valid("verified", "rejected").required(),
  nameAsPerPan: Joi.string().trim().required(),
  reason: Joi.string().trim().max(500).when("decision", { is: "rejected", then: Joi.required() }),
});

const listMyWithdrawalsQuerySchema = Joi.object({
  status: Joi.string().valid(...WITHDRAWAL_STATUSES).optional(),
  page: Joi.number().integer().min(1).optional(),
  limit: Joi.number().integer().min(1).max(100).optional(),
});

const appealSchema = Joi.object({
  appealMessage: Joi.string().trim().min(10).max(1000).required(),
});

// Admin confirms the real bank / UPI transfer. The reference (UTR / transaction id)
// is required so every payout can be traced in the bank statement.
const markPaidSchema = Joi.object({
  paymentReference: Joi.string().trim().min(4).max(100).required(),
});

const markFailedSchema = Joi.object({
  failureReason: Joi.string().trim().min(5).max(500).required(),
});

module.exports = {
  submitPanSchema,
  reviewPanSchema,
  markPaidSchema,
  markFailedSchema,
  listWithdrawalsQuerySchema,
  rejectSchema,
  bulkIdsSchema,
  bulkRejectSchema,
  createWithdrawalSchema,
  listMyWithdrawalsQuerySchema,
  appealSchema,
};