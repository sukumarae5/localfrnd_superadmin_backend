const express = require("express");
const { authenticateUser } = require("../../middleware/Userauth.middleware");
const ApiResponse = require("../../utils/apiresponse.util");
const { HTTP_STATUS } = require("../../constants");
const repo = require("./offers.repository");

const router = express.Router();
router.use(authenticateUser);

// Live offers for the mobile app. Coupon codes are left out until purchase accepts them.
router.get("/", async (req, res, next) => {
  try {
    const rows = await repo.listLiveOffers();
    const offers = rows
      .filter((o) => !o.maxRedemptions || o.redemptionsCount < o.maxRedemptions)
      .map((o) => ({
        publicId: o.publicId,
        title: o.name,
        description: o.description,
        imageUrl: o.bannerImageUrl,
        offerType: o.offerType,
        discountType: o.discountType,
        discountValue: o.discountValue,
        minPurchaseAmount: o.minPurchaseAmount,
        applicableToAll: o.applicableToAll,
        applicablePlanIds: o.applicablePlanIds,
        endAt: o.endAt,
        targetAudience: "MALE", // only male users buy recharge plans
      }));
    res.status(HTTP_STATUS.OK).json(new ApiResponse(HTTP_STATUS.OK, { offers }, "Offers fetched successfully"));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
