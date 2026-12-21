const { HTTP_STATUS } = require("../../constants");
const ApiResponse = require("../../utils/apiresponse.util");
const service = require("./adminDashboard.service");

const ok = (res, data, message) =>
  res.status(HTTP_STATUS.OK).json(new ApiResponse(HTTP_STATUS.OK, data, message));

async function overview(req, res, next) { try { ok(res, await service.getOverview(req.admin.role), "Dashboard overview"); } catch (e) { next(e); } }
async function pending(req, res, next) { try { ok(res, await service.getPendingActions(req.admin.role), "Pending actions"); } catch (e) { next(e); } }
async function trends(req, res, next) { try { ok(res, await service.getTrends(req.query.days, req.admin.role), "Trends"); } catch (e) { next(e); } }
async function topRJs(req, res, next) { try { ok(res, await service.getTopRJs(req.query, req.admin.role), "Top RJs"); } catch (e) { next(e); } }

async function permissions(req, res, next) { try { ok(res, service.getAccess(req.admin.role), "Dashboard permissions"); } catch (e) { next(e); } }

module.exports = { permissions, overview, pending, trends, topRJs };
