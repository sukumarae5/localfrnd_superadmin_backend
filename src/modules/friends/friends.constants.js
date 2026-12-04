
const FRIENDSHIP_STATUS = {
  PENDING: "pending",
  ACCEPTED: "accepted",
  REJECTED: "rejected",
  CANCELLED: "cancelled",
  ENDED: "ended",
};

const FRIENDSHIP_HISTORY_ACTION = {
  REQUEST_SENT: "request_sent",
  REQUEST_ACCEPTED: "request_accepted",
  REQUEST_REJECTED: "request_rejected",
  REQUEST_CANCELLED: "request_cancelled",
  FRIENDSHIP_ENDED: "friendship_ended",
  REQUEST_RESENT: "request_resent",
};

module.exports = {
  FRIENDSHIP_STATUS,
  FRIENDSHIP_HISTORY_ACTION,
};
