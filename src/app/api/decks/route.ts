import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  cards,
  collectionItems,
  customCollections,
  deckCards,
  decks,
} from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import { isBasicEnergy } from "@/lib/role-tagger";
import { aggregateValuation } from "@/lib/pricing";
import {
  computeCrossDeckOverlaps,
  computeDeckConsistency,
} from "@/lib/tcg-rules";

export const dynamic = "force-dynamic";

const createDeckSchema = z.object({
  name: z.string().trim().min(1, "Enter a deck name").max(80),
  format: z
    .enum(["unlimited", "standard", "expanded", "glc"])
    .default("unlimited"),
  status: z.enum(["active", "saved_for_later"]).default("active"),
  ownershipMode: z
    .enum(["owned_only", "near_complete"])
    .default("owned_only"),
  cards: z
    .array(
      z.object({
        cardId: z.string().min(1),
        quantity: z.number().int().min(1).max(60),
        isMissingSuggestion: z.boolean().optional().default(false),
        roleLabel: z.string().max(60).optional().default(""),
      })
    )
    .optional()
    .default([]),
});

export async function GET() {
  const { user, error } = await requireUser();
  if (error) return error;

  const userDecks = await db
    .select()
    .from(decks)
    .where(eq(decks.userId, user.id))
    .orderBy(desc(decks.updatedAt));

  if (userDecks.length === 0) {
    return NextResponse.json({ decks: [], overlapAlerts: [] });
  }

  const deckIds = userDecks.map((d) => d.id);
  const allDeckCardRows = await db
    .select({
      deckId: deckCards.deckId,
      cardId: deckCards.cardId,
      quantity: deckCards.quantity,
      isMissingSuggestion: deckCards.isMissingSuggestion,
      cardName: cards.name,
      supertype: cards.supertype,
      subtypes: cards.subtypes,
      types: cards.types,
      roleTags: cards.roleTags,
      attacks: cards.attacks,
      evolvesFrom: cards.evolvesFrom,
      pricing: cards.pricing,
    })
    .from(deckCards)
    .innerJoin(cards, eq(deckCards.cardId, cards.id))
    .where(inArray(deckCards.deckId, deckIds));

  // Fetch user's PLAYABLE collection only (excludes graded slabs, collector-only locks, and excluded custom collections)
  const ungradedRows = await db
    .select({
      cardId: collectionItems.cardId,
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
    .where(eq(collectionItems.userId, user.id));

  const ownedByName = new Map<string, number>();
  for (const r of ungradedRows) {
    if (r.isGraded || r.excludeFromDecks || r.customColExcludesDecks) continue;
    const key = r.cardName.trim().toLowerCase();
    ownedByName.set(key, (ownedByName.get(key) ?? 0) + r.quantity);
  }

  const cardsByDeck = new Map<string, typeof allDeckCardRows>();
  for (const row of allDeckCardRows) {
    const list = cardsByDeck.get(row.deckId) ?? [];
    list.push(row);
    cardsByDeck.set(row.deckId, list);
  }

  // Compute physical reuse overlaps across ACTIVE saved decks only
  const activeForOverlap = userDecks
    .filter((d) => d.status === "active")
    .map((d) => ({
      deckId: d.id,
      deckName: d.name,
      cards: (cardsByDeck.get(d.id) ?? []).map((c) => ({
        cardId: c.cardId,
        cardName: c.cardName,
        quantity: c.quantity,
        isBasicEnergy: isBasicEnergy({
          name: c.cardName,
          supertype: c.supertype,
          subtypes: c.subtypes,
        }),
      })),
    }));

  const overlapAlerts = computeCrossDeckOverlaps({
    activeDecks: activeForOverlap,
    ownedUngradedByCardName: ownedByName,
    assumeUnlimitedBasicEnergy: user.assumeUnlimitedBasicEnergy,
  });

  const deckSummaries = userDecks.map((d) => {
    const dCards = cardsByDeck.get(d.id) ?? [];
    let totalCards = 0;
    let ownedPlayableCopies = 0;
    const neededByName = new Map<string, { qty: number; basicE: boolean }>();

    for (const c of dCards) {
      totalCards += c.quantity;
      const key = c.cardName.trim().toLowerCase();
      const basicE = isBasicEnergy({
        name: c.cardName,
        supertype: c.supertype,
        subtypes: c.subtypes,
      });
      const prev = neededByName.get(key);
      neededByName.set(key, { qty: (prev?.qty ?? 0) + c.quantity, basicE });
    }

    for (const [key, info] of neededByName.entries()) {
      if (info.basicE && user.assumeUnlimitedBasicEnergy) {
        ownedPlayableCopies += info.qty;
      } else {
        ownedPlayableCopies += Math.min(info.qty, ownedByName.get(key) ?? 0);
      }
    }

    const consistency = computeDeckConsistency(
      dCards.map((c) => ({
        quantity: c.quantity,
        card: {
          id: c.cardId,
          name: c.cardName,
          supertype: c.supertype,
          subtypes: c.subtypes,
          types: c.types,
          roleTags: c.roleTags,
          attacks: c.attacks,
          evolvesFrom: c.evolvesFrom,
        },
      }))
    );

    const deckOverlaps = overlapAlerts.filter((a) =>
      a.decksUsingCard.some((u) => u.deckId === d.id)
    );

    const deckValuation = aggregateValuation(
      dCards.map((c) => ({ pricing: c.pricing, quantity: c.quantity }))
    );

    const remainingOwnedByName = new Map(ownedByName);
    const missingForVal = dCards
      .map((c) => {
        const key = c.cardName.trim().toLowerCase();
        const basicE = isBasicEnergy({
          name: c.cardName,
          supertype: c.supertype,
          subtypes: c.subtypes,
        });
        if (basicE && user.assumeUnlimitedBasicEnergy) {
          return { pricing: c.pricing, quantity: 0 };
        }
        const avail = remainingOwnedByName.get(key) ?? 0;
        const used = Math.min(c.quantity, avail);
        remainingOwnedByName.set(key, Math.max(0, avail - used));
        return { pricing: c.pricing, quantity: Math.max(0, c.quantity - used) };
      })
      .filter((x) => x.quantity > 0);

    const missingValuation = aggregateValuation(missingForVal);

    return {
      ...d,
      totalCards,
      ownedPlayableCopies,
      missingCopies: Math.max(0, totalCards - ownedPlayableCopies),
      isReadyToBuild: totalCards === 60 && ownedPlayableCopies >= totalCards,
      overlapCount: deckOverlaps.length,
      consistency,
      deckValuation,
      missingValuation,
    };
  });

  return NextResponse.json({
    decks: deckSummaries,
    overlapAlerts,
  });
}

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = createDeckSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid deck input" },
      { status: 400 }
    );
  }

  const [created] = await db
    .insert(decks)
    .values({
      userId: user.id,
      name: parsed.data.name,
      format: parsed.data.format,
      status: parsed.data.status,
      ownershipMode: parsed.data.ownershipMode,
      sourceType: "manual",
    })
    .returning();

  if (parsed.data.cards.length > 0) {
    for (const c of parsed.data.cards) {
      await db
        .insert(deckCards)
        .values({
          deckId: created.id,
          cardId: c.cardId,
          quantity: c.quantity,
          isMissingSuggestion: c.isMissingSuggestion,
          roleLabel: c.roleLabel,
        })
        .onConflictDoNothing();
    }
  }

  return NextResponse.json({ deck: created }, { status: 201 });
}
