// src/middleware/error.middleware.js
const ApiError = require("../utils/apiError.util");
const { HTTP_STATUS } = require("../constants");

// Catches any request that didn't match a route (mounted after all routes in app.js)
function notFoundHandler(req, res, next) {
  next(new ApiError(HTTP_STATUS.NOT_FOUND, `Route not found: ${req.method} ${req.originalUrl}`));
}

const BAD_INPUT = /invalid input syntax for type|Cannot convert .+ to a BigInt|out of range for type|Error creating UUID/i;

// Final error handler — must be registered LAST in app.js (4 args = Express error middleware)
function errorHandler(err, req, res, next) {
  // Never log the whole error object: HTTP client errors carry credentials.
  console.error(`[error] ${req.method} ${req.originalUrl.split("?")[0]} ${err.statusCode || err.code || ""} ${err.message}`);

  let statusCode = err.statusCode || HTTP_STATUS.INTERNAL_SERVER_ERROR;
  let message = err.message || "Internal server error";
  const details = err.details || null;

  // Translate common Prisma error codes into friendly, safe messages
  if (err.code === "P2002") {
    statusCode = HTTP_STATUS.CONFLICT;
    const field = err.meta?.target?.join(", ") || "field";
    message = `A record with this ${field} already exists`;
  } else if (err.code === "P2025") {
    statusCode = HTTP_STATUS.NOT_FOUND;
    message = "Record not found";
  } else if (err.code === "P2003") {
    statusCode = HTTP_STATUS.BAD_REQUEST;
    message = "Invalid reference to a related record";
  }

  // A malformed or out-of-range ID or value is the caller's mistake, not ours.
  const badInput =
    BAD_INPUT.test(err.message || "") ||
    (err.name === "PrismaClientValidationError" && /Argument `id` is missing|\bNaN\b/.test(err.message));
  if (!err.statusCode && badInput) {
    statusCode = HTTP_STATUS.BAD_REQUEST;
    message = "Invalid ID or value in the request";
  }

  // Never leak internal error details for unexpected (non-operational) errors
  if (statusCode === HTTP_STATUS.INTERNAL_SERVER_ERROR) {
    console.error(err.stack);
    if (process.env.NODE_ENV === "production") {
      message = "Internal server error";
    }
  }

  res.status(statusCode).json({
    success: false,
    message,
    ...(details ? { details } : {}),
  });
}

module.exports = { notFoundHandler, errorHandler };