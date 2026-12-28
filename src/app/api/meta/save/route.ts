import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { deckCards, decks, metaDeckCards, metaDecks } from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";

const saveMetaSchema = z.object({
  metaDeckId: z.string().uuid(),
  status: z.enum(["saved_for_later", "active"]).default("saved_for_later"),
});

/**
 * Clones a Popular/Meta deck into the user's personal "Saved for Later" target decks
 * so progress automatically updates as they scan/add new cards.
 */
export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = saveMetaSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid meta deck ID" }, { status: 400 });
  }

  const [meta] = await db
    .select()
    .from(metaDecks)
    .where(eq(metaDecks.id, parsed.data.metaDeckId))
    .limit(1);

  if (!meta) {
    return NextResponse.json({ error: "Meta deck not found" }, { status: 404 });
  }

  const metaCards = await db
    .select()
    .from(metaDeckCards)
    .where(eq(metaDeckCards.metaDeckId, meta.id));

  const [created] = await db
    .insert(decks)
    .values({
      userId: user.id,
      name: meta.name,
      format: meta.format,
      status: parsed.data.status,
      ownershipMode: "near_complete",
      sourceType: "meta_saved",
      strategyPrompt: `Meta Archetype: ${meta.archetype} (${meta.tier})`,
      playGuide: meta.playGuide,
    })
    .returning();

  for (const mc of metaCards) {
    if (!mc.cardId) continue;
    await db
      .insert(deckCards)
      .values({
        deckId: created.id,
        cardId: mc.cardId,
        quantity: mc.quantity,
        isMissingSuggestion: false,
        roleLabel: mc.roleLabel ?? "",
      })
      .onConflictDoNothing();
  }

  return NextResponse.json({ deck: created }, { status: 201 });
}
