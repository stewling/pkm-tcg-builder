import { NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { cards, cardSets, collectionItems } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { toSetAssetUrl } from "@/lib/media-cache";

export const dynamic = "force-dynamic";

/**
 * Lists all UK/English sets along with per-user Standard Set and Master Set completion counts.
 */
export async function GET() {
  const user = await getCurrentUser();

  const sets = await db
    .select()
    .from(cardSets)
    .orderBy(desc(cardSets.releaseDate), desc(cardSets.id));

  // Count distinct Master Set slots (each enabled variant per card) per set
  const masterTotalsRows = await db
    .select({
      setId: cards.setId,
      cardCount: sql<number>`count(*)::int`,
      masterSlots: sql<number>`coalesce(sum(
        GREATEST(1,
          (CASE WHEN (${cards.variants}->>'normal')::boolean IS TRUE THEN 1 ELSE 0 END) +
          (CASE WHEN (${cards.variants}->>'reverse')::boolean IS TRUE THEN 1 ELSE 0 END) +
          (CASE WHEN (${cards.variants}->>'holo')::boolean IS TRUE THEN 1 ELSE 0 END) +
          (CASE WHEN (${cards.variants}->>'firstEdition')::boolean IS TRUE THEN 1 ELSE 0 END) +
          (CASE WHEN (${cards.variants}->>'wPromo')::boolean IS TRUE THEN 1 ELSE 0 END)
        )
      ), 0)::int`,
    })
    .from(cards)
    .groupBy(cards.setId);

  const totalsMap = new Map(masterTotalsRows.map((r) => [r.setId, r]));

  const ownedProgress = new Map<
    string,
    { standardOwned: number; masterOwned: number; totalQty: number }
  >();

  if (user) {
    const userRows = await db
      .select({
        setId: cards.setId,
        standardOwned: sql<number>`count(DISTINCT ${collectionItems.cardId})::int`,
        masterOwned: sql<number>`count(DISTINCT (${collectionItems.cardId} || ':' || ${collectionItems.variant}))::int`,
        totalQty: sql<number>`coalesce(sum(${collectionItems.quantity}), 0)::int`,
      })
      .from(collectionItems)
      .innerJoin(cards, eq(collectionItems.cardId, cards.id))
      .where(eq(collectionItems.userId, user.id))
      .groupBy(cards.setId);

    for (const row of userRows) {
      ownedProgress.set(row.setId, {
        standardOwned: row.standardOwned,
        masterOwned: row.masterOwned,
        totalQty: row.totalQty,
      });
    }
  }

  // Only return sets that actually have at least 1 card in the database (hides empty Jumbo/Sample/W Promo stubs)
  const populatedSets = sets.filter((s) => (totalsMap.get(s.id)?.cardCount ?? 0) > 0);

  return NextResponse.json({
    sets: populatedSets.map((s) => {
      const totals = totalsMap.get(s.id);
      const progress = ownedProgress.get(s.id);
      const standardTotal = totals?.cardCount || s.totalCount || s.officialCount;
      const masterTotal = totals?.masterSlots || standardTotal;
      return {
        ...s,
        logoSrc: toSetAssetUrl({
          setId: s.id,
          kind: "logo",
          localPath: s.localLogoPath,
          remoteUrl: s.logoUrl,
        }),
        symbolSrc: toSetAssetUrl({
          setId: s.id,
          kind: "symbol",
          localPath: s.localSymbolPath,
          remoteUrl: s.symbolUrl,
        }),
        standardTotal,
        masterTotal,
        standardOwned: progress?.standardOwned ?? 0,
        masterOwned: progress?.masterOwned ?? 0,
        totalQty: progress?.totalQty ?? 0,
      };
    }),
  });
}
