import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { connectToDatabase } from "@/database/mongoose";
import UserUsage from "@/database/models/user-usage.model";
import LectureSession from "@/database/models/lecture-session.model";
import getCurrentBillingPeriodStart, {
  calculateDynamicCreditCost,
  PLAN_LIMITS,
  PLANS,
  PlanType,
  UNLIMITED_PLAN_LIMITS,
} from "@/lib/subscription-constants";
import { getUserPlanDetails } from "@/lib/subscription.server";

export interface UsageCheckResult {
  allowed: boolean;
  plan: PlanType;
  used: number;
  limit: number;
  remaining: number;
  error?: string;
}

export interface VoiceBudgetResult {
  allowed: boolean;
  plan: PlanType;
  voiceMinutesUsed: number;
  voiceMinutesLimit: number;
  remainingMinutes: number;
  maxDurationPerSession: number;
  error?: string;
}

async function ensureMonthlyUsageDoc(clerkId: string, billingPeriodStart: Date) {
  await connectToDatabase();
  return UserUsage.findOneAndUpdate(
    { clerkId, billingPeriodStart },
    {
      $setOnInsert: {
        clerkId,
        billingPeriodStart,
        pagesUsed: 0,
        creditsUsed: 0,
        voiceMinutesUsed: 0,
      },
    },
    { upsert: true, new: true },
  );
}

export async function getUserUsageSummary(clerkId: string) {
  const planDetails = await getUserPlanDetails();
  const plan = planDetails.plan;
  const isUnlimited = Boolean(planDetails.isUnlimited);
  const limits = isUnlimited ? UNLIMITED_PLAN_LIMITS : PLAN_LIMITS[plan];
  const billingPeriodStart = getCurrentBillingPeriodStart();
  const doc = await ensureMonthlyUsageDoc(clerkId, billingPeriodStart);

  return {
    plan,
    isUnlimited,
    planDetails,
    limits,
    billingPeriodStart,
    usage: {
      pagesUsed: doc.pagesUsed,
      creditsUsed: doc.creditsUsed,
      voiceMinutesUsed: Number(doc.voiceMinutesUsed.toFixed(2)),
    },
  };
}

export async function consumeCredits(
  clerkId: string,
  amount: number,
): Promise<UsageCheckResult> {
  const cost = Math.max(0, Math.ceil(amount));
  const planDetails = await getUserPlanDetails();
  const plan = planDetails.plan;
  const isUnlimited = Boolean(planDetails.isUnlimited);
  const limits = isUnlimited ? UNLIMITED_PLAN_LIMITS : PLAN_LIMITS[plan];
  const limit = limits.maxCreditsPerMonth;
  const billingPeriodStart = getCurrentBillingPeriodStart();

  const existing = await ensureMonthlyUsageDoc(clerkId, billingPeriodStart);

  if (isUnlimited || cost === 0) {
    return {
      allowed: true,
      plan,
      used: existing.creditsUsed,
      limit,
      remaining: isUnlimited ? limit : Math.max(0, limit - existing.creditsUsed),
    };
  }

  const updated = await UserUsage.findOneAndUpdate(
    {
      clerkId,
      billingPeriodStart,
      creditsUsed: { $lte: limit - cost },
    },
    { $inc: { creditsUsed: cost } },
    { new: true },
  );

  if (!updated) {
    const remaining = Math.max(0, limit - existing.creditsUsed);
    const error =
      remaining > 0
        ? `This action requires ${cost} AI credits, but you only have ${remaining} remaining on your ${plan} plan (${existing.creditsUsed}/${limit} used). Try a narrower 1-page scope or upgrade your plan.`
        : `Monthly AI credit limit reached for your ${plan} plan (${limit} credits/month). Please upgrade your plan to continue.`;
    return {
      allowed: false,
      plan,
      used: existing.creditsUsed,
      limit,
      remaining,
      error,
    };
  }

  return {
    allowed: true,
    plan,
    used: updated.creditsUsed,
    limit,
    remaining: Math.max(0, limit - updated.creditsUsed),
  };
}

