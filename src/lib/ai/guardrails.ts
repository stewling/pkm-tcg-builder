import { and, eq, gte, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { aiUsageLogs, serverSettings, userSettings } from "@/db/schema";
import { decryptSecret } from "@/lib/crypto";
import { env } from "@/lib/env";
import {
  buildPersonalAiTarget,
  getConfiguredServerAiTargets,
  type ResolvedAiTarget,
} from "@/lib/ai/providers";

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
  targets: ResolvedAiTarget[];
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

export interface ServerAiLimitConfig {
  userDailyScanLimit: number;
  userDailyDeckLimit: number;
  userBurstScansPerMin: number;
  userBurstDecksPerMin: number;
  globalDailyScanLimit: number;
  globalDailyDeckLimit: number;
  globalMonthlyTokenBudget: number;
}

const AI_LIMITS_SETTING_KEY = "ai_limits";
let cachedOverrides: {
  loadedAt: number;
  overrides: Partial<ServerAiLimitConfig>;
} | null = null;

function clampInt(
  val: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  const n = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/**
 * Pure merger for .env defaults + admin DB overrides (unit-tested in vitest).
 */
export function mergeAiLimitsWithOverrides(
  defaults: ServerAiLimitConfig,
  overrides?: Partial<ServerAiLimitConfig> | null
): ServerAiLimitConfig {
  if (!overrides) return { ...defaults };
  return {
    userDailyScanLimit:
      overrides.userDailyScanLimit !== undefined
        ? clampInt(overrides.userDailyScanLimit, defaults.userDailyScanLimit, 0, 10_000)
        : defaults.userDailyScanLimit,
    userDailyDeckLimit:
      overrides.userDailyDeckLimit !== undefined
        ? clampInt(overrides.userDailyDeckLimit, defaults.userDailyDeckLimit, 0, 1_000)
        : defaults.userDailyDeckLimit,
    userBurstScansPerMin:
      overrides.userBurstScansPerMin !== undefined
        ? clampInt(overrides.userBurstScansPerMin, defaults.userBurstScansPerMin, 1, 120)
        : defaults.userBurstScansPerMin,
    userBurstDecksPerMin:
      overrides.userBurstDecksPerMin !== undefined
        ? clampInt(overrides.userBurstDecksPerMin, defaults.userBurstDecksPerMin, 1, 60)
        : defaults.userBurstDecksPerMin,
    globalDailyScanLimit:
      overrides.globalDailyScanLimit !== undefined
        ? clampInt(overrides.globalDailyScanLimit, defaults.globalDailyScanLimit, 0, 100_000)
        : defaults.globalDailyScanLimit,
    globalDailyDeckLimit:
      overrides.globalDailyDeckLimit !== undefined
        ? clampInt(overrides.globalDailyDeckLimit, defaults.globalDailyDeckLimit, 0, 10_000)
        : defaults.globalDailyDeckLimit,
    globalMonthlyTokenBudget:
      overrides.globalMonthlyTokenBudget !== undefined
        ? clampInt(
            overrides.globalMonthlyTokenBudget,
            defaults.globalMonthlyTokenBudget,
            0,
            500_000_000
          )
        : defaults.globalMonthlyTokenBudget,
  };
}

export async function getEffectiveAiLimits(): Promise<{
  limits: ServerAiLimitConfig;
  defaults: ServerAiLimitConfig;
  hasOverrides: boolean;
}> {
  const defaults: ServerAiLimitConfig = { ...env.aiLimits };
  const now = Date.now();
  if (cachedOverrides && now - cachedOverrides.loadedAt < 10_000) {
    return {
      limits: mergeAiLimitsWithOverrides(defaults, cachedOverrides.overrides),
      defaults,
      hasOverrides: Object.keys(cachedOverrides.overrides).length > 0,
    };
  }

  let overrides: Partial<ServerAiLimitConfig> = {};
  try {
    const [row] = await db
      .select({ value: serverSettings.value })
      .from(serverSettings)
      .where(eq(serverSettings.key, AI_LIMITS_SETTING_KEY))
      .limit(1);
    if (row?.value && typeof row.value === "object") {
      overrides = row.value as Partial<ServerAiLimitConfig>;
    }
  } catch {
    // Table may not exist yet in early startup or test environments
    overrides = {};
  }

  cachedOverrides = { loadedAt: now, overrides };
  return {
    limits: mergeAiLimitsWithOverrides(defaults, overrides),
    defaults,
    hasOverrides: Object.keys(overrides).length > 0,
  };
}

export async function saveAdminAiLimits(
  partial: Partial<ServerAiLimitConfig>
): Promise<{
  limits: ServerAiLimitConfig;
  defaults: ServerAiLimitConfig;
  hasOverrides: boolean;
}> {
  const current = await getEffectiveAiLimits();
  const next = mergeAiLimitsWithOverrides(current.limits, partial);

  await db
    .insert(serverSettings)
    .values({
      key: AI_LIMITS_SETTING_KEY,
      value: next as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: serverSettings.key,
      set: {
        value: next as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      },
    });

  cachedOverrides = { loadedAt: Date.now(), overrides: next };
  return {
    limits: next,
    defaults: current.defaults,
    hasOverrides: true,
  };
}

export async function resetAdminAiLimits(): Promise<{
  limits: ServerAiLimitConfig;
  defaults: ServerAiLimitConfig;
  hasOverrides: boolean;
}> {
  await db
    .delete(serverSettings)
    .where(eq(serverSettings.key, AI_LIMITS_SETTING_KEY));
  cachedOverrides = { loadedAt: Date.now(), overrides: {} };
  const defaults: ServerAiLimitConfig = { ...env.aiLimits };
  return {
    limits: defaults,
    defaults,
    hasOverrides: false,
  };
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

  // Check if user configured an encrypted personal AI provider + key (or Ollama URL)
  const [settingsRow] = await db
    .select({
      aiProvider: userSettings.aiProvider,
      encryptedCustomAiKey: userSettings.encryptedCustomAiKey,
    })
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);

  const personalKey = settingsRow?.encryptedCustomAiKey
    ? decryptSecret(settingsRow.encryptedCustomAiKey)
    : null;

  const usingPersonalKey = Boolean(personalKey);
  const targets: ResolvedAiTarget[] = personalKey
    ? [buildPersonalAiTarget(settingsRow?.aiProvider, personalKey)]
    : getConfiguredServerAiTargets();
  const apiKey = targets[0]?.apiKey ?? "";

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

  const { limits: serverLimits } = await getEffectiveAiLimits();
  const limits: GuardrailLimits = {
    burstPerMin: isScan
      ? serverLimits.userBurstScansPerMin
      : serverLimits.userBurstDecksPerMin,
    userDailyLimit: isScan
      ? serverLimits.userDailyScanLimit
      : serverLimits.userDailyDeckLimit,
    globalDailyLimit: isScan
      ? serverLimits.globalDailyScanLimit
      : serverLimits.globalDailyDeckLimit,
    globalMonthlyTokenBudget: serverLimits.globalMonthlyTokenBudget,
  };

  const verdict = evaluateBudgetDecision(snapshot, limits, {
    hasApiKey: targets.length > 0,
    usingPersonalKey,
  });

  if (!verdict.allowed) {
    return {
      allowed: false,
      reason: verdict.reason,
      targets: [],
      usedPersonalKey: usingPersonalKey,
    };
  }

  recordBurstHit(userId, category);
  return {
    allowed: true,
    apiKey,
    targets,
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
