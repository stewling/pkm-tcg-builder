import { NextResponse } from "next/server";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  cards,
  cardSets,
  collectionItems,
  customCollections,
  metaDeckCards,
  metaDecks,
  wishlistItems,
} from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import {
  getCardHighResRelativePath,
  toCardThumbUrl,
  toMediaUrl,
} from "@/lib/media-cache";
import { isBasicEnergy } from "@/lib/role-tagger";
import {
  aggregateValuation,
  resolveCardPriceRange,
  round2,
} from "@/lib/pricing";

export const dynamic = "force-dynamic";

/**
 * Returns Popular & Current Meta decks with a live diff against the logged-in user's
 * strictly UNGRADED playable collection (showing owned %, needed cards & UK singles data).
 */
export async function GET() {
  const user = await getCurrentUser();

  const allMeta = await db
    .select()
    .from(metaDecks)
    .orderBy(asc(metaDecks.tier), asc(metaDecks.name));

  if (allMeta.length === 0) {
    return NextResponse.json({ decks: [] });
  }

  const metaIds = allMeta.map((m) => m.id);
  const allMetaCardRows = await db
    .select({
      metaDeckId: metaDeckCards.metaDeckId,
      cardId: metaDeckCards.cardId,
      cardNameFallback: metaDeckCards.cardNameFallback,
      setCodeFallback: metaDeckCards.setCodeFallback,
      localIdFallback: metaDeckCards.localIdFallback,
      quantity: metaDeckCards.quantity,
      roleLabel: metaDeckCards.roleLabel,
      cardName: cards.name,
      localId: cards.localId,
      setId: cards.setId,
      setName: cardSets.name,
      setSeries: cardSets.series,
      ptcgoCode: cardSets.ptcgoCode,
      supertype: cards.supertype,
      subtypes: cards.subtypes,
      hp: cards.hp,
      types: cards.types,
      evolvesFrom: cards.evolvesFrom,
      abilities: cards.abilities,
      attacks: cards.attacks,
      retreatCost: cards.retreatCost,
      regulationMark: cards.regulationMark,
      rarity: cards.rarity,
      roleTags: cards.roleTags,
      rulesText: cards.rulesText,
      imageSmall: cards.imageSmall,
      imageLarge: cards.imageLarge,
      localThumbPath: cards.localThumbPath,
      localHighResPath: cards.localHighResPath,
      pricing: cards.pricing,
    })
    .from(metaDeckCards)
    .leftJoin(cards, eq(metaDeckCards.cardId, cards.id))
    .leftJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(inArray(metaDeckCards.metaDeckId, metaIds));

  // Fetch user's UNGRADED collection only (graded slabs strictly excluded!)
  const ownedUngradedByName = new Map<string, number>();
  const gradedCountByName = new Map<string, number>();
  const wishCardIds = new Set<string>();

  if (user) {
    const colRows = await db
      .select({
        cardName: cards.name,
        isGraded: collectionItems.isGraded,
        excludeFromDecks: collectionItems.excludeFromDecks,
        customColExcludesDecks: customCollections.excludeFromDecks,
        quantity: collectionItems.quantity,
      })
      .from(collectionItems)
      .innerJoin(cards, eq(collectionItems.cardId, cards.id))
      .leftJoin(
        customCollections,
        eq(collectionItems.customCollectionId, customCollections.id)
      )
      .where(eq(collectionItems.userId, user.id));

    for (const r of colRows) {
      const k = r.cardName.trim().toLowerCase();
      if (r.isGraded || r.excludeFromDecks || r.customColExcludesDecks) {
        gradedCountByName.set(k, (gradedCountByName.get(k) ?? 0) + r.quantity);
      } else {
        ownedUngradedByName.set(k, (ownedUngradedByName.get(k) ?? 0) + r.quantity);
      }
    }

    const wishRows = await db
      .select({ cardId: wishlistItems.cardId })
      .from(wishlistItems)
      .where(eq(wishlistItems.userId, user.id));
    for (const w of wishRows) wishCardIds.add(w.cardId);
  }

  const cardsByMeta = new Map<string, typeof allMetaCardRows>();
  for (const row of allMetaCardRows) {
    const list = cardsByMeta.get(row.metaDeckId) ?? [];
    list.push(row);
    cardsByMeta.set(row.metaDeckId, list);
  }

  const enriched = allMeta.map((m) => {
    const rows = cardsByMeta.get(m.id) ?? [];
    let totalCards = 0;
    let ownedTotal = 0;

    const cardList = rows.map((r) => {
      const displayName = r.cardName ?? r.cardNameFallback;
      const key = displayName.trim().toLowerCase();
      const basicE = isBasicEnergy({
        name: displayName,
        supertype: r.supertype ?? (displayName.includes("Energy") ? "Energy" : "Pokemon"),
        subtypes: r.subtypes ?? [],
      });

      totalCards += r.quantity;
      const ownedQty = user
        ? basicE && user.assumeUnlimitedBasicEnergy
          ? r.quantity
          : Math.min(r.quantity, ownedUngradedByName.get(key) ?? 0)
        : 0;
      ownedTotal += ownedQty;
      const missingQty = Math.max(0, r.quantity - ownedQty);

      const thumbUrl =
        r.cardId && r.setId
          ? toCardThumbUrl({
              setId: r.setId,
              cardId: r.cardId,
              localThumbPath: r.localThumbPath,
              imageSmall: r.imageSmall,
            })
          : "/card-placeholder.svg";

      const highResUrl =
        r.cardId && r.setId && (r.imageLarge || r.imageSmall)
          ? toMediaUrl(
              r.localHighResPath ||
                getCardHighResRelativePath(r.setId, r.cardId)
            )
          : thumbUrl;

      const unitPrice = resolveCardPriceRange(r.pricing);
      const lineAvgGbp =
        unitPrice?.avgGbp !== null && unitPrice?.avgGbp !== undefined
          ? round2(unitPrice.avgGbp * r.quantity)
          : null;
      const missingAvgGbp =
        unitPrice?.avgGbp !== null && unitPrice?.avgGbp !== undefined && missingQty > 0
          ? round2(unitPrice.avgGbp * missingQty)
          : null;

      return {
        cardId: r.cardId,
        setId: r.setId ?? "",
        name: displayName,
        setName: r.setName ?? r.setCodeFallback ?? "",
        setSeries: r.setSeries ?? "",
        localId: r.localId ?? r.localIdFallback ?? "",
        ptcgoCode: r.ptcgoCode ?? "",
        supertype: r.supertype ?? "Pokemon",
        subtypes: r.subtypes ?? [],
        hp: r.hp ?? null,
        types: r.types ?? [],
        evolvesFrom: r.evolvesFrom ?? null,
        abilities: r.abilities ?? [],
        attacks: r.attacks ?? [],
        retreatCost: r.retreatCost ?? null,
        regulationMark: r.regulationMark ?? null,
        rarity: r.rarity ?? null,
        roleTags: r.roleTags ?? [],
        rulesText: r.rulesText ?? null,
        pricing: r.pricing ?? null,
        unitPrice,
        lineAvgGbp,
        missingAvgGbp,
        quantity: r.quantity,
        roleLabel: r.roleLabel ?? "",
        ownedQty,
        ownedGraded: gradedCountByName.get(key) ?? 0,
        missingQty,
        gradedOnlyHint: missingQty > 0 && (gradedCountByName.get(key) ?? 0) > 0,
        inWishlist: r.cardId ? wishCardIds.has(r.cardId) : false,
        thumbUrl,
        highResUrl,
      };
    });

    const pct = totalCards > 0 ? Math.round((ownedTotal / totalCards) * 100) : 0;
    const deckValuation = aggregateValuation(
      cardList.map((c) => ({ pricing: c.pricing, quantity: c.quantity }))
    );
    const missingValuation = aggregateValuation(
      cardList
        .filter((c) => c.missingQty > 0)
        .map((c) => ({ pricing: c.pricing, quantity: c.missingQty }))
    );

    return {
      ...m,
      totalCards,
      ownedTotal,
      missingTotal: Math.max(0, totalCards - ownedTotal),
      completionPercent: pct,
      deckValuation,
      missingValuation,
      cards: cardList,
    };
  });

  return NextResponse.json({ decks: enriched });
}