export async function consumePages(
  clerkId: string,
  pageCount: number,
): Promise<UsageCheckResult> {
  const pages = Math.max(1, Math.ceil(pageCount));
  const planDetails = await getUserPlanDetails();
  const plan = planDetails.plan;
  const isUnlimited = Boolean(planDetails.isUnlimited);
  const limits = isUnlimited ? UNLIMITED_PLAN_LIMITS : PLAN_LIMITS[plan];
  const limit = limits.maxPagesPerMonth;
  const billingPeriodStart = getCurrentBillingPeriodStart();

  const existing = await ensureMonthlyUsageDoc(clerkId, billingPeriodStart);

  if (isUnlimited) {
    return {
      allowed: true,
      plan,
      used: existing.pagesUsed,
      limit,
      remaining: limit,
    };
  }

  if (pages > limit) {
    return {
      allowed: false,
      plan,
      used: existing.pagesUsed,
      limit,
      remaining: Math.max(0, limit - existing.pagesUsed),
      error: `This file (${pages} pages) exceeds your ${plan} plan monthly limit of ${limit} pages. Please upgrade to process larger files.`,
    };
  }

  const updated = await UserUsage.findOneAndUpdate(
    {
      clerkId,
      billingPeriodStart,
      pagesUsed: { $lte: limit - pages },
    },
    { $inc: { pagesUsed: pages } },
    { new: true },
  );

  if (!updated) {
    return {
      allowed: false,
      plan,
      used: existing.pagesUsed,
      limit,
      remaining: Math.max(0, limit - existing.pagesUsed),
      error: `Monthly page limit reached for your ${plan} plan (${existing.pagesUsed}/${limit} pages used). Please upgrade to process more files.`,
    };
  }

  return {
    allowed: true,
    plan,
    used: updated.pagesUsed,
    limit,
    remaining: Math.max(0, limit - updated.pagesUsed),
  };
}

export async function refundCredits(clerkId: string, amount: number) {
  const credits = Math.max(0, Math.ceil(amount));
  if (credits <= 0) return;

  const billingPeriodStart = getCurrentBillingPeriodStart();
  await ensureMonthlyUsageDoc(clerkId, billingPeriodStart);
  await UserUsage.findOneAndUpdate(
    { clerkId, billingPeriodStart, creditsUsed: { $gte: credits } },
    { $inc: { creditsUsed: -credits } },
  );
}

export async function refundPages(clerkId: string, pageCount: number) {
  const pages = Math.max(0, Math.ceil(pageCount));
  if (pages <= 0) return;

  const billingPeriodStart = getCurrentBillingPeriodStart();
  await ensureMonthlyUsageDoc(clerkId, billingPeriodStart);
  await UserUsage.findOneAndUpdate(
    { clerkId, billingPeriodStart, pagesUsed: { $gte: pages } },
    { $inc: { pagesUsed: -pages } },
  );
}

export async function checkVoiceBudget(
  clerkId: string,
): Promise<VoiceBudgetResult> {
  const planDetails = await getUserPlanDetails();
  const plan = planDetails.plan;
  const isUnlimited = Boolean(planDetails.isUnlimited);
  const limits = isUnlimited ? UNLIMITED_PLAN_LIMITS : PLAN_LIMITS[plan];
  const billingPeriodStart = getCurrentBillingPeriodStart();
  const doc = await ensureMonthlyUsageDoc(clerkId, billingPeriodStart);

  if (isUnlimited) {
    return {
      allowed: true,
      plan,
      voiceMinutesUsed: Number(doc.voiceMinutesUsed.toFixed(2)),
      voiceMinutesLimit: limits.maxVoiceMinutesPerMonth,
      remainingMinutes: limits.maxVoiceMinutesPerMonth,
      maxDurationPerSession: limits.maxDurationPerSession,
    };
  }

  const remainingMinutes = Math.max(
    0,
    limits.maxVoiceMinutesPerMonth - doc.voiceMinutesUsed,
  );

  if (remainingMinutes <= 0.25) {
    return {
      allowed: false,
      plan,
      voiceMinutesUsed: Number(doc.voiceMinutesUsed.toFixed(2)),
      voiceMinutesLimit: limits.maxVoiceMinutesPerMonth,
      remainingMinutes: 0,
      maxDurationPerSession: 0,
      error: `You have reached the monthly live voice limit for your ${plan} plan (${limits.maxVoiceMinutesPerMonth} min/month). Please upgrade for more voice minutes.`,
    };
  }

  return {
    allowed: true,
    plan,
    voiceMinutesUsed: Number(doc.voiceMinutesUsed.toFixed(2)),
    voiceMinutesLimit: limits.maxVoiceMinutesPerMonth,
    remainingMinutes: Number(remainingMinutes.toFixed(2)),
    maxDurationPerSession: Math.max(
      1,
      Math.min(limits.maxDurationPerSession, Math.ceil(remainingMinutes)),
    ),
  };
}

