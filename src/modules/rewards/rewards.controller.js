const rewardsService = require('./rewards.services');

async function claimDaily(req, res, next) {
  try {
    const userId = req.user?.id;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: 'User authentication required',
      });
    }

    
    const data = await rewardsService.claimDailyRewards(userId);

    return res.status(200).json({
      success: true,
      message: data.claimed
        ? 'Daily rewards credited successfully'
        : 'Daily reward was not credited',
      data,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { claimDaily };