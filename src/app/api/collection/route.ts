import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, asc, desc, eq, gte, ilike, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import {
  cardPriceHistory,
  cards,
  cardSets,
  collectionItems,
  collectionValueSnapshots,
  customCollections,
  soldLedgerItems,
  wishlistItems,
} from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import {
  CARD_LANGUAGE_CODES,
  summarizeSoldLedger,
} from "@/lib/collector-utils";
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
  condition: z.enum(["NM", "LP", "MP", "HP", "DMG", "Graded"]).default("NM"),
  language: z.enum(CARD_LANGUAGE_CODES).default("EN"),
  isGraded: z.boolean().default(false),
  isFavorite: z.boolean().default(false),
  excludeFromDecks: z.boolean().default(false),
  isPackPull: z.boolean().default(false),
  customCollectionId: z.string().uuid().nullable().optional(),
  gradingCompany: z.string().trim().max(30).nullable().optional(),
  gradeValue: z.string().trim().max(20).nullable().optional(),
  certNumber: z.string().trim().max(40).nullable().optional(),
  slabValueGbp: z.number().min(0).max(500_000).nullable().optional(),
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
  condition: z.enum(["NM", "LP", "MP", "HP", "DMG", "Graded"]).optional(),
  language: z.enum(CARD_LANGUAGE_CODES).optional(),
  isGraded: z.boolean().optional(),
  isFavorite: z.boolean().optional(),
  excludeFromDecks: z.boolean().optional(),
  isPackPull: z.boolean().optional(),
  customCollectionId: z.string().uuid().nullable().optional(),
  gradingCompany: z.string().trim().max(30).nullable().optional(),
  gradeValue: z.string().trim().max(20).nullable().optional(),
  certNumber: z.string().trim().max(40).nullable().optional(),
  slabValueGbp: z.number().min(0).max(500_000).nullable().optional(),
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
      language: collectionItems.language,
      isGraded: collectionItems.isGraded,
      isFavorite: collectionItems.isFavorite,
      excludeFromDecks: collectionItems.excludeFromDecks,
      isPackPull: collectionItems.isPackPull,
      gradingCompany: collectionItems.gradingCompany,
      gradeValue: collectionItems.gradeValue,
      certNumber: collectionItems.certNumber,
      slabValuePence: collectionItems.slabValuePence,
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

    const rawUnitPrice = resolveCardPriceRange(r.pricing, r.variant);
    const slabValueGbp =
      r.isGraded && r.slabValuePence !== null && r.slabValuePence !== undefined
        ? round2(r.slabValuePence / 100)
        : null;
    const unitPrice =
      slabValueGbp !== null
        ? { lowGbp: slabValueGbp, avgGbp: slabValueGbp, highGbp: slabValueGbp }
        : rawUnitPrice;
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
      language: r.language || "EN",
      slabValueGbp,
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

  // Compute total valuation using custom slab values when provided
  const rawValuation = aggregateValuation(
    rows
      .filter((r) => !(r.isGraded && r.slabValuePence !== null && r.slabValuePence !== undefined))
      .map((r) => ({
        pricing: r.pricing,
        quantity: r.quantity,
        variant: r.variant,
      }))
  );
  let customSlabTotalGbp = 0;
  let customSlabCards = 0;
  for (const m of mapped) {
    if (m.slabValueGbp !== null) {
      customSlabTotalGbp += m.slabValueGbp * m.quantity;
      customSlabCards += m.quantity;
    }
  }
  const valuation = {
    lowGbp: round2(rawValuation.lowGbp + customSlabTotalGbp),
    avgGbp: round2(rawValuation.avgGbp + customSlabTotalGbp),
    highGbp: round2(rawValuation.highGbp + customSlabTotalGbp),
    pricedCopies: rawValuation.pricedCopies + customSlabCards,
    totalCopies: rawValuation.totalCopies + customSlabCards,
  };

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

  // Set Value Breakdown (top 8 sets by owned GBP value)
  const setMap = new Map<
    string,
    { setId: string; setName: string; totalGbp: number; cardCount: number }
  >();
  for (const m of mapped) {
    const val = m.totalAvgGbp ?? 0;
    const curr = setMap.get(m.setId) ?? {
      setId: m.setId,
      setName: m.setName,
      totalGbp: 0,
      cardCount: 0,
    };
    curr.totalGbp = round2(curr.totalGbp + val);
    curr.cardCount += m.quantity;
    setMap.set(m.setId, curr);
  }
  const totalValForShare = Math.max(0.01, valuation.avgGbp ?? 0);
  const setValueBreakdown = Array.from(setMap.values())
    .filter((s) => s.totalGbp > 0)
    .sort((a, b) => b.totalGbp - a.totalGbp)
    .slice(0, 8)
    .map((s) => ({
      ...s,
      pctShare: Math.min(
        100,
        Math.round((s.totalGbp / totalValForShare) * 1000) / 10
      ),
    }));

  // 30-Day Biggest Movers (gainers & losers among owned cards with >=2 price snapshots)
  let biggestMovers: {
    gainers: Array<{
      cardId: string;
      cardName: string;
      setName: string;
      localId: string;
      thumbUrl: string;
      oldGbp: number;
      newGbp: number;
      deltaGbp: number;
      deltaPct: number;
    }>;
    losers: Array<{
      cardId: string;
      cardName: string;
      setName: string;
      localId: string;
      thumbUrl: string;
      oldGbp: number;
      newGbp: number;
      deltaGbp: number;
      deltaPct: number;
    }>;
  } = { gainers: [], losers: [] };

  if (isUnfiltered && uniqueCardIds.size > 0) {
    const ownedIdsArr = Array.from(uniqueCardIds).slice(0, 400);
    const cutoff = new Date(Date.now() - 35 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const histRows = await db
      .select({
        cardId: cardPriceHistory.cardId,
        date: cardPriceHistory.snapshotDate,
        avgPence: cardPriceHistory.avgPence,
      })
      .from(cardPriceHistory)
      .where(
        and(
          inArray(cardPriceHistory.cardId, ownedIdsArr),
          gte(cardPriceHistory.snapshotDate, cutoff)
        )
      )
      .orderBy(asc(cardPriceHistory.snapshotDate))
      .catch(() => []);

    const firstLast = new Map<
      string,
      { firstPence: number; lastPence: number; count: number }
    >();
    for (const h of histRows) {
      const entry = firstLast.get(h.cardId);
      if (!entry) {
        firstLast.set(h.cardId, {
          firstPence: h.avgPence,
          lastPence: h.avgPence,
          count: 1,
        });
      } else {
        entry.lastPence = h.avgPence;
        entry.count += 1;
      }
    }

    const metaByCard = new Map(mapped.map((m) => [m.cardId, m]));
    const moverList = [];
    for (const [cid, stats] of firstLast.entries()) {
      if (stats.count < 2 || stats.firstPence <= 0) continue;
      const diffPence = stats.lastPence - stats.firstPence;
      if (diffPence === 0) continue;
      const info = metaByCard.get(cid);
      if (!info) continue;
      moverList.push({
        cardId: cid,
        cardName: info.cardName,
        setName: info.setName,
        localId: info.localId,
        thumbUrl: info.thumbUrl,
        oldGbp: round2(stats.firstPence / 100),
        newGbp: round2(stats.lastPence / 100),
        deltaGbp: round2(diffPence / 100),
        deltaPct: Math.round((diffPence / stats.firstPence) * 1000) / 10,
      });
    }

    biggestMovers = {
      gainers: moverList
        .filter((m) => m.deltaGbp > 0)
        .sort((a, b) => b.deltaGbp - a.deltaGbp)
        .slice(0, 5),
      losers: moverList
        .filter((m) => m.deltaGbp < 0)
        .sort((a, b) => a.deltaGbp - b.deltaGbp)
        .slice(0, 5),
    };
  }

  // Realised P&L summary from Sold / Traded Ledger
  const ledgerRows = isUnfiltered
    ? await db
        .select({
          disposition: soldLedgerItems.disposition,
          quantity: soldLedgerItems.quantity,
          paidPence: soldLedgerItems.paidPence,
          proceedsPence: soldLedgerItems.proceedsPence,
          feesPence: soldLedgerItems.feesPence,
        })
        .from(soldLedgerItems)
        .where(eq(soldLedgerItems.userId, user.id))
        .catch(() => [])
    : [];
  const realisedSummary = summarizeSoldLedger(ledgerRows);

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
      setValueBreakdown,
      biggestMovers,
      realisedSummary,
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

  if (!data.isGraded && data.condition !== "Graded" && !validCustomColId && paidPenceVal === null) {
    const [existing] = await db
      .select()
      .from(collectionItems)
      .where(
        and(
          eq(collectionItems.userId, user.id),
          eq(collectionItems.cardId, data.cardId),
          eq(collectionItems.variant, data.variant),
          eq(collectionItems.condition, data.condition),
          eq(collectionItems.language, data.language),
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

  const effectiveGraded = data.isGraded || data.condition === "Graded";
  const effectiveCondition = effectiveGraded ? "Graded" : data.condition;
  const slabValuePenceVal =
    effectiveGraded && data.slabValueGbp !== undefined && data.slabValueGbp !== null
      ? Math.round(data.slabValueGbp * 100)
      : null;

  const [inserted] = await db
    .insert(collectionItems)
    .values({
      userId: user.id,
      cardId: data.cardId,
      customCollectionId: validCustomColId,
      variant: data.variant,
      condition: effectiveCondition,
      language: data.language,
      isGraded: effectiveGraded,
      isFavorite: data.isFavorite,
      excludeFromDecks: data.excludeFromDecks,
      isPackPull: data.isPackPull,
      gradingCompany: effectiveGraded ? (data.gradingCompany || "ACE") : null,
      gradeValue: effectiveGraded ? (data.gradeValue || "10") : null,
      certNumber: effectiveGraded ? (data.certNumber?.trim() || null) : null,
      slabValuePence: slabValuePenceVal,
      quantity: data.quantity,
      forTradeQty:
        effectiveGraded || data.excludeFromDecks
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
  if (data.language !== undefined) updates.language = data.language;
  if (data.condition !== undefined) {
    updates.condition = data.condition;
    if (data.condition === "Graded") {
      updates.isGraded = true;
      updates.forTradeQty = 0;
    }
  }
  if (data.isGraded !== undefined) {
    updates.isGraded = data.isGraded;
    if (data.isGraded) {
      updates.condition = "Graded";
      updates.forTradeQty = 0;
    } else {
      updates.certNumber = null;
      updates.slabValuePence = null;
    }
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
  if (data.certNumber !== undefined) updates.certNumber = data.certNumber?.trim() || null;
  if (data.slabValueGbp !== undefined) {
    updates.slabValuePence =
      data.slabValueGbp === null ? null : Math.round(data.slabValueGbp * 100);
  }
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
