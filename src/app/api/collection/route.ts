import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import { db } from "@/db";
import { cards, cardSets, collectionItems, wishlistItems } from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import { toCardThumbUrl } from "@/lib/media-cache";

export const dynamic = "force-dynamic";

const addCollectionSchema = z.object({
  cardId: z.string().min(1).max(120),
  variant: z
    .enum(["normal", "reverse", "holo", "promo", "firstEdition", "stamped"])
    .default("normal"),
  condition: z.enum(["NM", "LP", "MP", "HP", "DMG"]).default("NM"),
  isGraded: z.boolean().default(false),
  gradingCompany: z.string().trim().max(30).nullable().optional(),
  gradeValue: z.string().trim().max(20).nullable().optional(),
  quantity: z.number().int().min(1).max(999).default(1),
  forTradeQty: z.number().int().min(0).max(999).default(0),
  binderTag: z.string().trim().max(60).optional().default(""),
  notes: z.string().trim().max(300).optional().default(""),
});

const patchCollectionSchema = z.object({
  id: z.string().uuid(),
  quantity: z.number().int().min(0).max(999).optional(),
  variant: z
    .enum(["normal", "reverse", "holo", "promo", "firstEdition", "stamped"])
    .optional(),
  condition: z.enum(["NM", "LP", "MP", "HP", "DMG"]).optional(),
  isGraded: z.boolean().optional(),
  gradingCompany: z.string().trim().max(30).nullable().optional(),
  gradeValue: z.string().trim().max(20).nullable().optional(),
  forTradeQty: z.number().int().min(0).max(999).optional(),
  binderTag: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(300).optional(),
});

export async function GET(req: NextRequest) {
  const { user, error } = await requireUser();
  if (error) return error;

  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") ?? "").trim();
  const setId = (sp.get("setId") ?? "").trim();
  const gradedFilter = sp.get("graded"); // "true" | "false" | null
  const binderTag = (sp.get("binderTag") ?? "").trim();

  const conditions = [eq(collectionItems.userId, user.id)];
  if (setId) conditions.push(eq(cards.setId, setId));
  if (gradedFilter === "true") conditions.push(eq(collectionItems.isGraded, true));
  if (gradedFilter === "false") conditions.push(eq(collectionItems.isGraded, false));
  if (binderTag) conditions.push(ilike(collectionItems.binderTag, `%${binderTag}%`));
  if (q) {
    const pattern = `%${q}%`;
    conditions.push(
      or(
        ilike(cards.name, pattern),
        ilike(cards.localId, pattern),
        ilike(cardSets.name, pattern),
        ilike(collectionItems.binderTag, pattern)
      )!
    );
  }

  const rows = await db
    .select({
      id: collectionItems.id,
      cardId: collectionItems.cardId,
      variant: collectionItems.variant,
      condition: collectionItems.condition,
      isGraded: collectionItems.isGraded,
      gradingCompany: collectionItems.gradingCompany,
      gradeValue: collectionItems.gradeValue,
      quantity: collectionItems.quantity,
      forTradeQty: collectionItems.forTradeQty,
      binderTag: collectionItems.binderTag,
      notes: collectionItems.notes,
      updatedAt: collectionItems.updatedAt,
      cardName: cards.name,
      localId: cards.localId,
      setId: cards.setId,
      setName: cardSets.name,
      setSeries: cardSets.series,
      setReleaseDate: cardSets.releaseDate,
      ptcgoCode: cardSets.ptcgoCode,
      supertype: cards.supertype,
      subtypes: cards.subtypes,
      types: cards.types,
      rarity: cards.rarity,
      regulationMark: cards.regulationMark,
      imageSmall: cards.imageSmall,
      localThumbPath: cards.localThumbPath,
    })
    .from(collectionItems)
    .innerJoin(cards, eq(collectionItems.cardId, cards.id))
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(and(...conditions))
    .orderBy(desc(collectionItems.updatedAt));

  let totalCards = 0;
  let playableCards = 0;
  let gradedSlabs = 0;
  const uniqueCardIds = new Set<string>();

  for (const r of rows) {
    totalCards += r.quantity;
    if (r.isGraded) gradedSlabs += r.quantity;
    else playableCards += r.quantity;
    uniqueCardIds.add(r.cardId);
  }

  return NextResponse.json({
    items: rows.map((r) => ({
      ...r,
      thumbUrl: toCardThumbUrl({
        setId: r.setId,
        cardId: r.cardId,
        localThumbPath: r.localThumbPath,
        imageSmall: r.imageSmall,
      }),
    })),
    summary: {
      totalCards,
      playableCards,
      gradedSlabs,
      uniqueCards: uniqueCardIds.size,
    },
  });
}

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = addCollectionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid card data" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  // Verify card exists in UK catalog
  const [cardExists] = await db
    .select({ id: cards.id })
    .from(cards)
    .where(eq(cards.id, data.cardId))
    .limit(1);
  if (!cardExists) {
    return NextResponse.json({ error: "Card not found in catalog" }, { status: 404 });
  }

  // Merge ungraded entries with matching (cardId, variant, condition, binderTag)
  if (!data.isGraded) {
    const [existing] = await db
      .select()
      .from(collectionItems)
      .where(
        and(
          eq(collectionItems.userId, user.id),
          eq(collectionItems.cardId, data.cardId),
          eq(collectionItems.variant, data.variant),
          eq(collectionItems.condition, data.condition),
          eq(collectionItems.isGraded, false),
          eq(collectionItems.binderTag, data.binderTag)
        )
      )
      .limit(1);

    if (existing) {
      const nextQty = existing.quantity + data.quantity;
      const nextTrade = Math.min(nextQty, existing.forTradeQty + data.forTradeQty);
      const [updated] = await db
        .update(collectionItems)
        .set({
          quantity: nextQty,
          forTradeQty: nextTrade,
          updatedAt: new Date(),
        })
        .where(
          and(eq(collectionItems.id, existing.id), eq(collectionItems.userId, user.id))
        )
        .returning();

      // Check if this card was on the user's wishlist
      const matchingWish = await db
        .select({ id: wishlistItems.id })
        .from(wishlistItems)
        .where(
          and(
            eq(wishlistItems.userId, user.id),
            eq(wishlistItems.cardId, data.cardId)
          )
        )
        .limit(1);

      return NextResponse.json({
        item: updated,
        wasInWishlist: matchingWish.length > 0,
      });
    }
  }

  const [inserted] = await db
    .insert(collectionItems)
    .values({
      userId: user.id,
      cardId: data.cardId,
      variant: data.variant,
      condition: data.condition,
      isGraded: data.isGraded,
      gradingCompany: data.isGraded ? (data.gradingCompany || "ACE") : null,
      gradeValue: data.isGraded ? (data.gradeValue || "10") : null,
      quantity: data.quantity,
      forTradeQty: data.isGraded ? 0 : Math.min(data.quantity, data.forTradeQty),
      binderTag: data.binderTag,
      notes: data.notes,
      updatedAt: new Date(),
    })
    .returning();

  const matchingWish = await db
    .select({ id: wishlistItems.id })
    .from(wishlistItems)
    .where(
      and(
        eq(wishlistItems.userId, user.id),
        eq(wishlistItems.cardId, data.cardId)
      )
    )
    .limit(1);

  return NextResponse.json(
    { item: inserted, wasInWishlist: matchingWish.length > 0 },
    { status: 201 }
  );
}

