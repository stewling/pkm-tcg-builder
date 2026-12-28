import { NextResponse } from "next/server";
import { and, desc, eq, gt, ilike } from "drizzle-orm";
import { db } from "@/db";
import { cards, cardSets, collectionItems } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import {
  getCardHighResRelativePath,
  toCardThumbUrl,
  toMediaUrl,
  toPokedexArtworkUrl,
} from "@/lib/media-cache";
import {
  matchCardNameToDexIds,
  NATIONAL_POKEDEX,
  POKEDEX_GENERATIONS,
} from "@/lib/pokedex";
import { resolveCardPriceRange } from "@/lib/pricing";

export const dynamic = "force-dynamic";

export async function GET() {
  const { user, error } = await requireUser();
  if (error) return error;

  const ownedPokemonRows = await db
    .select({
      itemId: collectionItems.id,
      cardId: collectionItems.cardId,
      variant: collectionItems.variant,
      condition: collectionItems.condition,
      isGraded: collectionItems.isGraded,
      isFavorite: collectionItems.isFavorite,
      gradingCompany: collectionItems.gradingCompany,
      gradeValue: collectionItems.gradeValue,
      quantity: collectionItems.quantity,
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
    .from(collectionItems)
    .innerJoin(cards, eq(collectionItems.cardId, cards.id))
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(
      and(
        eq(collectionItems.userId, user.id),
        gt(collectionItems.quantity, 0),
        ilike(cards.supertype, "pokemon")
      )
    )
    .orderBy(desc(collectionItems.isFavorite), desc(cardSets.releaseDate));

  type PokedexOwnedCard = {
    itemId: string;
    cardId: string;
    cardName: string;
    localId: string;
    setId: string;
    setName: string;
    setSeries: string;
    ptcgoCode: string | null;
    supertype: string;
    subtypes: string[];
    hp: number | null;
    types: string[];
    evolvesFrom: string | null;
    abilities: typeof ownedPokemonRows[number]["abilities"];
    attacks: typeof ownedPokemonRows[number]["attacks"];
    retreatCost: number | null;
    regulationMark: string | null;
    rarity: string | null;
    roleTags: string[];
    rulesText: string | null;
    variant: string;
    condition: string;
    isGraded: boolean;
    isFavorite: boolean;
    gradingCompany: string | null;
    gradeValue: string | null;
    quantity: number;
    pricing: typeof ownedPokemonRows[number]["pricing"];
    avgGbp: number | null;
    thumbUrl: string;
    highResUrl: string;
  };

  const byDex = new Map<number, PokedexOwnedCard[]>();
  let totalPokemonCopies = 0;
  const uniqueCardIds = new Set<string>();

  for (const r of ownedPokemonRows) {
    totalPokemonCopies += r.quantity;
    uniqueCardIds.add(r.cardId);

    const dexIds = matchCardNameToDexIds(r.cardName, r.supertype);
    if (dexIds.length === 0) continue;

    const thumbUrl = toCardThumbUrl({
      setId: r.setId,
      cardId: r.cardId,
      localThumbPath: r.localThumbPath,
      imageSmall: r.imageSmall,
    });
    const highResUrl =
      r.imageLarge || r.imageSmall
        ? toMediaUrl(
            r.localHighResPath || getCardHighResRelativePath(r.setId, r.cardId)
          )
        : thumbUrl;
    const priceRange = resolveCardPriceRange(r.pricing, r.variant);

    const cardEntry: PokedexOwnedCard = {
      itemId: r.itemId,
      cardId: r.cardId,
      cardName: r.cardName,
      localId: r.localId,
      setId: r.setId,
      setName: r.setName,
      setSeries: r.setSeries,
      ptcgoCode: r.ptcgoCode,
      supertype: r.supertype,
      subtypes: r.subtypes,
      hp: r.hp,
      types: r.types,
      evolvesFrom: r.evolvesFrom,
      abilities: r.abilities,
      attacks: r.attacks,
      retreatCost: r.retreatCost,
      regulationMark: r.regulationMark,
      rarity: r.rarity,
      roleTags: r.roleTags,
      rulesText: r.rulesText,
      variant: r.variant,
      condition: r.condition,
      isGraded: r.isGraded,
      isFavorite: r.isFavorite,
      gradingCompany: r.gradingCompany,
      gradeValue: r.gradeValue,
      quantity: r.quantity,
      pricing: r.pricing ?? null,
      avgGbp: priceRange?.avgGbp ?? null,
      thumbUrl,
      highResUrl,
    };

    for (const dexId of dexIds) {
      const list = byDex.get(dexId) ?? [];
      list.push(cardEntry);
      byDex.set(dexId, list);
    }
  }

  const genCaughtCounts = new Map<number, number>();
  let totalCaught = 0;

  const entries = NATIONAL_POKEDEX.map((sp) => {
    const ownedCards = byDex.get(sp.dexId) ?? [];
    const caught = ownedCards.length > 0;
    if (caught) {
      totalCaught += 1;
      genCaughtCounts.set(
        sp.generation,
        (genCaughtCounts.get(sp.generation) ?? 0) + 1
      );
    }

    // Pick best cover card: Favourite -> highest GBP value -> has real artwork -> first
    let coverCard: PokedexOwnedCard | null = null;
    if (ownedCards.length > 0) {
      coverCard = [...ownedCards].sort((a, b) => {
        if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
        const aArt = a.thumbUrl !== "/card-placeholder.svg" ? 1 : 0;
        const bArt = b.thumbUrl !== "/card-placeholder.svg" ? 1 : 0;
        if (aArt !== bArt) return bArt - aArt;
        const aVal = a.avgGbp ?? -1;
        const bVal = b.avgGbp ?? -1;
        return bVal - aVal;
      })[0];
    }

    const totalCopies = ownedCards.reduce((s, c) => s + c.quantity, 0);
    const uniqueOwnedCards = new Set(ownedCards.map((c) => c.cardId)).size;

    return {
      dexId: sp.dexId,
      name: sp.name,
      generation: sp.generation,
      caught,
      ownedCardCount: uniqueOwnedCards,
      totalCopies,
      artworkUrl: toPokedexArtworkUrl(sp.dexId),
      types: coverCard?.types ?? [],
      cards: ownedCards,
    };
  });

  const generations = POKEDEX_GENERATIONS.map((g) => {
    const caught = genCaughtCounts.get(g.gen) ?? 0;
    return {
      ...g,
      caught,
      percent: g.total > 0 ? Math.round((caught / g.total) * 1000) / 10 : 0,
    };
  });

  return NextResponse.json({
    overall: {
      caught: totalCaught,
      total: NATIONAL_POKEDEX.length,
      percent:
        NATIONAL_POKEDEX.length > 0
          ? Math.round((totalCaught / NATIONAL_POKEDEX.length) * 1000) / 10
          : 0,
      totalPokemonCopies,
      uniquePokemonCards: uniqueCardIds.size,
    },
    generations,
    entries,
  });
}
