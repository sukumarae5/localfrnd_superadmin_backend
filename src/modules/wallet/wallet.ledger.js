// All-users coin ledger for the admin Coin Transactions page (read only).
const Joi = require("joi");
const { prisma } = require("../../config/database");
const ApiResponse = require("../../utils/apiresponse.util");
const { HTTP_STATUS } = require("../../constants");

const TYPES = ["credit", "debit", "refund", "bonus", "recharge"];
const CREDIT_TYPES = ["credit", "refund", "bonus", "recharge"];

const ledgerQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  search: Joi.string().trim().max(150),
  type: Joi.string().valid(...TYPES),
  direction: Joi.string().valid("credit", "debit"),
  status: Joi.string().valid("pending", "completed", "failed", "reversed"),
  dateFrom: Joi.date().iso(),
  dateTo: Joi.date().iso(),
});

function buildWhere({ search, type, direction, status, dateFrom, dateTo }) {
  const and = [];
  if (type) and.push({ type });
  if (direction) and.push({ type: direction === "debit" ? "debit" : { in: CREDIT_TYPES } });
  if (status) and.push({ status });
  if (dateFrom || dateTo) and.push({ createdAt: { ...(dateFrom && { gte: dateFrom }), ...(dateTo && { lte: dateTo }) } });
  if (search) {
    const or = [
      { user: { fullName: { contains: search, mode: "insensitive" } } },
      { user: { displayCode: { contains: search, mode: "insensitive" } } },
      { user: { mobileNumber: { contains: search } } },
      { referenceId: { contains: search, mode: "insensitive" } },
    ];
    const id = /^(?:txn-)?(\d{1,15})$/i.exec(search);
    if (id) or.push({ id: BigInt(id[1]) });
    and.push({ OR: or });
  }
  return { AND: and };
}

const sumCoins = async (where) => {
  const res = await prisma.walletTransaction.aggregate({ where, _sum: { coins: true } });
  const n = Number(res._sum.coins || 0);
  return Math.abs(n);
};

// Platform-wide totals (not affected by the table filters).
async function getStats() {
  const done = { status: "completed" };
  const since = new Date(Date.now() - 29 * 86400000);
  since.setUTCHours(0, 0, 0, 0);
  const count = (where) => prisma.walletTransaction.count({ where });

  const [total, completed, failed, refunds, adjustments, credits, debits, bonus, wallets, daily] = await Promise.all([
    count({}),
    count(done),
    count({ status: "failed" }),
    count({ type: "refund" }),
    count({ initiatedById: { not: null } }),
    sumCoins({ ...done, type: { in: CREDIT_TYPES } }),
    sumCoins({ ...done, type: "debit" }),
    sumCoins({ ...done, type: "bonus" }),
    prisma.userWallet.aggregate({ _sum: { coins: true } }),
    prisma.$queryRaw`SELECT to_char(created_at, 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
      FROM wallet_transactions WHERE created_at >= ${since} GROUP BY 1`,
  ]);

  const byDay = new Map(daily.map((d) => [d.day, d.count]));
  return {
    total,
    credits,
    debits,
    bonus,
    refunds,
    adjustments,
    circulating: Number(wallets._sum.coins || 0),
    successRate: completed + failed ? Number(((completed / (completed + failed)) * 100).toFixed(1)) : 0,
    daily: Array.from({ length: 30 }, (_, i) => {
      const date = new Date(since.getTime() + i * 86400000).toISOString().slice(0, 10);
      return { date, count: byDay.get(date) || 0 };
    }),
  };
}

async function listLedger(req, res, next) {
  try {
    const { page, limit, ...filters } = req.query;
    const where = buildWhere(filters);
    const [rows, total, stats] = await Promise.all([
      prisma.walletTransaction.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: { user: { select: { fullName: true, displayCode: true, avatarUrl: true } } },
      }),
      prisma.walletTransaction.count({ where }),
      getStats(),
    ]);
    const transactions = rows.map((t) => ({
      id: t.id.toString(),
      publicId: t.publicId,
      type: t.type,
      status: t.status,
      amount: Number(t.amount),
      coins: t.coins.toString(),
      description: t.description,
      referenceId: t.referenceId,
      paymentMethod: t.paymentMethod,
      createdAt: t.createdAt,
      user: t.user,
    }));
    const pagination = { page, limit, total, totalPages: Math.ceil(total / limit) };
    res.status(HTTP_STATUS.OK).json(new ApiResponse(HTTP_STATUS.OK, { transactions, pagination, stats }, "Transactions fetched successfully"));
  } catch (err) {
    next(err);
  }
}

module.exports = { ledgerQuerySchema, listLedger };
