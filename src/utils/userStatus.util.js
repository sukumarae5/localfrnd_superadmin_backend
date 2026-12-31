// Single rule for "may this account use the app?", shared by OTP login, token
// refresh, the HTTP auth middlewares and the socket handshake.
const { BLOCKED_STATUSES } = require("../modules/moderation/moderation.constants");

const isAccountBlocked = (user) => BLOCKED_STATUSES.includes(user.status);

module.exports = { isAccountBlocked };
