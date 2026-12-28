import { NextResponse } from "next/server";
import { desc, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { aiUsageLogs, cardFingerprints, cards, cardSets, syncRuns, users } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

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

  return NextResponse.json({
    aiConfigured: Boolean(env.geminiApiKey),
    limits: env.aiLimits,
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
      budgetTokens: env.aiLimits.globalMonthlyTokenBudget,
    },
    todayByUser,
    recentSyncs,
  });
}
