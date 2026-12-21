const { HTTP_STATUS } = require("../../constants");
const ApiResponse = require("../../utils/apiresponse.util");
const service = require("./adminAlerts.service");

const ok = (res, data, message) => res.status(HTTP_STATUS.OK).json(new ApiResponse(HTTP_STATUS.OK, data, message));

async function list(req, res, next) { try { ok(res, await service.listMine(req.admin.adminId, req.query), "Alerts"); } catch (e) { next(e); } }
async function unread(req, res, next) { try { ok(res, await service.unreadCount(req.admin.adminId), "Unread alerts"); } catch (e) { next(e); } }
async function read(req, res, next) { try { ok(res, await service.markRead(req.admin.adminId, req.body.ids), "Alerts marked read"); } catch (e) { next(e); } }

module.exports = { list, unread, read };
