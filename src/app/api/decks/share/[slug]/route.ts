import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  cards,
  cardSets,
  collectionItems,
  customCollections,
  deckCards,
  decks,
  users,
} from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { toCardThumbUrl } from "@/lib/media-cache";
import { isBasicEnergy } from "@/lib/role-tagger";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const viewer = await getCurrentUser();

  const [deckRow] = await db
    .select({
      id: decks.id,
      name: decks.name,
      format: decks.format,
      playGuide: decks.playGuide,
      updatedAt: decks.updatedAt,
      authorUsername: users.username,
    })
    .from(decks)
    .innerJoin(users, eq(decks.userId, users.id))
    .where(and(eq(decks.shareSlug, slug), eq(decks.isPublicShare, true)))
    .limit(1);

  if (!deckRow) {
    return NextResponse.json({ error: "Shared deck not found" }, { status: 404 });
  }

  const cardRows = await db
    .select({
      cardId: deckCards.cardId,
      quantity: deckCards.quantity,
      roleLabel: deckCards.roleLabel,
      name: cards.name,
      localId: cards.localId,
      setId: cards.setId,
      setName: cardSets.name,
      ptcgoCode: cardSets.ptcgoCode,
      supertype: cards.supertype,
      subtypes: cards.subtypes,
      imageSmall: cards.imageSmall,
      localThumbPath: cards.localThumbPath,
    })
    .from(deckCards)
    .innerJoin(cards, eq(deckCards.cardId, cards.id))
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(eq(deckCards.deckId, deckRow.id));

  const viewerOwned = new Map<string, number>();
  if (viewer) {
    const colRows = await db
      .select({
        cardName: cards.name,
        quantity: collectionItems.quantity,
        isGraded: collectionItems.isGraded,
        excludeFromDecks: collectionItems.excludeFromDecks,
        customColExcludesDecks: customCollections.excludeFromDecks,
      })
      .from(collectionItems)
      .innerJoin(cards, eq(collectionItems.cardId, cards.id))
      .leftJoin(
        customCollections,
        eq(collectionItems.customCollectionId, customCollections.id)
      )
      .where(eq(collectionItems.userId, viewer.id));
    for (const r of colRows) {
      if (r.isGraded || r.excludeFromDecks || r.customColExcludesDecks) continue;
      const k = r.cardName.trim().toLowerCase();
      viewerOwned.set(k, (viewerOwned.get(k) ?? 0) + r.quantity);
    }
  }

  return NextResponse.json({
    deck: deckRow,
    cards: cardRows.map((c) => {
      const basicE = isBasicEnergy({
        name: c.name,
        supertype: c.supertype,
        subtypes: c.subtypes,
      });
      const ownedQty = viewer
        ? basicE && viewer.assumeUnlimitedBasicEnergy
          ? c.quantity
          : viewerOwned.get(c.name.trim().toLowerCase()) ?? 0
        : null;
      return {
        ...c,
        thumbUrl: toCardThumbUrl({
          setId: c.setId,
          cardId: c.cardId,
          localThumbPath: c.localThumbPath,
          imageSmall: c.imageSmall,
        }),
        viewerOwnedQty: ownedQty,
      };
    }),
  });
}
