import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { cards, cardSets, wishlistItems } from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import {
  getCardHighResRelativePath,
  toCardThumbUrl,
  toMediaUrl,
} from "@/lib/media-cache";
import {
  aggregateValuation,
  resolveCardPriceRange,
  round2,
} from "@/lib/pricing";

export const dynamic = "force-dynamic";

const addWishlistSchema = z.union([
  z.object({
    cardId: z.string().min(1).max(120),
    desiredVariant: z.string().trim().max(30).default("any"),
    desiredQuantity: z.number().int().min(1).max(99).default(1),
    priority: z.enum(["high", "normal", "low"]).default("normal"),
    targetPriceGbp: z.number().min(0).max(100000).nullable().optional(),
    notes: z.string().trim().max(240).optional().default(""),
  }),
  z.object({
    items: z
      .array(
        z.object({
          cardId: z.string().min(1).max(120),
          desiredVariant: z.string().trim().max(30).default("any"),
          desiredQuantity: z.number().int().min(1).max(99).default(1),
          priority: z.enum(["high", "normal", "low"]).default("normal"),
          targetPriceGbp: z.number().min(0).max(100000).nullable().optional(),
          notes: z.string().trim().max(240).optional().default(""),
        })
      )
      .min(1)
      .max(60),
  }),
]);

const patchWishlistSchema = z.object({
  id: z.string().uuid(),
  desiredVariant: z.string().trim().max(30).optional(),
  desiredQuantity: z.number().int().min(1).max(99).optional(),
  priority: z.enum(["high", "normal", "low"]).optional(),
  targetPriceGbp: z.number().min(0).max(100000).nullable().optional(),
  notes: z.string().trim().max(240).optional(),
});

