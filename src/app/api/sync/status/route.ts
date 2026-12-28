import { NextResponse } from "next/server";
import { desc, eq, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { cardFingerprints, cards, cardSets, syncRuns } from "@/db/schema";

export const dynamic = "force-dynamic";

/**
 * Read-only endpoint displaying when the server's weekly sync last updated card, rules & meta data.
 * Regular users cannot trigger refreshes.
 */
export async function GET() {
  try {
    const [latest] = await db
      .select({
        completedAt: syncRuns.completedAt,
        startedAt: syncRuns.startedAt,
        status: syncRuns.status,
      })
      .from(syncRuns)
      .where(or(eq(syncRuns.status, "success"), eq(syncRuns.status, "partial")))
      .orderBy(desc(syncRuns.completedAt))
      .limit(1);

    const [counts] = await db
      .select({
        cards: sql<number>`(SELECT count(*)::int FROM cards)`,
        sets: sql<number>`(SELECT count(*)::int FROM card_sets)`,
        fingerprints: sql<number>`(SELECT count(*)::int FROM card_fingerprints)`,
      })
      .from(cardSets)
      .limit(1);

    // Fallback query if cardSets is empty
    const totalCards =
      counts?.cards ??
      (await db.select({ c: sql<number>`count(*)::int` }).from(cards))[0]?.c ??
      0;
    const totalSets = counts?.sets ?? 0;
    const totalFingerprints =
      counts?.fingerprints ??
      (
        await db
          .select({ c: sql<number>`count(*)::int` })
          .from(cardFingerprints)
      )[0]?.c ??
      0;

    return NextResponse.json({
      lastUpdatedAt: latest?.completedAt ?? latest?.startedAt ?? null,
      status: latest?.status ?? "pending",
      totalCards,
      totalSets,
      totalFingerprints,
    });
  } catch {
    return NextResponse.json({
      lastUpdatedAt: null,
      status: "unavailable",
      totalCards: 0,
      totalSets: 0,
      totalFingerprints: 0,
    });
  }
}
