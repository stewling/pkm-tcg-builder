import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import {
  cards,
  cardSets,
  collectionItems,
  users,
  userSettings,
} from "@/db/schema";
import { toCardThumbUrl } from "@/lib/media-cache";
import { resolveCardPriceRange, round2 } from "@/lib/pricing";

export const dynamic = "force-dynamic";

/**
 * Public read-only Trade Binder endpoint (no login required).
 * Returns ONLY cards the trainer explicitly marked with forTradeQty > 0 when sharing is enabled.
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const cleanSlug = (slug ?? "").trim().toLowerCase();
  if (!cleanSlug || cleanSlug.length > 60) {
    return NextResponse.json({ error: "Trade list not found" }, { status: 404 });
  }

  const [owner] = await db
    .select({
      userId: userSettings.userId,
      enabled: userSettings.tradeShareEnabled,
      username: users.username,
    })
    .from(userSettings)
    .innerJoin(users, eq(userSettings.userId, users.id))
    .where(eq(userSettings.tradeShareSlug, cleanSlug))
    .limit(1);

  if (!owner || !owner.enabled) {
    return NextResponse.json(
      { error: "This trade binder is private or does not exist." },
      { status: 404 }
    );
  }

  const rows = await db
    .select({
      id: collectionItems.id,
      cardId: collectionItems.cardId,
      variant: collectionItems.variant,
      condition: collectionItems.condition,
      language: collectionItems.language,
      isGraded: collectionItems.isGraded,
      gradingCompany: collectionItems.gradingCompany,
      gradeValue: collectionItems.gradeValue,
      slabValuePence: collectionItems.slabValuePence,
      forTradeQty: collectionItems.forTradeQty,
      binderTag: collectionItems.binderTag,
      cardName: cards.name,
      localId: cards.localId,
      setId: cards.setId,
      setName: cardSets.name,
      setSeries: cardSets.series,
      rarity: cards.rarity,
      types: cards.types,
      imageSmall: cards.imageSmall,
      localThumbPath: cards.localThumbPath,
      pricing: cards.pricing,
    })
    .from(collectionItems)
    .innerJoin(cards, eq(collectionItems.cardId, cards.id))
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(
      and(
        eq(collectionItems.userId, owner.userId),
        gt(collectionItems.forTradeQty, 0)
      )
    )
    .orderBy(desc(cards.priceAvgPence), desc(collectionItems.updatedAt));

  let totalCards = 0;
  let totalValueGbp = 0;

  const items = rows.map((r) => {
    totalCards += r.forTradeQty;
    const rawRange = resolveCardPriceRange(r.pricing, r.variant);
    const unitAvgGbp =
      r.isGraded && r.slabValuePence !== null && r.slabValuePence !== undefined
        ? round2(r.slabValuePence / 100)
        : rawRange?.avgGbp ?? null;
    const lineValueGbp =
      unitAvgGbp !== null ? round2(unitAvgGbp * r.forTradeQty) : null;
    if (lineValueGbp !== null) totalValueGbp += lineValueGbp;

    return {
      id: r.id,
      cardId: r.cardId,
      cardName: r.cardName,
      setId: r.setId,
      setName: r.setName,
      setSeries: r.setSeries,
      localId: r.localId,
      rarity: r.rarity,
      types: r.types,
      variant: r.variant,
      condition: r.condition,
      language: r.language || "EN",
      isGraded: r.isGraded,
      gradingCompany: r.gradingCompany,
      gradeValue: r.gradeValue,
      forTradeQty: r.forTradeQty,
      binderTag: r.binderTag,
      unitAvgGbp,
      lineValueGbp,
      thumbUrl: toCardThumbUrl({
        setId: r.setId,
        cardId: r.cardId,
        localThumbPath: r.localThumbPath,
        imageSmall: r.imageSmall,
      }),
    };
  });

  return NextResponse.json({
    trainer: owner.username,
    slug: cleanSlug,
    totalCards,
    uniqueEntries: items.length,
    totalValueGbp: round2(totalValueGbp),
    items,
  });
}