export async function PATCH(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = patchCollectionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid update" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  if (data.quantity === 0) {
    await db
      .delete(collectionItems)
      .where(
        and(eq(collectionItems.id, data.id), eq(collectionItems.userId, user.id))
      );
    return NextResponse.json({ deleted: true });
  }

  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (data.quantity !== undefined) updates.quantity = data.quantity;
  if (data.variant !== undefined) updates.variant = data.variant;
  if (data.condition !== undefined) updates.condition = data.condition;
  if (data.isGraded !== undefined) {
    updates.isGraded = data.isGraded;
    if (data.isGraded) updates.forTradeQty = 0;
  }
  if (data.gradingCompany !== undefined) updates.gradingCompany = data.gradingCompany;
  if (data.gradeValue !== undefined) updates.gradeValue = data.gradeValue;
  if (data.forTradeQty !== undefined) updates.forTradeQty = data.forTradeQty;
  if (data.binderTag !== undefined) updates.binderTag = data.binderTag;
  if (data.notes !== undefined) updates.notes = data.notes;

  const [updated] = await db
    .update(collectionItems)
    .set(updates)
    .where(
      and(eq(collectionItems.id, data.id), eq(collectionItems.userId, user.id))
    )
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Collection item not found" }, { status: 404 });
  }
  return NextResponse.json({ item: updated });
}

export async function DELETE(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const id = req.nextUrl.searchParams.get("id")?.trim();
  if (!id || !z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid id parameter" }, { status: 400 });
  }

  await db
    .delete(collectionItems)
    .where(and(eq(collectionItems.id, id), eq(collectionItems.userId, user.id)));

  return NextResponse.json({ ok: true });
}
