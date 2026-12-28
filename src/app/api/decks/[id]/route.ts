import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  cards,
  cardSets,
  collectionItems,
  customCollections,
  deckCards,
  decks,
  formatRules,
} from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import { randomToken } from "@/lib/crypto";
import {
  getCardHighResRelativePath,
  toCardThumbUrl,
  toMediaUrl,
} from "@/lib/media-cache";
import { isBasicEnergy } from "@/lib/role-tagger";
import { exportDeckToPtcgl } from "@/lib/ptcgl";
import {
  aggregateValuation,
  resolveCardPriceRange,
  round2,
} from "@/lib/pricing";
import {
  computeCrossDeckOverlaps,
  computeDeckConsistency,
  evaluateDeckPlayability,
  validateDeck,
  type DeckFormat,
  type FormatRuleConfig,
  type OwnershipMode,
} from "@/lib/tcg-rules";
import fallbackRules from "@/data/fallback-rules.json";

export const dynamic = "force-dynamic";

const patchDeckSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  format: z.enum(["unlimited", "standard", "expanded", "glc"]).optional(),
  status: z.enum(["active", "saved_for_later"]).optional(),
  ownershipMode: z.enum(["owned_only", "near_complete"]).optional(),
  wins: z.number().int().min(0).max(9999).optional(),
  losses: z.number().int().min(0).max(9999).optional(),
  matchNotes: z.string().max(2000).optional(),
  isPublicShare: z.boolean().optional(),
  cards: z
    .array(
      z.object({
        cardId: z.string().min(1),
        quantity: z.number().int().min(1).max(60),
        isMissingSuggestion: z.boolean().optional().default(false),
        roleLabel: z.string().max(60).optional().default(""),
      })
    )
    .optional(),
});

async function loadFormatRuleConfig(format: DeckFormat): Promise<FormatRuleConfig> {
  const [row] = await db
    .select()
    .from(formatRules)
    .where(eq(formatRules.format, format))
    .limit(1);

  if (row) {
    return {
      format,
      allowedRegulationMarks: row.allowedRegulationMarks,
      bannedCardNames: row.bannedCardNames,
      bannedCardIds: row.bannedCardIds,
    };
  }

  const fb = fallbackRules.formats[format];
  return {
    format,
    allowedRegulationMarks: fb.allowedRegulationMarks,
    bannedCardNames: fb.bannedCardNames,
    bannedCardIds: fb.bannedCardIds,
  };
}

