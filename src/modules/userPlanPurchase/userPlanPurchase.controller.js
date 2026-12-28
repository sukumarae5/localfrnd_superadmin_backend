const ApiResponse = require("../../utils/apiresponse.util");
const { HTTP_STATUS } = require("../../constants");
const service = require("./userPlanPurchase.service");

async function initiate(req, res, next) {
  try {
    const result = await service.initiatePlanPurchase(req.user.id, req.body.publicId, req.body.couponCode);
    res.status(HTTP_STATUS.CREATED).json(new ApiResponse(HTTP_STATUS.CREATED, result, "Razorpay order created"));
  } catch (error) { next(error); }
}

async function verify(req, res, next) {
  try {
    const result = await service.verifyPlanPurchase(req.user.id, req.body);
    res.status(HTTP_STATUS.OK).json(new ApiResponse(HTTP_STATUS.OK, result, result.message));
  } catch (error) { next(error); }
}

async function quote(req, res, next) {
  try {
    const data = await service.quotePlanPurchase(req.user.id, req.body.publicId, req.body.couponCode);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  quote, initiate, verify };
