import { NextResponse } from "next/server";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  cards,
  cardSets,
  collectionItems,
  metaDeckCards,
  metaDecks,
} from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { toCardThumbUrl } from "@/lib/media-cache";
import { isBasicEnergy } from "@/lib/role-tagger";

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
      ptcgoCode: cardSets.ptcgoCode,
      supertype: cards.supertype,
      subtypes: cards.subtypes,
      imageSmall: cards.imageSmall,
      localThumbPath: cards.localThumbPath,
    })
    .from(metaDeckCards)
    .leftJoin(cards, eq(metaDeckCards.cardId, cards.id))
    .leftJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(inArray(metaDeckCards.metaDeckId, metaIds));

  // Fetch user's UNGRADED collection only (graded slabs strictly excluded!)
  const ownedUngradedByName = new Map<string, number>();
  const gradedNames = new Set<string>();

  if (user) {
    const colRows = await db
      .select({
        cardName: cards.name,
        isGraded: collectionItems.isGraded,
        quantity: collectionItems.quantity,
      })
      .from(collectionItems)
      .innerJoin(cards, eq(collectionItems.cardId, cards.id))
      .where(eq(collectionItems.userId, user.id));

    for (const r of colRows) {
      const k = r.cardName.trim().toLowerCase();
      if (r.isGraded) {
        gradedNames.add(k);
      } else {
        ownedUngradedByName.set(k, (ownedUngradedByName.get(k) ?? 0) + r.quantity);
      }
    }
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

      return {
        cardId: r.cardId,
        name: displayName,
        setName: r.setName ?? r.setCodeFallback ?? "",
        localId: r.localId ?? r.localIdFallback ?? "",
        ptcgoCode: r.ptcgoCode ?? "",
        quantity: r.quantity,
        roleLabel: r.roleLabel ?? "",
        ownedQty,
        missingQty,
        gradedOnlyHint: missingQty > 0 && gradedNames.has(key),
        thumbUrl:
          r.cardId && r.setId
            ? toCardThumbUrl({
                setId: r.setId,
                cardId: r.cardId,
                localThumbPath: r.localThumbPath,
                imageSmall: r.imageSmall,
              })
            : "/card-placeholder.svg",
      };
    });

    const pct = totalCards > 0 ? Math.round((ownedTotal / totalCards) * 100) : 0;

    return {
      ...m,
      totalCards,
      ownedTotal,
      missingTotal: Math.max(0, totalCards - ownedTotal),
      completionPercent: pct,
      cards: cardList,
    };
  });

  return NextResponse.json({ decks: enriched });
}