const uuidSchema = z.string().uuid();

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, error } = await requireUser();
  if (error) return error;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid deck ID" }, { status: 400 });
  }
  const [deck] = await db
    .select()
    .from(decks)
    .where(and(eq(decks.id, id), eq(decks.userId, user.id)))
    .limit(1);

  if (!deck) {
    return NextResponse.json({ error: "Deck not found" }, { status: 404 });
  }

  const rows = await db
    .select({
      id: deckCards.id,
      cardId: deckCards.cardId,
      quantity: deckCards.quantity,
      isMissingSuggestion: deckCards.isMissingSuggestion,
      roleLabel: deckCards.roleLabel,
      name: cards.name,
      localId: cards.localId,
      setId: cards.setId,
      setName: cardSets.name,
      setSeries: cardSets.series,
      ptcgoCode: cardSets.ptcgoCode,
      supertype: cards.supertype,
      subtypes: cards.subtypes,
      types: cards.types,
      hp: cards.hp,
      evolvesFrom: cards.evolvesFrom,
      attacks: cards.attacks,
      abilities: cards.abilities,
      regulationMark: cards.regulationMark,
      legalities: cards.legalities,
      roleTags: cards.roleTags,
      rulesText: cards.rulesText,
      imageSmall: cards.imageSmall,
      localThumbPath: cards.localThumbPath,
      localHighResPath: cards.localHighResPath,
      imageLarge: cards.imageLarge,
      pricing: cards.pricing,
    })
    .from(deckCards)
    .innerJoin(cards, eq(deckCards.cardId, cards.id))
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(eq(deckCards.deckId, deck.id));

  // Fetch ALL collection items (separating playable copies vs graded slabs & collector-only custom collections)
  const colRows = await db
    .select({
      cardId: collectionItems.cardId,
      cardName: cards.name,
      isGraded: collectionItems.isGraded,
      excludeFromDecks: collectionItems.excludeFromDecks,
      customColName: customCollections.name,
      customColExcludesDecks: customCollections.excludeFromDecks,
      gradingCompany: collectionItems.gradingCompany,
      gradeValue: collectionItems.gradeValue,
      quantity: collectionItems.quantity,
    })
    .from(collectionItems)
    .innerJoin(cards, eq(collectionItems.cardId, cards.id))
    .leftJoin(
      customCollections,
      eq(collectionItems.customCollectionId, customCollections.id)
    )
    .where(eq(collectionItems.userId, user.id));

  const ownedUngradedByCardId = new Map<string, number>();
  const ownedUngradedByName = new Map<string, number>();
  const gradedInfoByName = new Map<string, string[]>();

  for (const r of colRows) {
    const key = r.cardName.trim().toLowerCase();
    if (r.isGraded) {
      const list = gradedInfoByName.get(key) ?? [];
      list.push(`${r.quantity}× ${r.gradingCompany ?? "Graded"} ${r.gradeValue ?? ""}`.trim());
      gradedInfoByName.set(key, list);
    } else if (r.excludeFromDecks || r.customColExcludesDecks) {
      const list = gradedInfoByName.get(key) ?? [];
      list.push(
        `${r.quantity}× Collector Only${r.customColName ? ` (${r.customColName})` : ""}`
      );
      gradedInfoByName.set(key, list);
    } else {
      ownedUngradedByCardId.set(
        r.cardId,
        (ownedUngradedByCardId.get(r.cardId) ?? 0) + r.quantity
      );
      ownedUngradedByName.set(key, (ownedUngradedByName.get(key) ?? 0) + r.quantity);
    }
  }

  const rules = await loadFormatRuleConfig(deck.format as DeckFormat);
  const validation = validateDeck({
    entries: rows.map((r) => ({
      quantity: r.quantity,
      isMissingSuggestion: r.isMissingSuggestion,
      card: {
        id: r.cardId,
        name: r.name,
        supertype: r.supertype,
        subtypes: r.subtypes,
        types: r.types,
        evolvesFrom: r.evolvesFrom,
        regulationMark: r.regulationMark,
        legalities: r.legalities,
        roleTags: r.roleTags,
        attacks: r.attacks,
        rulesText: r.rulesText,
      },
    })),
    formatRules: rules,
    ownershipMode: deck.ownershipMode as OwnershipMode,
    assumeUnlimitedBasicEnergy: user.assumeUnlimitedBasicEnergy,
    ownedUngradedByCardId,
    ownedUngradedByName,
  });

  const deckEntriesForEval = rows.map((r) => ({
    quantity: r.quantity,
    card: {
      id: r.cardId,
      name: r.name,
      supertype: r.supertype,
      subtypes: r.subtypes,
      types: r.types,
      evolvesFrom: r.evolvesFrom,
      roleTags: r.roleTags,
      attacks: r.attacks,
      rulesText: r.rulesText,
    },
  }));

  const consistency = computeDeckConsistency(deckEntriesForEval);
  const playability = evaluateDeckPlayability(deckEntriesForEval);

  // Cross-deck physical reuse alerts across user's active saved decks
  const activeDecks = await db
    .select({ id: decks.id, name: decks.name })
    .from(decks)
    .where(and(eq(decks.userId, user.id), eq(decks.status, "active")));

  let overlapAlerts: ReturnType<typeof computeCrossDeckOverlaps> = [];
  if (activeDecks.length > 1 && deck.status === "active") {
    const activeIds = activeDecks.map((d) => d.id);
    const activeCards = await db
      .select({
        deckId: deckCards.deckId,
        cardId: deckCards.cardId,
        quantity: deckCards.quantity,
        cardName: cards.name,
        supertype: cards.supertype,
        subtypes: cards.subtypes,
      })
      .from(deckCards)
      .innerJoin(cards, eq(deckCards.cardId, cards.id))
      .where(inArray(deckCards.deckId, activeIds));

    const byDeck = new Map<string, typeof activeCards>();
    for (const c of activeCards) {
      const l = byDeck.get(c.deckId) ?? [];
      l.push(c);
      byDeck.set(c.deckId, l);
    }

    overlapAlerts = computeCrossDeckOverlaps({
      activeDecks: activeDecks.map((d) => ({
        deckId: d.id,
        deckName: d.name,
        cards: (byDeck.get(d.id) ?? []).map((c) => ({
          cardId: c.cardId,
          cardName: c.cardName,
          quantity: c.quantity,
          isBasicEnergy: isBasicEnergy({
            name: c.cardName,
            supertype: c.supertype,
            subtypes: c.subtypes,
          }),
        })),
      })),
      ownedUngradedByCardName: ownedUngradedByName,
      assumeUnlimitedBasicEnergy: user.assumeUnlimitedBasicEnergy,
    }).filter((a) => a.decksUsingCard.some((u) => u.deckId === deck.id));
  }

  const enrichedCards = rows.map((r) => {
    const key = r.name.trim().toLowerCase();
    const basicE = isBasicEnergy({
      name: r.name,
      supertype: r.supertype,
      subtypes: r.subtypes,
    });
    const ownedUngraded =
      basicE && user.assumeUnlimitedBasicEnergy
        ? r.quantity
        : ownedUngradedByName.get(key) ?? 0;
    const missingQty = Math.max(0, r.quantity - ownedUngraded);
    const gradedNotes = gradedInfoByName.get(key) ?? [];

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
      ...r,
      pricing: r.pricing ?? null,
      unitPrice,
      lineAvgGbp,
      missingAvgGbp,
      thumbUrl: toCardThumbUrl({
        setId: r.setId,
        cardId: r.cardId,
        localThumbPath: r.localThumbPath,
        imageSmall: r.imageSmall,
      }),
      highResUrl: r.imageLarge || r.imageSmall
        ? toMediaUrl(
            r.localHighResPath || getCardHighResRelativePath(r.setId, r.cardId)
          )
        : "/card-placeholder.svg",
      ownedUngraded,
      missingQty,
      gradedOnlyNotice:
        missingQty > 0 && gradedNotes.length > 0
          ? `Owned graded (${gradedNotes.join(", ")}) — excluded from deck pool`
          : null,
    };
  });

  const deckValuation = aggregateValuation(
    enrichedCards.map((c) => ({ pricing: c.pricing, quantity: c.quantity }))
  );
  const missingValuation = aggregateValuation(
    enrichedCards
      .filter((c) => c.missingQty > 0)
      .map((c) => ({ pricing: c.pricing, quantity: c.missingQty }))
  );

  const ptcglExport = exportDeckToPtcgl(
    rows.map((r) => ({
      name: r.name,
      supertype: r.supertype,
      ptcgoCode: r.ptcgoCode,
      setId: r.setId,
      localId: r.localId,
      quantity: r.quantity,
    }))
  );

  return NextResponse.json({
    deck,
    cards: enrichedCards,
    validation,
    consistency,
    playability,
    overlapAlerts,
    deckValuation,
    missingValuation,
    ptcglExport,
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid deck ID" }, { status: 400 });
  }
  const [existing] = await db
    .select()
    .from(decks)
    .where(and(eq(decks.id, id), eq(decks.userId, user.id)))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ error: "Deck not found" }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  const parsed = patchDeckSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid deck update" },
      { status: 400 }
    );
  }

  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.format !== undefined) updates.format = parsed.data.format;
  if (parsed.data.status !== undefined) updates.status = parsed.data.status;
  if (parsed.data.ownershipMode !== undefined) {
    updates.ownershipMode = parsed.data.ownershipMode;
  }
  if (parsed.data.wins !== undefined) updates.wins = parsed.data.wins;
  if (parsed.data.losses !== undefined) updates.losses = parsed.data.losses;
  if (parsed.data.matchNotes !== undefined) {
    updates.matchNotes = parsed.data.matchNotes;
  }
  if (parsed.data.isPublicShare !== undefined) {
    updates.isPublicShare = parsed.data.isPublicShare;
    if (parsed.data.isPublicShare && !existing.shareSlug) {
      updates.shareSlug = randomToken(6);
    }
  }

  const [updated] = await db
    .update(decks)
    .set(updates)
    .where(and(eq(decks.id, id), eq(decks.userId, user.id)))
    .returning();

  if (parsed.data.cards) {
    await db.delete(deckCards).where(eq(deckCards.deckId, id));
    for (const c of parsed.data.cards) {
      await db
        .insert(deckCards)
        .values({
          deckId: id,
          cardId: c.cardId,
          quantity: c.quantity,
          isMissingSuggestion: c.isMissingSuggestion,
          roleLabel: c.roleLabel,
        })
        .onConflictDoNothing();
    }
  }

  return NextResponse.json({ deck: updated });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid deck ID" }, { status: 400 });
  }
  await db
    .delete(decks)
    .where(and(eq(decks.id, id), eq(decks.userId, user.id)));

  return NextResponse.json({ ok: true });
}
