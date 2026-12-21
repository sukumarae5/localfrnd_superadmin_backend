const { HTTP_STATUS } = require("../../constants");
const ApiResponse = require("../../utils/apiresponse.util");
const service = require("./callMonitor.service");

const ok = (res, data, message) =>
  res.status(HTTP_STATUS.OK).json(new ApiResponse(HTTP_STATUS.OK, data, message));

async function live(req, res, next) {
  try { ok(res, await service.getLiveCalls(req.query), "Live calls"); } catch (e) { next(e); }
}
async function summary(req, res, next) {
  try { ok(res, await service.getSummary(), "Call summary"); } catch (e) { next(e); }
}
async function friendCalls(req, res, next) {
  try { ok(res, await service.listFriendCalls(req.query, req.admin.role), "Friend call history"); } catch (e) { next(e); }
}
async function friendCallDetail(req, res, next) {
  try { ok(res, await service.getFriendCallDetail(req.params.publicId, req.admin.role), "Friend call detail"); } catch (e) { next(e); }
}

async function forceEnd(req, res, next) {
  try {
    const r = await service.forceEndCall(req.params.publicId, req.admin);
    ok(res, r, r.alreadyEnded ? "Call had already ended" : "Call force-ended");
  } catch (e) { next(e); }
}

module.exports = { forceEnd, live, summary, friendCalls, friendCallDetail };