export async function recordVoiceMinutes(
  clerkId: string,
  durationSeconds: number,
) {
  const minutes = Math.max(0, durationSeconds) / 60;
  if (minutes <= 0) return;

  const billingPeriodStart = getCurrentBillingPeriodStart();
  await ensureMonthlyUsageDoc(clerkId, billingPeriodStart);
  await UserUsage.findOneAndUpdate(
    { clerkId, billingPeriodStart },
    { $inc: { voiceMinutesUsed: Number(minutes.toFixed(2)) } },
  );
}

export function buildBillingErrorResponse(
  check: UsageCheckResult,
  requiredCredits?: number,
) {
  return NextResponse.json(
    {
      error: check.error,
      isBillingError: true,
      plan: check.plan,
      creditsUsed: check.used,
      creditLimit: check.limit,
      creditsRemaining: check.remaining,
      ...(typeof requiredCredits === "number" ? { requiredCredits } : {}),
    },
    { status: 402 },
  );
}

/**
 * Authenticates the request and optionally consumes AI credits.
 * Pass cost=0 to only authenticate and defer credit deduction (e.g. until cache miss).
 */
export async function requireAuthAndCredits(cost: number): Promise<
  | { ok: true; userId: string }
  | { ok: false; response: NextResponse }
> {
  const { userId } = await auth();
  if (!userId) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Authentication required. Please sign in to continue." },
        { status: 401 },
      ),
    };
  }

  if (cost > 0) {
    const check = await consumeCredits(userId, cost);
    if (!check.allowed) {
      return {
        ok: false,
        response: buildBillingErrorResponse(check, cost),
      };
    }
  }

  return { ok: true, userId };
}

export interface LecturerAccessResult {
  allowed: boolean;
  isFreeTrial: boolean;
  isReplay: boolean;
  creditsCharged: number;
  plan: PlanType;
  statusCode?: 402 | 403;
  errorCode?: "FREE_TRIAL_EXHAUSTED" | "INSUFFICIENT_CREDITS";
  error?: string;
}

export async function checkAndClaimLecturerAccess(params: {
  clerkId: string;
  bookId: string;
  scopeHash: string;
  language: string;
  pageSpan: number;
  isCached: boolean;
}): Promise<LecturerAccessResult> {
  const { clerkId, bookId, scopeHash, language, pageSpan, isCached } = params;
  await connectToDatabase();

  const planDetails = await getUserPlanDetails();
  const plan = planDetails.plan;
  const isUnlimited = Boolean(planDetails.isUnlimited);
  const limits = isUnlimited ? UNLIMITED_PLAN_LIMITS : PLAN_LIMITS[plan];

  if (!isUnlimited && plan === PLANS.FREE) {
    const existingTrial = await LectureSession.findOne({
      clerkId,
      isFreeTrial: true,
    }).lean();

    if (existingTrial) {
      const sameTopic =
        String(existingTrial.bookId) === String(bookId) &&
        existingTrial.scopeHash === scopeHash &&
        existingTrial.language === language;

      if (sameTopic) {
        return {
          allowed: true,
          isFreeTrial: true,
          isReplay: true,
          creditsCharged: 0,
          plan,
        };
      }

      return {
        allowed: false,
        isFreeTrial: true,
        isReplay: false,
        creditsCharged: 0,
        plan,
        statusCode: 403,
        errorCode: "FREE_TRIAL_EXHAUSTED",
        error:
          "Your Free plan includes 1 full AI Lecturer topic trial. Upgrade to unlock unlimited topics.",
      };
    }

    return {
      allowed: true,
      isFreeTrial: true,
      isReplay: false,
      creditsCharged: 0,
      plan,
    };
  }

  const breakdown = calculateDynamicCreditCost({
    feature: "lecturer_session",
    pageSpan,
    isCached,
    planMaxCredits: limits.maxCreditsPerMonth,
  });

  if (breakdown.total === 0) {
    return {
      allowed: true,
      isFreeTrial: false,
      isReplay: isCached,
      creditsCharged: 0,
      plan,
    };
  }

  const usage = await consumeCredits(clerkId, breakdown.total);
  if (!usage.allowed) {
    return {
      allowed: false,
      isFreeTrial: false,
      isReplay: false,
      creditsCharged: 0,
      plan,
      statusCode: 402,
      errorCode: "INSUFFICIENT_CREDITS",
      error: usage.error,
    };
  }

  return {
    allowed: true,
    isFreeTrial: false,
    isReplay: isCached,
    creditsCharged: breakdown.total,
    plan,
  };
}
