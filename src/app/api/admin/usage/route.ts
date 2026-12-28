import { NextResponse } from "next/server";
import { desc, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { aiUsageLogs, cards, syncRuns, users } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import {
  getEffectiveAiLimits,
  resetAdminAiLimits,
  saveAdminAiLimits,
} from "@/lib/ai/guardrails";
import { getConfiguredServerAiTargets } from "@/lib/ai/providers";

export const dynamic = "force-dynamic";

const UpdateLimitsSchema = z.object({
  resetToDefaults: z.boolean().optional(),
  userDailyScanLimit: z.number().int().min(0).max(10_000).optional(),
  userDailyDeckLimit: z.number().int().min(0).max(1_000).optional(),
  userBurstScansPerMin: z.number().int().min(1).max(120).optional(),
  userBurstDecksPerMin: z.number().int().min(1).max(60).optional(),
  globalDailyScanLimit: z.number().int().min(0).max(100_000).optional(),
  globalDailyDeckLimit: z.number().int().min(0).max(10_000).optional(),
  globalMonthlyTokenBudget: z.number().int().min(0).max(500_000_000).optional(),
});

export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;

  const now = new Date();
  const startOfDay = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  const startOfMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  );

  const [monthlyTotals] = await db
    .select({
      calls: sql<number>`count(*)::int`,
      inputTokens: sql<number>`coalesce(sum(${aiUsageLogs.inputTokens}), 0)::int`,
      outputTokens: sql<number>`coalesce(sum(${aiUsageLogs.outputTokens}), 0)::int`,
    })
    .from(aiUsageLogs)
    .where(gte(aiUsageLogs.createdAt, startOfMonth));

  const todayByUser = await db
    .select({
      userId: aiUsageLogs.userId,
      username: users.username,
      scans: sql<number>`count(*) filter (where ${aiUsageLogs.actionType} = 'scan')::int`,
      decks: sql<number>`count(*) filter (where ${aiUsageLogs.actionType} <> 'scan')::int`,
      tokens: sql<number>`coalesce(sum(${aiUsageLogs.inputTokens} + ${aiUsageLogs.outputTokens}), 0)::int`,
    })
    .from(aiUsageLogs)
    .innerJoin(users, sql`${users.id} = ${aiUsageLogs.userId}`)
    .where(gte(aiUsageLogs.createdAt, startOfDay))
    .groupBy(aiUsageLogs.userId, users.username);

  const recentSyncs = await db
    .select()
    .from(syncRuns)
    .orderBy(desc(syncRuns.startedAt))
    .limit(10);

  const [catalogCounts] = await db
    .select({
      totalSets: sql<number>`(SELECT count(*)::int FROM card_sets)`,
      totalCards: sql<number>`(SELECT count(*)::int FROM cards)`,
      illustratedCards: sql<number>`(SELECT count(*)::int FROM cards WHERE image_small <> '')`,
      fingerprints: sql<number>`(SELECT count(*)::int FROM card_fingerprints)`,
      pricedCards: sql<number>`(SELECT count(*)::int FROM cards WHERE pricing IS NOT NULL)`,
    })
    .from(cards)
    .limit(1);

  const serverAiTargets = getConfiguredServerAiTargets();
  const { limits, defaults, hasOverrides } = await getEffectiveAiLimits();

  return NextResponse.json({
    aiConfigured: serverAiTargets.length > 0,
    aiProviders: serverAiTargets.map((t) => `${t.label} (${t.visionModel})`),
    limits,
    defaultLimits: defaults,
    hasLimitOverrides: hasOverrides,
    catalog: {
      totalSets: catalogCounts?.totalSets ?? 0,
      totalCards: catalogCounts?.totalCards ?? 0,
      illustratedCards: catalogCounts?.illustratedCards ?? 0,
      fingerprints: catalogCounts?.fingerprints ?? 0,
      pricedCards: catalogCounts?.pricedCards ?? 0,
    },
    monthly: {
      calls: monthlyTotals?.calls ?? 0,
      totalTokens:
        (monthlyTotals?.inputTokens ?? 0) + (monthlyTotals?.outputTokens ?? 0),
      budgetTokens: limits.globalMonthlyTokenBudget,
    },
    todayByUser,
    recentSyncs,
  });
}

export async function PATCH(req: Request) {
  const { error } = await requireAdmin();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = UpdateLimitsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid AI guardrail limits.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  if (parsed.data.resetToDefaults) {
    const result = await resetAdminAiLimits();
    return NextResponse.json({
      ok: true,
      limits: result.limits,
      defaultLimits: result.defaults,
      hasLimitOverrides: result.hasOverrides,
    });
  }

  const { resetToDefaults: _, ...partial } = parsed.data;
  const result = await saveAdminAiLimits(partial);
  return NextResponse.json({
    ok: true,
    limits: result.limits,
    defaultLimits: result.defaults,
    hasLimitOverrides: result.hasOverrides,
  });
}
