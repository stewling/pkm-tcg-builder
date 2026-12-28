import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, asc, desc, eq, ilike, or } from "drizzle-orm";
import { db } from "@/db";
import {
  cards,
  cardSets,
  collectionItems,
  collectionValueSnapshots,
  customCollections,
  wishlistItems,
} from "@/db/schema";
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

const addCollectionSchema = z.object({
  cardId: z.string().min(1).max(120),
  variant: z
    .enum(["normal", "reverse", "holo", "promo", "firstEdition", "stamped"])
    .default("normal"),
  condition: z.enum(["NM", "LP", "MP", "HP", "DMG"]).default("NM"),
  isGraded: z.boolean().default(false),
  isFavorite: z.boolean().default(false),
  excludeFromDecks: z.boolean().default(false),
  isPackPull: z.boolean().default(false),
  customCollectionId: z.string().uuid().nullable().optional(),
  gradingCompany: z.string().trim().max(30).nullable().optional(),
  gradeValue: z.string().trim().max(20).nullable().optional(),
  quantity: z.number().int().min(1).max(999).default(1),
  forTradeQty: z.number().int().min(0).max(999).default(0),
  paidGbp: z.number().min(0).max(100_000).nullable().optional(),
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
  isFavorite: z.boolean().optional(),
  excludeFromDecks: z.boolean().optional(),
  isPackPull: z.boolean().optional(),
  customCollectionId: z.string().uuid().nullable().optional(),
  gradingCompany: z.string().trim().max(30).nullable().optional(),
  gradeValue: z.string().trim().max(20).nullable().optional(),
  forTradeQty: z.number().int().min(0).max(999).optional(),
  paidGbp: z.number().min(0).max(100_000).nullable().optional(),
  binderTag: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(300).optional(),
});

