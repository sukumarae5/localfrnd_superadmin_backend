// Row locks for balance changes. Call inside a transaction BEFORE reading the
// wallet, so that simultaneous changes queue up instead of overwriting each other.
const lockUserWallet = (tx, userId) =>
  tx.$queryRaw`SELECT user_id FROM user_wallets WHERE user_id = ${BigInt(userId)} FOR UPDATE`;

const lockRJWallet = (tx, rjId) =>
  tx.$queryRaw`SELECT rj_id FROM rj_wallets WHERE rj_id = ${BigInt(rjId)} FOR UPDATE`;

module.exports = { lockUserWallet, lockRJWallet };