export async function GET() {
  const { user, error } = await requireUser();
  if (error) return error;

  const rows = await db
    .select({
      id: wishlistItems.id,
      cardId: wishlistItems.cardId,
      desiredVariant: wishlistItems.desiredVariant,
      desiredQuantity: wishlistItems.desiredQuantity,
      priority: wishlistItems.priority,
      targetPricePence: wishlistItems.targetPricePence,
      notes: wishlistItems.notes,
      createdAt: wishlistItems.createdAt,
      cardName: cards.name,
      localId: cards.localId,
      setId: cards.setId,
      setName: cardSets.name,
      setSeries: cardSets.series,
      ptcgoCode: cardSets.ptcgoCode,
      rarity: cards.rarity,
      supertype: cards.supertype,
      subtypes: cards.subtypes,
      hp: cards.hp,
      types: cards.types,
      evolvesFrom: cards.evolvesFrom,
      abilities: cards.abilities,
      attacks: cards.attacks,
      retreatCost: cards.retreatCost,
      regulationMark: cards.regulationMark,
      roleTags: cards.roleTags,
      rulesText: cards.rulesText,
      imageSmall: cards.imageSmall,
      imageLarge: cards.imageLarge,
      localThumbPath: cards.localThumbPath,
      localHighResPath: cards.localHighResPath,
      pricing: cards.pricing,
    })
    .from(wishlistItems)
    .innerJoin(cards, eq(wishlistItems.cardId, cards.id))
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(eq(wishlistItems.userId, user.id))
    .orderBy(desc(wishlistItems.createdAt));

  const valuation = aggregateValuation(
    rows.map((r) => ({
      pricing: r.pricing,
      quantity: r.desiredQuantity,
      variant: r.desiredVariant,
    }))
  );

  let underTargetCount = 0;
  const formattedItems = rows.map((r) => {
    const unitPrice = resolveCardPriceRange(r.pricing, r.desiredVariant);
    const targetPriceGbp =
      r.targetPricePence !== null && r.targetPricePence !== undefined
        ? round2(r.targetPricePence / 100)
        : null;
    const isUnderTarget =
      targetPriceGbp !== null &&
      unitPrice?.avgGbp !== null &&
      unitPrice?.avgGbp !== undefined &&
      unitPrice.avgGbp <= targetPriceGbp;
    if (isUnderTarget) underTargetCount += 1;

    return {
      ...r,
      targetPriceGbp,
      isUnderTarget,
      pricing: r.pricing ?? null,
      unitPrice,
      totalAvgGbp:
        unitPrice?.avgGbp !== null && unitPrice?.avgGbp !== undefined
          ? round2(unitPrice.avgGbp * r.desiredQuantity)
          : null,
      thumbUrl: toCardThumbUrl({
        setId: r.setId,
        cardId: r.cardId,
        localThumbPath: r.localThumbPath,
        imageSmall: r.imageSmall,
      }),
      highResUrl:
        r.imageLarge || r.imageSmall
          ? toMediaUrl(
              r.localHighResPath ||
                getCardHighResRelativePath(r.setId, r.cardId)
            )
          : "/card-placeholder.svg",
    };
  });

  return NextResponse.json({
    items: formattedItems,
    valuation,
    underTargetCount,
  });
}

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = addWishlistSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid wishlist input" },
      { status: 400 }
    );
  }

  const list = "items" in parsed.data ? parsed.data.items : [parsed.data];
  let added = 0;

  for (const item of list) {
    const [exists] = await db
      .select({ id: cards.id })
      .from(cards)
      .where(eq(cards.id, item.cardId))
      .limit(1);
    if (!exists) continue;

    const targetPricePence =
      item.targetPriceGbp !== undefined && item.targetPriceGbp !== null
        ? Math.round(item.targetPriceGbp * 100)
        : null;

    await db
      .insert(wishlistItems)
      .values({
        userId: user.id,
        cardId: item.cardId,
        desiredVariant: item.desiredVariant,
        desiredQuantity: item.desiredQuantity,
        priority: item.priority,
        targetPricePence,
        notes: item.notes,
      })
      .onConflictDoUpdate({
        target: [
          wishlistItems.userId,
          wishlistItems.cardId,
          wishlistItems.desiredVariant,
        ],
        set: {
          desiredQuantity: item.desiredQuantity,
          priority: item.priority,
          ...(item.targetPriceGbp !== undefined ? { targetPricePence } : {}),
          notes: item.notes,
        },
      });
    added += 1;
  }

  return NextResponse.json({ ok: true, added }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = patchWishlistSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid update" },
      { status: 400 }
    );
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.desiredVariant !== undefined) {
    updates.desiredVariant = parsed.data.desiredVariant;
  }
  if (parsed.data.desiredQuantity !== undefined) {
    updates.desiredQuantity = parsed.data.desiredQuantity;
  }
  if (parsed.data.priority !== undefined) updates.priority = parsed.data.priority;
  if (parsed.data.targetPriceGbp !== undefined) {
    updates.targetPricePence =
      parsed.data.targetPriceGbp === null
        ? null
        : Math.round(parsed.data.targetPriceGbp * 100);
  }
  if (parsed.data.notes !== undefined) updates.notes = parsed.data.notes;

  const [updated] = await db
    .update(wishlistItems)
    .set(updates)
    .where(
      and(
        eq(wishlistItems.id, parsed.data.id),
        eq(wishlistItems.userId, user.id)
      )
    )
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Wishlist item not found" }, { status: 404 });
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
  const cardId = req.nextUrl.searchParams.get("cardId")?.trim();

  if (id) {
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ error: "Invalid id parameter" }, { status: 400 });
    }
    await db
      .delete(wishlistItems)
      .where(and(eq(wishlistItems.id, id), eq(wishlistItems.userId, user.id)));
    return NextResponse.json({ ok: true });
  }

  if (cardId) {
    await db
      .delete(wishlistItems)
      .where(
        and(eq(wishlistItems.cardId, cardId), eq(wishlistItems.userId, user.id))
      );
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json(
    { error: "Provide id or cardId parameter" },
    { status: 400 }
  );
}
