const express = require("express");

const healthRoutes = require("../modules/health/health.routes");
const authRoutes = require("../modules/auth/auth.routes");
const userRoutes = require("../modules/users/users.routes");
const languageRoutes = require("../modules/language/language.routes");
const verificationRoutes = require("../modules/verifications/verifications.routes");
const moderationRoutes = require("../modules/moderation/moderation.routes");
const plansRoutes = require("../modules/plans/plans.routes");
const offersRoutes = require("../modules/offers/offers.routes");
const walletRoutes = require("../modules/wallet/wallet.routes");
const activityRoutes = require("../modules/activity/activity.routes");
const feedbackRoutes = require("../modules/feedback/feedback.routes");
const feedbackUserRoutes = require("../modules/feedback/feedback.user.routes");
const userAuthRoutes = require("../modules/userAuth/userAuth.routes");
const userProfileRoutes = require("../modules/userProfile/userProfile.routes");
const rjProfileRoutes = require("../modules/rj/profile/rj.routes");
const {
  adminApplicationRouter,
  userApplicationRouter,
} = require("../modules/rj/application/application.routes");
const {
  rjRingsRouter,
  adminRingSettingsRouter,
} = require("../modules/rj/rings/rings.routes");
const rjStatusRoutes = require("../modules/rj/status/status.routes");
const rjEarningsRoutes = require("../modules/rj/earnings/earnings.routes");
const rjReviewRoutes = require("../modules/rj/reviews/review.routes");
const rjPerformanceRoutes = require("../modules/rj/performance/performance.routes");
const ratingRoutes = require("../modules/rating/rating.routes");
const adminRoutes = require("../modules/admin/admin.routes");
const interestCategoryRoutes = require("../modules/interestCategory/interestCategory.routes");
const userInterestRoutes = require("../modules/userInterest/userInterest.routes");
const rjInterestRoutes = require("../modules/rj/rjInterest/rjInterest.routes");
const avatarRoutes = require("../modules/avatar/avatar.routes");
const userAvatarRoutes = require("../modules/userAvatar/userAvatar.routes");
const withdrawalRoutes = require("../modules/withdrawal/withdrawal.routes");
const splashScreenRoutes = require("../modules/splashscreen/splashScreen.routes");
const bannersRoutes = require("../modules/banners/banners.routes");
const bannersPublicRoutes = require("../modules/banners/banners.public.routes");
const bankAccountRoutes = require("../modules/bankaccount/bankaccount.routes");
const userCoinRoutes = require("../modules/coinTransaction/userCoin.routes");
const userPlanPurchaseRoutes = require("../modules/userPlanPurchase/userPlanPurchase.routes");
const paymentsRoutes = require("../modules/payments/payments.routes");
const paymentGatewayRoutes = require("../modules/paymentGateway/paymentGateway.routes");
const refundsRoutes = require("../modules/refunds/refunds.routes");
const paymentLogsRoutes = require("../modules/paymentLogs/paymentLogs.routes");
const paymentWebhookRoutes = require("../modules/paymentWebhook/paymentWebhook.routes");
const presenceRoutes = require("../modules/presence/presence.routes");
const {
  rjCallsRouter,
  userCallsRouter,
  adminCallsRouter,
} = require("../modules/calls/calls.routes");
const { userFriendsRouter, rjFriendsRouter } = require("../modules/friends/friends.routes");
const { userNotificationsRouter, rjNotificationsRouter } = require("../modules/notifications/notification.routes");
const { userChatRouter, rjChatRouter } = require("../modules/chat/chat.routes");
const lifestyleCategoryRoutes = require("../modules/lifestyleCategory/lifestyleCategory.routes");
const userPhotoRoutes = require("../modules/userPhoto/userPhoto.routes");
const lifestyleRoutes = require("../modules/lifestyle/lifestyle.routes");
const friendCallRoutes = require("../modules/calls/friendCall/friendCall.routes");
const statusRoutes = require("../modules/status/status.routes");
const userLifestyleRoutes = require("../modules/userLifestyle/userLifestyle.routes");
const likeMindedRoutes = require("../modules/likeMinded/likeMinded.routes");
const {
  userChatOptionsRouter,
  rjChatOptionsRouter,
} = require("../modules/chatOptions/chatoptions.routes");
const cmsRoutes = require("../modules/cms/cms.routes");
const cmsPublicRoutes = require("../modules/cms/cms.public.routes");
const faqCategoryRoutes = require("../modules/faqCategory/faqCategory.routes");
const faqRoutes = require("../modules/faq/faq.routes");
const faqPublicRoutes = require("../modules/faq/faq.public.routes");
const {
  userBlocksRouter,
  rjBlocksRouter,
} = require("../modules/blocks/block.routes");

const rewardsRoutes = require("../modules/rewards/rewards.routes");
const callMonitorRoutes = require("../modules/callMonitor/callMonitor.routes");
const adminDashboardRoutes = require("../modules/adminDashboard/adminDashboard.routes");
const adminAlertsRoutes = require("../modules/adminAlerts/adminAlerts.routes");


