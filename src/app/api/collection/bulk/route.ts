import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { cards, collectionItems, customCollections } from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import { CARD_LANGUAGE_CODES } from "@/lib/collector-utils";

const bulkItemSchema = z.object({
  cardId: z.string().min(1).max(120),
  variant: z
    .enum(["normal", "reverse", "holo", "promo", "firstEdition", "stamped"])
    .default("normal"),
  condition: z.enum(["NM", "LP", "MP", "HP", "DMG", "Graded"]).default("NM"),
  language: z.enum(CARD_LANGUAGE_CODES).default("EN"),
  isGraded: z.boolean().default(false),
  isFavorite: z.boolean().default(false),
  excludeFromDecks: z.boolean().default(false),
  customCollectionId: z.string().uuid().nullable().optional(),
  gradingCompany: z.string().max(30).nullable().optional(),
  gradeValue: z.string().max(20).nullable().optional(),
  quantity: z.number().int().min(1).max(999).default(1),
  binderTag: z.string().max(60).optional().default(""),
});

const bulkPayloadSchema = z.object({
  items: z.array(bulkItemSchema).min(1).max(1000),
});

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = bulkPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid import payload" },
      { status: 400 }
    );
  }

  let imported = 0;
  let skipped = 0;

  // Pre-verify any customCollectionId belongs to the authenticated user
  const validColIds = new Set<string>();
  const requestedColIds = Array.from(
    new Set(
      parsed.data.items
        .map((i) => i.customCollectionId)
        .filter((x): x is string => Boolean(x))
    )
  );
  for (const cid of requestedColIds) {
    const [col] = await db
      .select({ id: customCollections.id })
      .from(customCollections)
      .where(
        and(eq(customCollections.id, cid), eq(customCollections.userId, user.id))
      )
      .limit(1);
    if (col) validColIds.add(col.id);
  }

  for (const item of parsed.data.items) {
    const [exists] = await db
      .select({ id: cards.id })
      .from(cards)
      .where(eq(cards.id, item.cardId))
      .limit(1);
    if (!exists) {
      skipped += 1;
      continue;
    }

    const colId =
      item.customCollectionId && validColIds.has(item.customCollectionId)
        ? item.customCollectionId
        : null;

    const effectiveGraded = item.isGraded || item.condition === "Graded";
    const effectiveCondition = effectiveGraded ? "Graded" : item.condition;

    if (!effectiveGraded && !colId) {
      const [existing] = await db
        .select()
        .from(collectionItems)
        .where(
          and(
            eq(collectionItems.userId, user.id),
            eq(collectionItems.cardId, item.cardId),
            eq(collectionItems.variant, item.variant),
            eq(collectionItems.condition, effectiveCondition),
            eq(collectionItems.language, item.language),
            eq(collectionItems.isGraded, false),
            eq(collectionItems.excludeFromDecks, item.excludeFromDecks)
          )
        )
        .limit(1);

      if (existing && !existing.customCollectionId) {
        await db
          .update(collectionItems)
          .set({
            quantity: existing.quantity + item.quantity,
            isFavorite: existing.isFavorite || item.isFavorite,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(collectionItems.id, existing.id),
              eq(collectionItems.userId, user.id)
            )
          );
        imported += 1;
        continue;
      }
    }

    await db.insert(collectionItems).values({
      userId: user.id,
      cardId: item.cardId,
      customCollectionId: colId,
      variant: item.variant,
      condition: effectiveCondition,
      language: item.language,
      isGraded: effectiveGraded,
      isFavorite: item.isFavorite,
      excludeFromDecks: item.excludeFromDecks,
      gradingCompany: effectiveGraded ? item.gradingCompany ?? "ACE" : null,
      gradeValue: effectiveGraded ? item.gradeValue ?? "10" : null,
      quantity: item.quantity,
      binderTag: item.binderTag,
      updatedAt: new Date(),
    });
    imported += 1;
  }

  return NextResponse.json({ imported, skipped });
}
