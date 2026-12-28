import { eq, ilike, desc } from "drizzle-orm";
import { db } from "@/db";
import { cards, metaDecks, metaDeckCards, type DeckPlayGuide } from "@/db/schema";
import fallbackMetaDecks from "@/data/fallback-meta-decks.json";

interface RawMetaDeck {
  slug: string;
  name: string;
  archetype: string;
  format: string;
  tier: string;
  description: string;
  playGuide: DeckPlayGuide;
  cards: Array<{ name: string; quantity: number; role?: string }>;
}

/**
 * Resolves a card name to the best matching UK English printing in our local catalog
 * (preferring newer/Standard-legal printings when multiple exist).
 */
async function resolveBestCardId(cardName: string): Promise<{
  cardId: string | null;
  setId: string;
  localId: string;
}> {
  const exact = await db
    .select({
      id: cards.id,
      setId: cards.setId,
      localId: cards.localId,
      regulationMark: cards.regulationMark,
    })
    .from(cards)
    .where(ilike(cards.name, cardName))
    .orderBy(desc(cards.regulationMark), desc(cards.updatedAt))
    .limit(5);

  if (exact.length > 0) {
    return {
      cardId: exact[0].id,
      setId: exact[0].setId,
      localId: exact[0].localId,
    };
  }

  // Fallback for Basic Energy naming differences ("Basic Fire Energy" vs "Fire Energy")
  const altName = cardName.replace(/^Basic\s+/i, "");
  if (altName !== cardName) {
    const alt = await db
      .select({
        id: cards.id,
        setId: cards.setId,
        localId: cards.localId,
      })
      .from(cards)
      .where(ilike(cards.name, altName))
      .limit(1);
    if (alt[0]) {
      return {
        cardId: alt[0].id,
        setId: alt[0].setId,
        localId: alt[0].localId,
      };
    }
  }

  return { cardId: null, setId: "", localId: "" };
}

export async function syncMetaDecks(): Promise<number> {
  const decksList = fallbackMetaDecks as RawMetaDeck[];
  let updated = 0;

  for (const item of decksList) {
    const [upserted] = await db
      .insert(metaDecks)
      .values({
        slug: item.slug,
        name: item.name,
        archetype: item.archetype,
        format: item.format,
        tier: item.tier,
        description: item.description,
        playGuide: item.playGuide,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: metaDecks.slug,
        set: {
          name: item.name,
          archetype: item.archetype,
          format: item.format,
          tier: item.tier,
          description: item.description,
          playGuide: item.playGuide,
          updatedAt: new Date(),
        },
      })
      .returning({ id: metaDecks.id });

    if (!upserted) continue;

    await db
      .delete(metaDeckCards)
      .where(eq(metaDeckCards.metaDeckId, upserted.id));

    for (const c of item.cards) {
      const resolved = await resolveBestCardId(c.name);
      await db.insert(metaDeckCards).values({
        metaDeckId: upserted.id,
        cardId: resolved.cardId,
        cardNameFallback: c.name,
        setCodeFallback: resolved.setId,
        localIdFallback: resolved.localId,
        quantity: c.quantity,
        roleLabel: c.role ?? "",
      });
    }

    updated += 1;
  }

  return updated;
}