export async function GET(req: NextRequest) {
  const { user, error } = await requireUser();
  if (error) return error;

  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") ?? "").trim();
  const cardIdFilter = (sp.get("cardId") ?? "").trim();
  const setId = (sp.get("setId") ?? "").trim();
  const gradedFilter = sp.get("graded"); // "true" | "false" | null
  const favoritesOnly = sp.get("favorites") === "true";
  const customCollectionId = (sp.get("customCollectionId") ?? "").trim();
  const binderTag = (sp.get("binderTag") ?? "").trim();

  const conditions = [eq(collectionItems.userId, user.id)];
  if (cardIdFilter) conditions.push(eq(collectionItems.cardId, cardIdFilter));
  if (setId) conditions.push(eq(cards.setId, setId));
  if (gradedFilter === "true") conditions.push(eq(collectionItems.isGraded, true));
  if (gradedFilter === "false") conditions.push(eq(collectionItems.isGraded, false));
  if (favoritesOnly) conditions.push(eq(collectionItems.isFavorite, true));
  if (customCollectionId && z.string().uuid().safeParse(customCollectionId).success) {
    conditions.push(eq(collectionItems.customCollectionId, customCollectionId));
  }
  if (binderTag) conditions.push(ilike(collectionItems.binderTag, `%${binderTag}%`));
  if (q) {
    const pattern = `%${q}%`;
    conditions.push(
      or(
        ilike(cards.name, pattern),
        ilike(cards.localId, pattern),
        ilike(cardSets.name, pattern),
        ilike(collectionItems.binderTag, pattern),
        ilike(customCollections.name, pattern)
      )!
    );
  }

  const rows = await db
    .select({
      id: collectionItems.id,
      cardId: collectionItems.cardId,
      customCollectionId: collectionItems.customCollectionId,
      customCollectionName: customCollections.name,
      customCollectionExcludesDecks: customCollections.excludeFromDecks,
      variant: collectionItems.variant,
      condition: collectionItems.condition,
      isGraded: collectionItems.isGraded,
      isFavorite: collectionItems.isFavorite,
      excludeFromDecks: collectionItems.excludeFromDecks,
      isPackPull: collectionItems.isPackPull,
      gradingCompany: collectionItems.gradingCompany,
      gradeValue: collectionItems.gradeValue,
      quantity: collectionItems.quantity,
      forTradeQty: collectionItems.forTradeQty,
      paidPence: collectionItems.paidPence,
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
      hp: cards.hp,
      types: cards.types,
      evolvesFrom: cards.evolvesFrom,
      abilities: cards.abilities,
      attacks: cards.attacks,
      retreatCost: cards.retreatCost,
      rarity: cards.rarity,
      regulationMark: cards.regulationMark,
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
    .leftJoin(
      customCollections,
      eq(collectionItems.customCollectionId, customCollections.id)
    )
    .where(and(...conditions))
    .orderBy(desc(collectionItems.updatedAt));

  let totalCards = 0;
  let playableCards = 0;
  let gradedSlabs = 0;
  let collectorOnlyCards = 0;
  let favoritesCount = 0;
  const uniqueCardIds = new Set<string>();

  let totalPaidPence = 0;
  let paidTrackedItems = 0;
  let packPullCount = 0;
  let trackedMarketPence = 0;

  const mapped = rows.map((r) => {
    const isDeckExcluded =
      r.isGraded ||
      r.excludeFromDecks ||
      Boolean(r.customCollectionExcludesDecks);

    totalCards += r.quantity;
    if (r.isGraded) gradedSlabs += r.quantity;
    if (r.isPackPull) packPullCount += r.quantity;
    if (isDeckExcluded) collectorOnlyCards += r.quantity;
    else playableCards += r.quantity;
    if (r.isFavorite) favoritesCount += 1;
    uniqueCardIds.add(r.cardId);

    const unitPrice = resolveCardPriceRange(r.pricing, r.variant);
    const totalAvgGbp =
      unitPrice?.avgGbp !== null && unitPrice?.avgGbp !== undefined
        ? round2(unitPrice.avgGbp * r.quantity)
        : null;

    const paidUnitGbp =
      !r.isPackPull && r.paidPence !== null && r.paidPence !== undefined
        ? round2(r.paidPence / 100)
        : null;
    const paidTotalGbp =
      paidUnitGbp !== null ? round2(paidUnitGbp * r.quantity) : null;
    const gainLossGbp =
      paidTotalGbp !== null && totalAvgGbp !== null
        ? round2(totalAvgGbp - paidTotalGbp)
        : null;

    if (!r.isPackPull && r.paidPence !== null && r.paidPence !== undefined) {
      totalPaidPence += r.paidPence * r.quantity;
      paidTrackedItems += r.quantity;
      if (totalAvgGbp !== null) {
        trackedMarketPence += Math.round(totalAvgGbp * 100);
      }
    }

    return {
      ...r,
      isDeckExcluded,
      pricing: r.pricing ?? null,
      unitPrice,
      totalAvgGbp,
      paidUnitGbp,
      paidTotalGbp,
      gainLossGbp,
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

  const valuation = aggregateValuation(
    rows.map((r) => ({
      pricing: r.pricing,
      quantity: r.quantity,
      variant: r.variant,
    }))
  );

  const totalPaidGbp = round2(totalPaidPence / 100);
  const trackedMarketGbp = round2(trackedMarketPence / 100);
  const gainLossGbp =
    paidTrackedItems > 0 && trackedMarketPence > 0
      ? round2(trackedMarketGbp - totalPaidGbp)
      : null;
  const gainLossPct =
    gainLossGbp !== null && totalPaidGbp > 0
      ? Math.round((gainLossGbp / totalPaidGbp) * 1000) / 10
      : null;

  const isUnfiltered =
    !q &&
    !cardIdFilter &&
    !setId &&
    !gradedFilter &&
    !favoritesOnly &&
    !customCollectionId &&
    !binderTag;

  // Record today's collection valuation snapshot for unfiltered binder loads (non-blocking)
  if (isUnfiltered && totalCards > 0) {
    const today = new Date().toISOString().slice(0, 10);
    const totalAvgPence = Math.round((valuation.avgGbp ?? 0) * 100);
    await db
      .insert(collectionValueSnapshots)
      .values({
        userId: user.id,
        snapshotDate: today,
        totalAvgPence,
        totalPaidPence,
        totalCards,
      })
      .onConflictDoUpdate({
        target: [
          collectionValueSnapshots.userId,
          collectionValueSnapshots.snapshotDate,
        ],
        set: { totalAvgPence, totalPaidPence, totalCards },
      })
      .catch(() => {});
  }

  let valueHistory: Array<{
    date: string;
    avgGbp: number;
    paidGbp: number;
    totalCards: number;
  }> = [];
  if (isUnfiltered) {
    const snaps = await db
      .select()
      .from(collectionValueSnapshots)
      .where(eq(collectionValueSnapshots.userId, user.id))
      .orderBy(asc(collectionValueSnapshots.snapshotDate))
      .limit(26)
      .catch(() => []);
    valueHistory = snaps.map((s) => ({
      date: s.snapshotDate,
      avgGbp: round2(s.totalAvgPence / 100),
      paidGbp: round2(s.totalPaidPence / 100),
      totalCards: s.totalCards,
    }));
  }

  const topValuableCards = [...mapped]
    .filter((m) => m.unitPrice?.avgGbp !== null && m.unitPrice?.avgGbp !== undefined)
    .sort((a, b) => (b.unitPrice?.avgGbp ?? 0) - (a.unitPrice?.avgGbp ?? 0))
    .slice(0, 10)
    .map((m) => ({
      id: m.id,
      cardId: m.cardId,
      cardName: m.cardName,
      setName: m.setName,
      localId: m.localId,
      variant: m.variant,
      isGraded: m.isGraded,
      gradingCompany: m.gradingCompany,
      gradeValue: m.gradeValue,
      quantity: m.quantity,
      unitAvgGbp: m.unitPrice?.avgGbp ?? 0,
      totalAvgGbp: m.totalAvgGbp ?? 0,
      paidUnitGbp: m.paidUnitGbp,
      gainLossGbp: m.gainLossGbp,
      thumbUrl: m.thumbUrl,
    }));

  return NextResponse.json({
    items: mapped,
    summary: {
      totalCards,
      playableCards,
      gradedSlabs,
      collectorOnlyCards,
      favoritesCount,
      uniqueCards: uniqueCardIds.size,
      valuation,
      paidSummary: {
        totalPaidGbp,
        trackedMarketGbp,
        paidTrackedItems,
        packPullCount,
        gainLossGbp,
        gainLossPct,
      },
      valueHistory,
      topValuableCards,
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

  // Verify customCollectionId belongs to the authenticated user (IDOR protection)
  let validCustomColId: string | null = null;
  if (data.customCollectionId) {
    const [col] = await db
      .select({ id: customCollections.id })
      .from(customCollections)
      .where(
        and(
          eq(customCollections.id, data.customCollectionId),
          eq(customCollections.userId, user.id)
        )
      )
      .limit(1);
    if (!col) {
      return NextResponse.json(
        { error: "Custom collection not found" },
        { status: 404 }
      );
    }
    validCustomColId = col.id;
  }

  // Merge ungraded entries with matching (cardId, variant, condition, binderTag, customCollectionId, excludeFromDecks, isPackPull)
  const paidPenceVal =
    !data.isPackPull && data.paidGbp !== undefined && data.paidGbp !== null
      ? Math.round(data.paidGbp * 100)
      : null;

  if (!data.isGraded && !validCustomColId && paidPenceVal === null) {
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
          eq(collectionItems.excludeFromDecks, data.excludeFromDecks),
          eq(collectionItems.isPackPull, data.isPackPull),
          eq(collectionItems.binderTag, data.binderTag)
        )
      )
      .limit(1);

    if (existing && !existing.customCollectionId) {
      const nextQty = existing.quantity + data.quantity;
      const nextTrade = Math.min(nextQty, existing.forTradeQty + data.forTradeQty);
      const [updated] = await db
        .update(collectionItems)
        .set({
          quantity: nextQty,
          forTradeQty: data.excludeFromDecks ? 0 : nextTrade,
          isFavorite: existing.isFavorite || data.isFavorite,
          updatedAt: new Date(),
        })
        .where(
          and(eq(collectionItems.id, existing.id), eq(collectionItems.userId, user.id))
        )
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
      customCollectionId: validCustomColId,
      variant: data.variant,
      condition: data.condition,
      isGraded: data.isGraded,
      isFavorite: data.isFavorite,
      excludeFromDecks: data.excludeFromDecks,
      isPackPull: data.isPackPull,
      gradingCompany: data.isGraded ? (data.gradingCompany || "ACE") : null,
      gradeValue: data.isGraded ? (data.gradeValue || "10") : null,
      quantity: data.quantity,
      forTradeQty:
        data.isGraded || data.excludeFromDecks
          ? 0
          : Math.min(data.quantity, data.forTradeQty),
      paidPence: paidPenceVal,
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
  if (data.isFavorite !== undefined) updates.isFavorite = data.isFavorite;
  if (data.excludeFromDecks !== undefined) {
    updates.excludeFromDecks = data.excludeFromDecks;
    if (data.excludeFromDecks) updates.forTradeQty = 0;
  }
  if (data.isPackPull !== undefined) {
    updates.isPackPull = data.isPackPull;
    if (data.isPackPull) updates.paidPence = null;
  }
  if (data.customCollectionId !== undefined) {
    if (data.customCollectionId === null) {
      updates.customCollectionId = null;
    } else {
      const [col] = await db
        .select({ id: customCollections.id })
        .from(customCollections)
        .where(
          and(
            eq(customCollections.id, data.customCollectionId),
            eq(customCollections.userId, user.id)
          )
        )
        .limit(1);
      if (!col) {
        return NextResponse.json(
          { error: "Custom collection not found" },
          { status: 404 }
        );
      }
      updates.customCollectionId = col.id;
    }
  }
  if (data.gradingCompany !== undefined) updates.gradingCompany = data.gradingCompany;
  if (data.gradeValue !== undefined) updates.gradeValue = data.gradeValue;
  if (data.forTradeQty !== undefined) updates.forTradeQty = data.forTradeQty;
  if (data.paidGbp !== undefined && !data.isPackPull) {
    updates.paidPence =
      data.paidGbp === null ? null : Math.round(data.paidGbp * 100);
  }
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
