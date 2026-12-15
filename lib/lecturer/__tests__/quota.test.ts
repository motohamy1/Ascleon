import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeQuestionHash, computeScopeHash } from "@/lib/lecturer/hash";
import {
  calculateDynamicCreditCost,
  PLAN_LIMITS,
  PLANS,
} from "@/lib/subscription-constants";

const mockConnectToDatabase = vi.fn().mockResolvedValue(undefined);
const mockGetUserPlanDetails = vi.fn();
const mockLectureSessionFindOne = vi.fn();
const mockUserUsageFindOneAndUpdate = vi.fn();

vi.mock("@/database/mongoose", () => ({
  connectToDatabase: mockConnectToDatabase,
}));

vi.mock("@/lib/subscription.server", () => ({
  getUserPlanDetails: mockGetUserPlanDetails,
}));

vi.mock("@/database/models/lecture-session.model", () => ({
  default: {
    findOne: mockLectureSessionFindOne,
  },
}));

vi.mock("@/database/models/user-usage.model", () => ({
  default: {
    findOneAndUpdate: mockUserUsageFindOneAndUpdate,
  },
}));

describe("Phase 1: Lecturer Hash, Pricing & Quota", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("computes page-only deterministic scopeHash and ignores topicTitle casing/edits", () => {
    const h1 = computeScopeHash("book_1", {
      type: "topic",
      topicTitle: "  DKA   Management ",
      startPage: 10,
      endPage: 25,
    });
    const h2 = computeScopeHash("book_1", {
      type: "range",
      topicTitle: "dka management",
      startPage: 25,
      endPage: 10,
    });
    const h3 = computeScopeHash("book_1", {
      type: "topic",
      topicTitle: "HHS Management",
      startPage: 10,
      endPage: 25,
    });
    const h4 = computeScopeHash("book_1", {
      type: "topic",
      topicTitle: "DKA Management",
      startPage: 10,
      endPage: 26,
    });

    expect(h1).toBe(h2);
    expect(h1).toBe(h3);
    expect(h1).toHaveLength(32);
    expect(h1).not.toBe(h4);
    expect(computeQuestionHash(" Why high K+? ")).toBe(
      computeQuestionHash("why  high k+?")
    );
  });

  it("calculates proportional lecturer_session credits capped at 15% of planMaxCredits and 0 when cached", () => {
    const stdCost = calculateDynamicCreditCost({
      feature: "lecturer_session",
      pageSpan: 20,
      planMaxCredits: PLAN_LIMITS[PLANS.STANDARD].maxCreditsPerMonth,
    });
    // base 4 + ceil(20/5)=4 => 8 <= floor(250*0.15)=37
    expect(stdCost.total).toBe(8);

    const cappedCost = calculateDynamicCreditCost({
      feature: "lecturer_session",
      pageSpan: 500,
      planMaxCredits: PLAN_LIMITS[PLANS.STANDARD].maxCreditsPerMonth,
    });
    expect(cappedCost.total).toBe(Math.floor(250 * 0.15));

    const cachedCost = calculateDynamicCreditCost({
      feature: "lecturer_session",
      pageSpan: 20,
      isCached: true,
      planMaxCredits: PLAN_LIMITS[PLANS.PRO].maxCreditsPerMonth,
    });
    expect(cachedCost.total).toBe(0);
  });

  it("allows FREE plan 1-topic trial and free replay, then blocks second topic with 403", async () => {
    const { checkAndClaimLecturerAccess } = await import("@/lib/usage.server");

    mockGetUserPlanDetails.mockResolvedValue({
      plan: PLANS.FREE,
      source: "free",
      isUnlimited: false,
    });

    // 1. First topic (no existing trial)
    mockLectureSessionFindOne.mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    });

    const first = await checkAndClaimLecturerAccess({
      clerkId: "user_1",
      bookId: "book_1",
      scopeHash: "hash_a",
      language: "en",
      pageSpan: 15,
      isCached: false,
    });
    expect(first).toMatchObject({
      allowed: true,
      isFreeTrial: true,
      isReplay: false,
      creditsCharged: 0,
    });

    // 2. Replay of same topic
    mockLectureSessionFindOne.mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        bookId: "book_1",
        scopeHash: "hash_a",
        language: "en",
      }),
    });

    const replay = await checkAndClaimLecturerAccess({
      clerkId: "user_1",
      bookId: "book_1",
      scopeHash: "hash_a",
      language: "en",
      pageSpan: 15,
      isCached: true,
    });
    expect(replay).toMatchObject({
      allowed: true,
      isFreeTrial: true,
      isReplay: true,
      creditsCharged: 0,
    });

    // 3. Second distinct topic -> 403 FREE_TRIAL_EXHAUSTED
    const secondTopic = await checkAndClaimLecturerAccess({
      clerkId: "user_1",
      bookId: "book_1",
      scopeHash: "hash_b",
      language: "en",
      pageSpan: 15,
      isCached: false,
    });
    expect(secondTopic).toMatchObject({
      allowed: false,
      statusCode: 403,
      errorCode: "FREE_TRIAL_EXHAUSTED",
    });
  });

  it("deducts creditsUsed (never voiceMinutesUsed) on STANDARD plan and returns 402 when exhausted", async () => {
    const { checkAndClaimLecturerAccess } = await import("@/lib/usage.server");

    mockGetUserPlanDetails.mockResolvedValue({
      plan: PLANS.STANDARD,
      source: "egypt_manual",
      isUnlimited: false,
    });

    // ensureMonthlyUsageDoc + consumeCredits calls
    mockUserUsageFindOneAndUpdate
      .mockResolvedValueOnce({
        creditsUsed: 10,
        voiceMinutesUsed: 5,
      })
      .mockResolvedValueOnce({
        creditsUsed: 17,
        voiceMinutesUsed: 5,
      });

    const ok = await checkAndClaimLecturerAccess({
      clerkId: "user_2",
      bookId: "book_1",
      scopeHash: "hash_a",
      language: "en",
      pageSpan: 15,
      isCached: false,
    });

    expect(ok).toMatchObject({
      allowed: true,
      isFreeTrial: false,
      creditsCharged: 7, // 4 + ceil(15/5)
    });
    expect(mockUserUsageFindOneAndUpdate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ clerkId: "user_2" }),
      { $inc: { creditsUsed: 7 } },
      { new: true }
    );

    // Exhausted credits -> 402
    mockUserUsageFindOneAndUpdate
      .mockResolvedValueOnce({
        creditsUsed: 248,
        voiceMinutesUsed: 5,
      })
      .mockResolvedValueOnce(null);

    const fail = await checkAndClaimLecturerAccess({
      clerkId: "user_2",
      bookId: "book_1",
      scopeHash: "hash_c",
      language: "en",
      pageSpan: 15,
      isCached: false,
    });

    expect(fail).toMatchObject({
      allowed: false,
      statusCode: 402,
      errorCode: "INSUFFICIENT_CREDITS",
    });
  });

  it("charges 0 credits on STANDARD/PRO cache hit", async () => {
    const { checkAndClaimLecturerAccess } = await import("@/lib/usage.server");

    mockGetUserPlanDetails.mockResolvedValue({
      plan: PLANS.PRO,
      source: "clerk",
      isUnlimited: false,
    });

    const hit = await checkAndClaimLecturerAccess({
      clerkId: "user_3",
      bookId: "book_1",
      scopeHash: "hash_a",
      language: "en",
      pageSpan: 20,
      isCached: true,
    });

    expect(hit).toMatchObject({
      allowed: true,
      isReplay: true,
      creditsCharged: 0,
    });
    expect(mockUserUsageFindOneAndUpdate).not.toHaveBeenCalled();
  });
});
