import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { cards, collectionItems } from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";

const bulkItemSchema = z.object({
  cardId: z.string().min(1).max(120),
  variant: z
    .enum(["normal", "reverse", "holo", "promo", "firstEdition", "stamped"])
    .default("normal"),
  condition: z.enum(["NM", "LP", "MP", "HP", "DMG"]).default("NM"),
  isGraded: z.boolean().default(false),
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

    const [existing] = await db
      .select()
      .from(collectionItems)
      .where(
        and(
          eq(collectionItems.userId, user.id),
          eq(collectionItems.cardId, item.cardId),
          eq(collectionItems.variant, item.variant),
          eq(collectionItems.condition, item.condition),
          eq(collectionItems.isGraded, item.isGraded)
        )
      )
      .limit(1);

    if (existing && !item.isGraded) {
      await db
        .update(collectionItems)
        .set({
          quantity: existing.quantity + item.quantity,
          updatedAt: new Date(),
        })
        .where(
          and(eq(collectionItems.id, existing.id), eq(collectionItems.userId, user.id))
        );
    } else {
      await db.insert(collectionItems).values({
        userId: user.id,
        cardId: item.cardId,
        variant: item.variant,
        condition: item.condition,
        isGraded: item.isGraded,
        gradingCompany: item.isGraded ? item.gradingCompany ?? "ACE" : null,
        gradeValue: item.isGraded ? item.gradeValue ?? "10" : null,
        quantity: item.quantity,
        binderTag: item.binderTag,
        updatedAt: new Date(),
      });
    }
    imported += 1;
  }

  return NextResponse.json({ imported, skipped });
}
