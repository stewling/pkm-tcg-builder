import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { cards, deckCards, decks, type DeckPlayGuide } from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import { checkAiGuardrails, logAiUsage } from "@/lib/ai/guardrails";
import { generateAiJson } from "@/lib/ai/providers";
import { buildDeterministicPlayGuide } from "@/lib/ai/deck-generator";

/**
 * Generates or refreshes the structured "How to Play & Best Setup Tips" guide for any deck.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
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
      quantity: deckCards.quantity,
      id: cards.id,
      name: cards.name,
      supertype: cards.supertype,
      subtypes: cards.subtypes,
      types: cards.types,
      evolvesFrom: cards.evolvesFrom,
      roleTags: cards.roleTags,
      attacks: cards.attacks,
    })
    .from(deckCards)
    .innerJoin(cards, eq(deckCards.cardId, cards.id))
    .where(eq(deckCards.deckId, deck.id));

  const entries = rows.map((r) => ({
    quantity: r.quantity,
    card: r,
  }));

  const guard = await checkAiGuardrails(user.id, "deck_tips");
  let guide: DeckPlayGuide | null = null;

  if (guard.allowed && guard.targets.length > 0 && rows.length > 0) {
    const deckListText = rows
      .map((r) => `${r.quantity}x ${r.name} (${r.supertype})`)
      .join("\n");

    const aiRes = await generateAiJson<DeckPlayGuide>(
      `You are a Pokemon TCG coach. Given a decklist, return ONLY valid JSON:
{
  "winCondition": "clear 1-2 sentence win condition",
  "setupTurns": ["Turn 1 setup advice", "Turn 2 setup advice"],
  "keyCombos": ["Specific card combo 1", "Specific card combo 2"],
  "proTips": ["Sequencing / prize-map tip 1", "Tip 2"],
  "watchOuts": ["Weakness or matchup watch-out"]
}`,
      `Deck Name: ${deck.name}\nFormat: ${deck.format}\nCards:\n${deckListText}`,
      guard.targets
    );

    await logAiUsage({
      userId: user.id,
      actionType: "deck_tips",
      model: `${aiRes.provider}:${aiRes.model}`,
      usedPersonalKey: guard.usedPersonalKey,
      inputTokens: aiRes.inputTokens,
      outputTokens: aiRes.outputTokens,
    });

    if (aiRes.data?.winCondition) {
      guide = aiRes.data;
    }
  }

  if (!guide) {
    guide = buildDeterministicPlayGuide(deck.name, entries);
  }

  await db
    .update(decks)
    .set({ playGuide: guide, updatedAt: new Date() })
    .where(and(eq(decks.id, deck.id), eq(decks.userId, user.id)));

  return NextResponse.json({ playGuide: guide });
}
