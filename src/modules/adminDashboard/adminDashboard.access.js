// src/modules/adminDashboard/adminDashboard.access.js
//
// One place that decides what each admin role may SEE on the dashboard.
// Write/destructive actions keep their own requireRole() on the route.
//
//   super_admin / admin : everything, including money (revenue, payouts, coins)
//   support             : operations only (users, RJs, calls, queues) — no money
const { ADMIN_ROLES } = require("../../constants");

const FINANCIAL_ROLES = [ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ADMIN];
const CALL_CONTROL_ROLES = [ADMIN_ROLES.SUPER_ADMIN, ADMIN_ROLES.ADMIN];

function accessFor(role) {
  return {
    role: role || null,
    canViewFinancials: FINANCIAL_ROLES.includes(role),
    canForceEndCalls: CALL_CONTROL_ROLES.includes(role),
  };
}

module.exports = { accessFor, FINANCIAL_ROLES, CALL_CONTROL_ROLES };
