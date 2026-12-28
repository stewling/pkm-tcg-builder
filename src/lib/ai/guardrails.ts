import { and, eq, gte, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { aiUsageLogs, userSettings } from "@/db/schema";
import { decryptSecret } from "@/lib/crypto";
import { env } from "@/lib/env";

export type AiActionType =
  | "scan"
  | "deck_generate"
  | "surprise_me"
  | "deck_tips"
  | "adapt_meta";

export interface GuardrailDecision {
  allowed: boolean;
  reason?: string;
  apiKey?: string;
  usedPersonalKey: boolean;
}

export interface BudgetSnapshot {
  burstCountLastMin: number;
  userDailyCount: number;
  globalDailyCount: number;
  globalMonthlyTokens: number;
}

export interface GuardrailLimits {
  burstPerMin: number;
  userDailyLimit: number;
  globalDailyLimit: number;
  globalMonthlyTokenBudget: number;
}

/**
 * Pure deterministic credit-protection evaluator (unit-tested in vitest).
 */
export function evaluateBudgetDecision(
  snapshot: BudgetSnapshot,
  limits: GuardrailLimits,
  options: { hasApiKey: boolean; usingPersonalKey: boolean }
): { allowed: boolean; reason?: string } {
  if (!options.hasApiKey) {
    return {
      allowed: false,
      reason:
        "AI API key is not configured on this server. Using local/offline mode instead.",
    };
  }

  if (snapshot.burstCountLastMin >= limits.burstPerMin) {
    return {
      allowed: false,
      reason: `Please slow down — max ${limits.burstPerMin} AI requests per minute.`,
    };
  }

  // Personal user API keys bypass shared server daily/monthly caps
  if (options.usingPersonalKey) {
    return { allowed: true };
  }

  if (snapshot.userDailyCount >= limits.userDailyLimit) {
    return {
      allowed: false,
      reason: `Daily personal AI limit reached (${limits.userDailyLimit}/day). Local/offline mode remains available.`,
    };
  }

  if (snapshot.globalDailyCount >= limits.globalDailyLimit) {
    return {
      allowed: false,
      reason:
        "Server daily AI safety limit reached. Falling back to local/offline mode.",
    };
  }

  if (snapshot.globalMonthlyTokens >= limits.globalMonthlyTokenBudget) {
    return {
      allowed: false,
      reason:
        "Monthly server AI token budget reached. Falling back to local/offline mode to protect credits.",
    };
  }

  return { allowed: true };
}

// Per-user per-action sliding-window burst limiter (1 minute)
const burstWindows = new Map<string, number[]>();

function countAndPeekBurst(userId: string, category: "scan" | "deck"): number {
  const key = `${userId}:${category}`;
  const cutoff = Date.now() - 60_000;
  const recent = (burstWindows.get(key) ?? []).filter((ts) => ts > cutoff);
  burstWindows.set(key, recent);
  return recent.length;
}

export function recordBurstHit(userId: string, category: "scan" | "deck"): void {
  const key = `${userId}:${category}`;
  const cutoff = Date.now() - 60_000;
  const recent = (burstWindows.get(key) ?? []).filter((ts) => ts > cutoff);
  recent.push(Date.now());
  burstWindows.set(key, recent);
}

/**
 * Checks whether a user is allowed to make an AI call under all server safety guardrails.
 */
export async function checkAiGuardrails(
  userId: string,
  actionType: AiActionType
): Promise<GuardrailDecision> {
  const isScan = actionType === "scan";
  const category = isScan ? "scan" : "deck";

  // Check if user configured an encrypted personal Gemini API key
  const [settingsRow] = await db
    .select({ encryptedCustomAiKey: userSettings.encryptedCustomAiKey })
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);

  const personalKey = settingsRow?.encryptedCustomAiKey
    ? decryptSecret(settingsRow.encryptedCustomAiKey)
    : null;

  const usingPersonalKey = Boolean(personalKey);
  const apiKey = personalKey || env.geminiApiKey;

  const now = new Date();
  const startOfDay = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  const startOfMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  );

  const actionCondition = isScan
    ? eq(aiUsageLogs.actionType, "scan")
    : ne(aiUsageLogs.actionType, "scan");

  const [userDailyRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(aiUsageLogs)
    .where(
      and(
        eq(aiUsageLogs.userId, userId),
        eq(aiUsageLogs.usedPersonalKey, false),
        actionCondition,
        gte(aiUsageLogs.createdAt, startOfDay)
      )
    );

  const [globalDailyRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(aiUsageLogs)
    .where(
      and(
        eq(aiUsageLogs.usedPersonalKey, false),
        actionCondition,
        gte(aiUsageLogs.createdAt, startOfDay)
      )
    );

  const [monthlyTokenRow] = await db
    .select({
      tokens: sql<number>`coalesce(sum(${aiUsageLogs.inputTokens} + ${aiUsageLogs.outputTokens}), 0)::int`,
    })
    .from(aiUsageLogs)
    .where(
      and(
        eq(aiUsageLogs.usedPersonalKey, false),
        gte(aiUsageLogs.createdAt, startOfMonth)
      )
    );

  const snapshot: BudgetSnapshot = {
    burstCountLastMin: countAndPeekBurst(userId, category),
    userDailyCount: userDailyRow?.count ?? 0,
    globalDailyCount: globalDailyRow?.count ?? 0,
    globalMonthlyTokens: monthlyTokenRow?.tokens ?? 0,
  };

  const limits: GuardrailLimits = {
    burstPerMin: isScan
      ? env.aiLimits.userBurstScansPerMin
      : env.aiLimits.userBurstDecksPerMin,
    userDailyLimit: isScan
      ? env.aiLimits.userDailyScanLimit
      : env.aiLimits.userDailyDeckLimit,
    globalDailyLimit: isScan
      ? env.aiLimits.globalDailyScanLimit
      : env.aiLimits.globalDailyDeckLimit,
    globalMonthlyTokenBudget: env.aiLimits.globalMonthlyTokenBudget,
  };

  const verdict = evaluateBudgetDecision(snapshot, limits, {
    hasApiKey: Boolean(apiKey),
    usingPersonalKey,
  });

  if (!verdict.allowed) {
    return {
      allowed: false,
      reason: verdict.reason,
      usedPersonalKey: usingPersonalKey,
    };
  }

  recordBurstHit(userId, category);
  return {
    allowed: true,
    apiKey,
    usedPersonalKey: usingPersonalKey,
  };
}

export async function logAiUsage(params: {
  userId: string;
  actionType: AiActionType;
  model: string;
  usedPersonalKey: boolean;
  inputTokens: number;
  outputTokens: number;
}): Promise<void> {
  await db.insert(aiUsageLogs).values({
    userId: params.userId,
    actionType: params.actionType,
    model: params.model,
    usedPersonalKey: params.usedPersonalKey,
    inputTokens: Math.max(0, Math.round(params.inputTokens)),
    outputTokens: Math.max(0, Math.round(params.outputTokens)),
  });
}
