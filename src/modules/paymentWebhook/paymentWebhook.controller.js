const ApiResponse = require("../../utils/apiresponse.util");
const { HTTP_STATUS } = require("../../constants");

const service = require("./paymentWebhook.service");

/*
Responds 200 once the event is handled. A temporary processing failure is
passed to the error handler so Razorpay retries (see the service).
*/
async function razorpay(req, res, next) {
  try {
    const result = await service.handleRazorpayEvent({
      payload: req.body,
      eventId: req.razorpayEventId,
      requestId: req.headers["x-request-id"] || `razorpay-${Date.now()}`,
      endpoint: req.originalUrl,
    });

    res
      .status(HTTP_STATUS.OK)
      .json(new ApiResponse(HTTP_STATUS.OK, result, "Webhook received"));
  } catch (error) {
    next(error);
  }
}

module.exports = { razorpay };
