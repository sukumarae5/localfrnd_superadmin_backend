// Conversation on a support request: the user in the app, the team in the dashboard.
const Joi = require("joi");
const { prisma } = require("../../config/database");
const push = require("../../services/push.service");
const ApiResponse = require("../../utils/apiresponse.util");
const ApiError = require("../../utils/apiError.util");

const replySchema = Joi.object({ message: Joi.string().trim().min(1).max(1000).required() });

const send = (res, data, status = 200) => res.status(status).json(new ApiResponse(status, data, "OK"));
const handle = (fn) => (req, res, next) => fn(req, res).catch(next);
const include = { messages: { orderBy: { createdAt: "asc" } } };

const serialize = (f) => ({
  id: f.id.toString(),
  ticketCode: f.ticketCode,
  subject: f.subject,
  message: f.message,
  status: f.status,
  resolutionNote: f.resolutionNote,
  createdAt: f.createdAt,
  messages: (f.messages || []).map((m) => ({
    id: m.id.toString(),
    fromSupport: m.adminId !== null,
    body: m.body,
    createdAt: m.createdAt,
  })),
});

// `where` limits users to their own requests.
async function find(id, where = {}) {
  if (!/^\d{1,15}$/.test(id)) throw new ApiError(404, "Request not found");
  const row = await prisma.userFeedback.findFirst({ where: { id: BigInt(id), ...where }, include });
  if (!row) throw new ApiError(404, "Request not found");
  return row;
}

const addMessage = (feedbackId, body, adminId, status) =>
  prisma.$transaction([
    prisma.feedbackMessage.create({ data: { feedbackId, body, adminId } }),
    prisma.userFeedback.update({ where: { id: feedbackId }, data: { status } }),
  ]);

const mine = (req) => ({ userId: BigInt(req.user.id) });

const listMine = handle(async (req, res) => {
  const rows = await prisma.userFeedback.findMany({ where: mine(req), include, orderBy: { updatedAt: "desc" }, take: 30 });
  send(res, { requests: rows.map(serialize) });
});

const getMine = handle(async (req, res) => send(res, serialize(await find(req.params.id, mine(req)))));

const replyMine = handle(async (req, res) => {
  const row = await find(req.params.id, mine(req));
  if (row.status === "closed") throw new ApiError(409, "This request is closed. Please send a new one.");
  await addMessage(row.id, req.body.message, null, "open");
  send(res, serialize(await find(req.params.id, mine(req))), 201);
});

const getThread = handle(async (req, res) => send(res, serialize(await find(req.params.id))));

const replyAsSupport = handle(async (req, res) => {
  const row = await find(req.params.id);
  if (row.status === "closed") throw new ApiError(409, "This request is closed. Change its status before replying.");
  await addMessage(row.id, req.body.message, BigInt(req.admin.adminId), "in_progress");

  // Tell the person in their notification list, and on their phone if push is set up.
  const note = `Support replied to ${row.ticketCode}. Open Help Center to read it.`;
  await prisma.userNotification
    .create({ data: { receiverId: row.userId, type: "announcement", message: note } })
    .catch((err) => console.error("Support notification failed:", err.message));
  push.sendToUser(row.userId, "Support replied", row.ticketCode).catch((err) => console.error("Push failed:", err.message));

  send(res, serialize(await find(req.params.id)), 201);
});

module.exports = { replySchema, listMine, getMine, replyMine, getThread, replyAsSupport };
