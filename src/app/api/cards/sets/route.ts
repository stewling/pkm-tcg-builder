import { NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { cards, cardSets, collectionItems } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { getSetAssetRelativePath, toSetAssetUrl } from "@/lib/media-cache";
import { round2 } from "@/lib/pricing";

export const dynamic = "force-dynamic";

/**
 * Lists all UK/English sets along with per-user Standard Set and Master Set completion counts,
 * total set market value (GBP), and estimated UK GBP cost to finish missing cards.
 */
export async function GET() {
  const user = await getCurrentUser();

  const sets = await db
    .select()
    .from(cardSets)
    .orderBy(desc(cardSets.releaseDate), desc(cardSets.id));

  // Count distinct Standard cards, Master Set slots, and total UK GBP avg value per set
  const masterTotalsRows = await db
    .select({
      setId: cards.setId,
      cardCount: sql<number>`count(*)::int`,
      reverseTotal: sql<number>`count(*) filter (where (${cards.variants}->>'reverse')::boolean IS TRUE)::int`,
      pricedCardCount: sql<number>`count(*) filter (where ${cards.priceAvgPence} IS NOT NULL)::int`,
      setValuePence: sql<number>`coalesce(sum(${cards.priceAvgPence}), 0)::int`,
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
    {
      standardOwned: number;
      masterOwned: number;
      reverseOwned: number;
      totalQty: number;
      ownedUniqueValuePence: number;
    }
  >();

  if (user) {
    const userRows = await db
      .select({
        setId: cards.setId,
        standardOwned: sql<number>`count(DISTINCT ${collectionItems.cardId})::int`,
        masterOwned: sql<number>`count(DISTINCT (${collectionItems.cardId} || ':' || ${collectionItems.variant}))::int`,
        reverseOwned: sql<number>`count(DISTINCT CASE WHEN ${collectionItems.variant} = 'reverse' AND (${cards.variants}->>'reverse')::boolean IS TRUE THEN ${collectionItems.cardId} END)::int`,
        totalQty: sql<number>`coalesce(sum(${collectionItems.quantity}), 0)::int`,
      })
      .from(collectionItems)
      .innerJoin(cards, eq(collectionItems.cardId, cards.id))
      .where(eq(collectionItems.userId, user.id))
      .groupBy(cards.setId);

    // Compute unique owned card value per set (for accurate missing-cost-to-complete calculation)
    const ownedValueRows = await db.execute<{
      set_id: string;
      owned_pence: number;
    }>(sql`
      SELECT c.set_id, COALESCE(SUM(c.price_avg_pence), 0)::int AS owned_pence
      FROM cards c
      WHERE EXISTS (
        SELECT 1 FROM collection_items ci
        WHERE ci.user_id = ${user.id} AND ci.card_id = c.id AND ci.quantity > 0
      )
      GROUP BY c.set_id
    `);
    const ownedPenceMap = new Map<string, number>();
    for (const r of ownedValueRows.rows) {
      ownedPenceMap.set(r.set_id, Number(r.owned_pence) || 0);
    }

    for (const row of userRows) {
      ownedProgress.set(row.setId, {
        standardOwned: row.standardOwned,
        masterOwned: row.masterOwned,
        reverseOwned: row.reverseOwned,
        totalQty: row.totalQty,
        ownedUniqueValuePence: ownedPenceMap.get(row.setId) ?? 0,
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
      const reverseTotal = totals?.reverseTotal ?? 0;
      const reverseOwned = progress?.reverseOwned ?? 0;
      const missingReverseCount = Math.max(0, reverseTotal - reverseOwned);
      const setValuePence = totals?.setValuePence ?? 0;
      const ownedUniquePence = progress?.ownedUniqueValuePence ?? 0;
      const missingCostPence = Math.max(0, setValuePence - ownedUniquePence);
      const hasPricing = (totals?.pricedCardCount ?? 0) > 0;

      return {
        ...s,
        logoSrc: s.localLogoPath
          ? `/api/media/${s.localLogoPath.replace(/^\/+/, "")}`
          : `/api/media/${getSetAssetRelativePath(s.id, "logo")}`,
        symbolSrc: toSetAssetUrl({
          setId: s.id,
          kind: "symbol",
          localPath: s.localSymbolPath,
          remoteUrl: s.symbolUrl,
        }),
        standardTotal,
        masterTotal,
        reverseTotal,
        reverseOwned,
        missingReverseCount,
        standardOwned: progress?.standardOwned ?? 0,
        masterOwned: progress?.masterOwned ?? 0,
        totalQty: progress?.totalQty ?? 0,
        setValueGbp: hasPricing ? round2(setValuePence / 100) : null,
        ownedValueGbp: hasPricing ? round2(ownedUniquePence / 100) : null,
        missingCostGbp: hasPricing ? round2(missingCostPence / 100) : null,
      };
    }),
  });
}
