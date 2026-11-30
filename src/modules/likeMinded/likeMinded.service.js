const ApiError = require("../../utils/apiError.util");
const { HTTP_STATUS } = require("../../constants");
const repository = require("./likeMinded.repository");
const presenceService = require("../../socket/presence.service");
const { prisma } = require("../../config/database");

const toIdSet = (values) => new Set(values.map((value) => String(value)));

const buildMatch = ({ candidate, interests, lifestyles, onlineType, onlineId, user, rj }) => {
  const matchedInterests = interests
    .filter((item) => item?.interestCategory && user.interestIds.has(String(item.interestCategory.id)))
    .map((item) => item.interestCategory.name);

  const matchedLifestyles = lifestyles
    .filter((item) => item?.lifestyle && user.lifestyleIds.has(String(item.lifestyle.id)))
    .map((item) => item.lifestyle.name);

  return {
    id: candidate.publicId,
    publicId: candidate.publicId,
    userId: candidate.publicId,
    rjId: rj?.publicId || null,
    name: candidate.fullName || "User",
    fullName: candidate.fullName || "User",
    avatarUrl: candidate.avatarUrl || null,
    profile_image: candidate.avatarUrl || null,
    bio: candidate.bio || null,
    isOnline: true,
    matchedInterests,
    matchedLifestyles,
    matchedInterestCount: matchedInterests.length,
    matchedLifestyleCount: matchedLifestyles.length,
    matchType:
      matchedInterests.length && matchedLifestyles.length
        ? "both"
        : matchedInterests.length
          ? "interest"
          : "lifestyle",
    _onlineType: onlineType,
    _onlineId: String(onlineId),
  };
};

const getLikeMindedUsers = async ({ userId, gender, limit = 10 }) => {
  const normalizedGender = String(gender || "").toLowerCase();
  if (!["male", "female"].includes(normalizedGender)) {
    throw new ApiError(HTTP_STATUS.FORBIDDEN, "Like-minded matching is available for male and female users only");
  }

  let viewerRjId = null;
  if (normalizedGender === "female") {
    const rj = await prisma.rJ.findUnique({
      where: { userId: BigInt(userId) },
      select: { id: true, deletedAt: true },
    });
    if (!rj || rj.deletedAt) {
      throw new ApiError(HTTP_STATUS.FORBIDDEN, "RJ profile not found for this female account");
    }
    viewerRjId = rj.id;
  }

  const preferences = await repository.getViewerPreferences({ userId, rjId: viewerRjId });
  const viewer = {
    interestIds: toIdSet(preferences.interestIds),
    lifestyleIds: toIdSet(preferences.lifestyleIds),
  };

  if (!preferences.interestIds.length && !preferences.lifestyleIds.length) {
    return { users: [], total: 0, viewerGender: normalizedGender, targetGender: normalizedGender === "male" ? "female" : "male" };
  }

  let candidates;
  if (normalizedGender === "male") {
    candidates = await repository.findMatchingRjs(preferences);
  } else {
    candidates = await repository.findMatchingMaleUsers(preferences);
  }

  const presenceType = normalizedGender === "male" ? "rj" : "user";
  const onlineChecks = await Promise.all(
    candidates.map(async (candidate) => {
      const targetUser = candidate.user || candidate;
      const presenceId = normalizedGender === "male" ? candidate.id : targetUser.id;
      const online = await presenceService.isOnline(presenceType, presenceId);
      if (!online) return null;

      const interestRows = normalizedGender === "male"
        ? candidate.interests
        : candidate.interests;
      const lifestyleRows = targetUser.userLifestyles || [];
      const match = buildMatch({
        candidate: targetUser,
        interests: interestRows,
        lifestyles: lifestyleRows,
        onlineType: presenceType,
        onlineId: presenceId,
        user: viewer,
        rj: normalizedGender === "male" ? candidate : null,
      });

      if (!match.matchedInterestCount && !match.matchedLifestyleCount) return null;
      return match;
    })
  );

  const users = onlineChecks
    .filter(Boolean)
    .sort((a, b) => {
      const scoreA = a.matchedInterestCount + a.matchedLifestyleCount;
      const scoreB = b.matchedInterestCount + b.matchedLifestyleCount;
      if (scoreB !== scoreA) return scoreB - scoreA;
      if (b.matchedInterestCount !== a.matchedInterestCount) return b.matchedInterestCount - a.matchedInterestCount;
      return a.name.localeCompare(b.name);
    })
    .slice(0, Number(limit) || 10)
    .map(({ _onlineType, _onlineId, ...item }) => item);

  return {
    users,
    total: users.length,
    viewerGender: normalizedGender,
    targetGender: normalizedGender === "male" ? "female" : "male",
  };
};

module.exports = { getLikeMindedUsers };