const router = express.Router();

router.use("/health", healthRoutes);
router.use("/admins", adminRoutes);
router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/language", languageRoutes);
router.use("/verification", verificationRoutes);
router.use("/moderation", moderationRoutes);
router.use("/plans", plansRoutes);
router.use("/wallet", walletRoutes);
router.use("/activity", activityRoutes);
router.use("/feedback", feedbackRoutes);
router.use("/user/feedback", feedbackUserRoutes);
router.use("/admin/interest-categories", interestCategoryRoutes);
router.use("/user-interests", userInterestRoutes);
router.use("/rj-interests", rjInterestRoutes);
router.use("/user/auth", userAuthRoutes);
router.use("/user/profile", userProfileRoutes);
router.use("/user/photos", userPhotoRoutes);
router.use("/rj/calls", rjCallsRouter);
router.use("/user/blocks", userBlocksRouter);
router.use("/rj/blocks", rjBlocksRouter);
// These five MUST be registered before router.use("/rj", rjProfileRoutes)
// below. Express's router.use(path, ...) matches by prefix, so "/rj" alone
// would otherwise swallow every "/rj/friends/...", "/rj/notifications/...",
// "/rj/chat/...", "/rj/rings/..." and "/rj/bank-accounts/..." request first
// (running rjProfileRoutes' admin-only `authenticate` middleware — which has
// no path restriction of its own — before any of those routers even get a
// chance) — the exact bug that made /rj/friends/* and /rj/chat/* 401 with
// the ADMIN "Invalid or expired access token" error even though a real,
// valid RJ token was being sent. /rj/calls above was already correctly
// positioned ahead of "/rj" for the same reason; /rj/rings and
// /rj/bank-accounts were NOT — the RJ-facing routes under both (ring
// conversion history, and now the RJ bank-account self-service routes)
// were silently unreachable until this fix.
router.use("/rj/friends", rjFriendsRouter);
router.use("/rj/notifications", rjNotificationsRouter);
router.use("/rj/chat", rjChatRouter);
router.use("/rj/rings", rjRingsRouter);
router.use("/rj/bank-accounts", bankAccountRoutes);
router.use("/rj", rjProfileRoutes);
router.use("/rj/chatoptions", rjChatOptionsRouter);
router.use("/rj-applications", adminApplicationRouter);
router.use("/user/rj-applications", userApplicationRouter);
router.use("/admin/rj-ring-settings", adminRingSettingsRouter);
router.use("/rj-status", rjStatusRoutes);
router.use("/rj-earnings", rjEarningsRoutes);
router.use("/rj-review", rjReviewRoutes);
router.use("/rj-performance", rjPerformanceRoutes);
router.use("/rating", ratingRoutes);
router.use("/withdrawals", withdrawalRoutes);
router.use("/avatars", avatarRoutes);
router.use("/user", userAvatarRoutes);
router.use("/splash-screens", splashScreenRoutes);
router.use("/admin/banners", bannersRoutes);
router.use("/public/banners", bannersPublicRoutes);
router.use("/user/coins", userCoinRoutes);
router.use("/user/plans", userPlanPurchaseRoutes);
router.use("/admin/announcements", require("../modules/announcements/announcements.routes"));
router.use("/recharge-offers", offersRoutes);
router.use("/offers", require("../modules/offers/offers.public.routes"));
router.use("/payments", paymentsRoutes);

router.use("/payment-gateways", paymentGatewayRoutes);
router.use("/refunds", refundsRoutes);
router.use("/payment-logs", paymentLogsRoutes);
router.use("/webhooks", paymentWebhookRoutes);
router.use("/presence", presenceRoutes);
router.use("/user/calls", userCallsRouter);
router.use("/admin/calls", adminCallsRouter);
router.use("/admin/call-monitor", callMonitorRoutes);
router.use("/admin/dashboard", adminDashboardRoutes);
router.use("/admin/alerts", adminAlertsRoutes);
router.use("/admin/social", require("../modules/adminSocial/adminSocial.routes"));
router.use("/user/friends", userFriendsRouter);
router.use("/user/notifications", userNotificationsRouter);
router.use("/user/chat", userChatRouter);
router.use("/user/chatoptions", userChatOptionsRouter);
router.use("/admin/lifestyle-categories", lifestyleCategoryRoutes);
router.use("/friend-calls", friendCallRoutes);
// Social status (24h, friends-only). NOT the RJ presence module (/rj-status).
router.use("/status", statusRoutes);
router.use("/admin/lifestyles", lifestyleRoutes);

router.use("/user-lifestyles", userLifestyleRoutes);
router.use("/like-minded", likeMindedRoutes);

// CMS: About Us / Privacy Policy / Terms & Conditions / Contact Us page content
router.use("/admin/cms", cmsRoutes);
router.use("/public/cms", cmsPublicRoutes);

// FAQ
router.use("/admin/faq-categories", faqCategoryRoutes);
router.use("/admin/faqs", faqRoutes);
router.use("/public/faq", faqPublicRoutes);

router.use("/rewards", rewardsRoutes);

module.exports = router;