import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  cards,
  collectionItems,
  customCollections,
  deckCards,
  decks,
  formatRules,
  metaDeckCards,
  metaDecks,
} from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import { checkAiGuardrails, logAiUsage } from "@/lib/ai/guardrails";
import {
  DeckUnviableError,
  generateHybridDeck,
  type CandidatePoolCard,
} from "@/lib/ai/deck-generator";
import type { DeckFormat, FormatRuleConfig } from "@/lib/tcg-rules";
import fallbackRules from "@/data/fallback-rules.json";

const generateSchema = z.object({
  mode: z.enum(["custom", "surprise_me", "adapt_meta"]).default("custom"),
  format: z
    .enum(["unlimited", "standard", "expanded", "glc"])
    .default("unlimited"),
  ownershipMode: z
    .enum(["owned_only", "near_complete"])
    .default("owned_only"),
  maxMissingAllowed: z.number().int().min(1).max(20).optional().default(6),
  focusType: z.string().trim().max(40).optional(),
  focusPokemon: z.string().trim().max(60).optional(),
  focusMoveOrMechanic: z.string().trim().max(80).optional(),
  playstyle: z.string().trim().max(60).optional(),
  freePrompt: z.string().trim().max(300).optional(),
  surpriseStyle: z.enum(["rogue", "anti_meta", "wildcard"]).optional(),
  metaDeckId: z.string().uuid().optional(),
  saveAsStatus: z.enum(["active", "saved_for_later"]).optional().default("active"),
});

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = generateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid generation parameters" },
      { status: 400 }
    );
  }
  const input = parsed.data;

  // Load format rules
  const [ruleRow] = await db
    .select()
    .from(formatRules)
    .where(eq(formatRules.format, input.format))
    .limit(1);

  const fb = fallbackRules.formats[input.format];
  const activeRules: FormatRuleConfig = {
    format: input.format as DeckFormat,
    allowedRegulationMarks:
      ruleRow?.allowedRegulationMarks ?? fb.allowedRegulationMarks,
    bannedCardNames: ruleRow?.bannedCardNames ?? fb.bannedCardNames,
    bannedCardIds: ruleRow?.bannedCardIds ?? fb.bannedCardIds,
  };

  // Load user's strictly PLAYABLE cards (excludes graded slabs, per-card collector locks, AND excluded custom collections!)
  const ownedRows = await db
    .select({
      cardId: collectionItems.cardId,
      quantity: collectionItems.quantity,
      isGraded: collectionItems.isGraded,
      excludeFromDecks: collectionItems.excludeFromDecks,
      customColExcludesDecks: customCollections.excludeFromDecks,
    })
    .from(collectionItems)
    .leftJoin(
      customCollections,
      eq(collectionItems.customCollectionId, customCollections.id)
    )
    .where(eq(collectionItems.userId, user.id));

  const ownedByCardId = new Map<string, number>();
  for (const r of ownedRows) {
    if (r.isGraded || r.excludeFromDecks || r.customColExcludesDecks) continue;
    ownedByCardId.set(r.cardId, (ownedByCardId.get(r.cardId) ?? 0) + r.quantity);
  }

  // Find cards already used in user's active saved decks (so Surprise Me can favor unused gems!)
  const userActiveDecks = await db
    .select({ id: decks.id })
    .from(decks)
    .where(and(eq(decks.userId, user.id), eq(decks.status, "active")));
  const usedInActiveSet = new Set<string>();
  if (userActiveDecks.length > 0) {
    const usedRows = await db
      .select({ cardId: deckCards.cardId })
      .from(deckCards)
      .where(
        inArray(
          deckCards.deckId,
          userActiveDecks.map((d) => d.id)
        )
      );
    for (const u of usedRows) usedInActiveSet.add(u.cardId);
  }

  // Fetch owned card definitions + Basic Energy + (if near_complete, top staple Trainers)
  const ownedCardIds = Array.from(ownedByCardId.keys());
  const poolRowsMap = new Map<string, CandidatePoolCard>();

  if (ownedCardIds.length > 0) {
    const ownedCards = await db
      .select()
      .from(cards)
      .where(inArray(cards.id, ownedCardIds));
    for (const c of ownedCards) {
      poolRowsMap.set(c.id, {
        id: c.id,
        name: c.name,
        supertype: c.supertype,
        subtypes: c.subtypes,
        types: c.types,
        evolvesFrom: c.evolvesFrom,
        regulationMark: c.regulationMark,
        legalities: c.legalities,
        roleTags: c.roleTags,
        attacks: c.attacks,
        rulesText: c.rulesText,
        ownedUngradedQty: ownedByCardId.get(c.id) ?? 0,
        alreadyUsedInActiveDecks: usedInActiveSet.has(c.id),
      });
    }
  }

  // Include Basic Energy cards from catalog if unlimited basic energy is enabled
  if (user.assumeUnlimitedBasicEnergy) {
    const energyRows = await db
      .select()
      .from(cards)
      .where(eq(cards.supertype, "Energy"))
      .limit(40);
    for (const c of energyRows) {
      if (!poolRowsMap.has(c.id)) {
        poolRowsMap.set(c.id, {
          id: c.id,
          name: c.name,
          supertype: c.supertype,
          subtypes: c.subtypes,
          types: c.types,
          evolvesFrom: c.evolvesFrom,
          regulationMark: c.regulationMark,
          legalities: c.legalities,
          roleTags: c.roleTags,
          attacks: c.attacks,
          rulesText: c.rulesText,
          ownedUngradedQty: ownedByCardId.get(c.id) ?? 0,
          alreadyUsedInActiveDecks: false,
        });
      }
    }
  }

  // For Near-Complete mode, also add top staple cards from catalog as optional missing suggestions
  if (input.ownershipMode === "near_complete") {
    const extraCatalog = await db
      .select()
      .from(cards)
      .limit(200);
    for (const c of extraCatalog) {
      if (!poolRowsMap.has(c.id)) {
        poolRowsMap.set(c.id, {
          id: c.id,
          name: c.name,
          supertype: c.supertype,
          subtypes: c.subtypes,
          types: c.types,
          evolvesFrom: c.evolvesFrom,
          regulationMark: c.regulationMark,
          legalities: c.legalities,
          roleTags: c.roleTags,
          attacks: c.attacks,
          rulesText: c.rulesText,
          ownedUngradedQty: 0,
          alreadyUsedInActiveDecks: false,
        });
      }
    }
  }

  // Optional Adapt Meta context
  let baseMetaDeckName: string | undefined;
  let baseMetaCardNames: string[] | undefined;
  if (input.mode === "adapt_meta" && input.metaDeckId) {
    const [mDeck] = await db
      .select()
      .from(metaDecks)
      .where(eq(metaDecks.id, input.metaDeckId))
      .limit(1);
    if (mDeck) {
      baseMetaDeckName = mDeck.name;
      const mCards = await db
        .select({ name: metaDeckCards.cardNameFallback })
        .from(metaDeckCards)
        .where(eq(metaDeckCards.metaDeckId, mDeck.id));
      baseMetaCardNames = mCards.map((m) => m.name);
    }
  }

  if (poolRowsMap.size === 0) {
    return NextResponse.json(
      {
        error:
          "You don't have enough playable (ungraded) cards in your collection yet. Scan or add some cards first, or try Near-Complete mode.",
      },
      { status: 400 }
    );
  }

  // Check AI Credit Guardrails (gracefully falls back to offline deterministic builder if over budget!)
  const actionType =
    input.mode === "surprise_me"
      ? "surprise_me"
      : input.mode === "adapt_meta"
        ? "adapt_meta"
        : "deck_generate";
  const guard = await checkAiGuardrails(user.id, actionType);

  let generated;
  try {
    generated = await generateHybridDeck({
      pool: Array.from(poolRowsMap.values()),
      formatRules: activeRules,
      req: {
        mode: input.mode,
        format: input.format,
        ownershipMode: input.ownershipMode,
        assumeUnlimitedBasicEnergy: user.assumeUnlimitedBasicEnergy,
        maxMissingAllowed: input.maxMissingAllowed,
        focusType: input.focusType,
        focusPokemon: input.focusPokemon,
        focusMoveOrMechanic: input.focusMoveOrMechanic,
        playstyle: input.playstyle,
        freePrompt: input.freePrompt,
        surpriseStyle: input.surpriseStyle,
        baseMetaDeckName,
        baseMetaCardNames,
      },
      apiKey: guard.allowed ? guard.apiKey : null,
      aiTargets: guard.allowed ? guard.targets : [],
      aiUnavailableReason: guard.reason,
    });
  } catch (err) {
    if (err instanceof DeckUnviableError) {
      return NextResponse.json(
        {
          error: err.message,
          reasons: err.reasons,
          unviable: true,
        },
        { status: 422 }
      );
    }
    throw err;
  }

  if (generated.tokensUsed && guard.allowed) {
    await logAiUsage({
      userId: user.id,
      actionType,
      model: generated.tokensUsed.model,
      usedPersonalKey: guard.usedPersonalKey,
      inputTokens: generated.tokensUsed.input,
      outputTokens: generated.tokensUsed.output,
    });
  }

  // Persist generated deck into user's decks
  const promptSummary =
    input.mode === "surprise_me"
      ? `Surprise Me (${input.surpriseStyle ?? "anti_meta"})`
      : [
          input.focusType && `Type: ${input.focusType}`,
          input.focusPokemon && `Pokémon: ${input.focusPokemon}`,
          input.focusMoveOrMechanic && `Mechanic: ${input.focusMoveOrMechanic}`,
          input.playstyle && `Style: ${input.playstyle}`,
          input.freePrompt,
        ]
          .filter(Boolean)
          .join(" · ");

  const [savedDeck] = await db
    .insert(decks)
    .values({
      userId: user.id,
      name: generated.name,
      format: input.format,
      status: input.saveAsStatus,
      ownershipMode: input.ownershipMode,
      sourceType:
        input.mode === "surprise_me"
          ? "surprise_me"
          : input.mode === "adapt_meta"
            ? "meta_saved"
            : "ai_prompt",
      strategyPrompt: promptSummary,
      playGuide: generated.playGuide,
    })
    .returning();

  for (const c of generated.cards) {
    await db
      .insert(deckCards)
      .values({
        deckId: savedDeck.id,
        cardId: c.cardId,
        quantity: c.quantity,
        isMissingSuggestion: c.isMissingSuggestion,
        roleLabel: c.roleLabel,
      })
      .onConflictDoNothing();
  }

  return NextResponse.json(
    {
      deck: savedDeck,
      engine: generated.engine,
      playability: generated.playability,
      aiNotice: generated.aiNotice ?? null,
    },
    { status: 201 }
  );
}
