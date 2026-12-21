const { ADMIN_ROLES } = require("../../constants");

const ALL = [ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ADMIN, ADMIN_ROLES.SUPPORT];
const MANAGERS = [ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ADMIN]; // approve/reject + money

// type -> who gets it, and which existing admin screen/API it opens.
// Money-related alerts go to super_admin/admin only (same rule as the dashboard).
const ALERT_TYPES = {
  rj_application:    { title: "New RJ application",        roles: MANAGERS, route: "/api/rj-applications" },
  kyc_submitted:     { title: "New KYC verification",      roles: ALL,      route: "/api/verification" },
  withdrawal_request:{ title: "New withdrawal request",    roles: MANAGERS, route: "/api/withdrawals" },
  withdrawal_appeal: { title: "Withdrawal appeal raised",  roles: MANAGERS, route: "/api/withdrawals" },
  chat_report:       { title: "New chat report",           roles: ALL,      route: "/api/moderation" },
  user_appeal:       { title: "New user appeal",           roles: ALL,      route: "/api/moderation/blocked" },
  feedback:          { title: "New feedback ticket",       roles: ALL,      route: "/api/feedback" },
};

const roomForRole = (role) => `admin-role:${role}`;

module.exports = { ALERT_TYPES, roomForRole };
