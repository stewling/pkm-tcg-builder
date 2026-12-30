import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, ilike, inArray, or, sql, asc } from "drizzle-orm";
import { db } from "@/db";
import { cards, cardSets, collectionItems, wishlistItems } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import {
  getCardHighResRelativePath,
  toCardThumbUrl,
  toMediaUrl,
} from "@/lib/media-cache";
import { matchCardNameToDexIds, NATIONAL_POKEDEX } from "@/lib/pokedex";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  const sp = req.nextUrl.searchParams;

  const q = (sp.get("q") ?? "").trim();
  const dexIdParam = Number.parseInt(sp.get("dexId") ?? "", 10);
  const dexSpecies =
    Number.isFinite(dexIdParam) && dexIdParam >= 1 && dexIdParam <= 1025
      ? NATIONAL_POKEDEX.find((s) => s.dexId === dexIdParam) ?? null
      : null;
  const setId = (sp.get("setId") ?? "").trim();
  const supertype = dexSpecies ? "Pokemon" : (sp.get("supertype") ?? "").trim();
  const typeFilter = (sp.get("type") ?? "").trim();
  const regulationMark = (sp.get("regulationMark") ?? "").trim();
  const hideOwned = sp.get("hideOwned") === "true";
  const missingReverse = sp.get("missingReverse") === "true";
  const sort = (sp.get("sort") ?? "").trim(); // "" | "price_desc" | "price_asc" | "name_asc" | "set_order"
  const minPriceGbp = Number.parseFloat(sp.get("minPriceGbp") ?? "");
  const page = Math.max(1, Number.parseInt(sp.get("page") ?? "1", 10) || 1);
  const showAll = sp.get("showAll") === "true" || Boolean(setId);
  const requestedLimit = Number.parseInt(sp.get("limit") ?? "24", 10) || 24;
  // When viewing a specific UK set, return all cards in the set (no pagination).
  // When viewing All UK Sets with showAll=true, cap at 500 to keep mobile browsers fast.
  const limit = setId
    ? 1000
    : showAll
      ? Math.min(500, Math.max(24, requestedLimit))
      : Math.min(60, Math.max(1, requestedLimit));
  const offset = showAll ? 0 : (page - 1) * limit;

  const conditions = [];

  if (setId) {
    conditions.push(eq(cards.setId, setId));
  }
  if (supertype) {
    conditions.push(ilike(cards.supertype, supertype));
  }
  if (typeFilter) {
    conditions.push(sql`${cards.types} @> ${JSON.stringify([typeFilter])}::jsonb`);
  }
  if (regulationMark) {
    conditions.push(eq(cards.regulationMark, regulationMark.toUpperCase()));
  }
  if (hideOwned && user) {
    conditions.push(
      sql`NOT EXISTS (SELECT 1 FROM collection_items ci WHERE ci.user_id = ${user.id} AND ci.card_id = ${cards.id} AND ci.quantity > 0)`
    );
  }
  if (missingReverse && user) {
    conditions.push(
      sql`(${cards.variants}->>'reverse')::boolean IS TRUE AND NOT EXISTS (SELECT 1 FROM collection_items ci WHERE ci.user_id = ${user.id} AND ci.card_id = ${cards.id} AND ci.variant = 'reverse' AND ci.quantity > 0)`
    );
  }
  if (Number.isFinite(minPriceGbp) && minPriceGbp > 0) {
    conditions.push(
      sql`${cards.priceAvgPence} >= ${Math.round(minPriceGbp * 100)}`
    );
  }

  // Exact National Pokedex species filter (prevents "Mew" from matching "Mewtwo", "Paras" from "Parasect", etc.)
  if (dexSpecies) {
    const cleanToken = dexSpecies.name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[♀♂]/g, "")
      .replace(/[’`]/g, "'")
      .trim();
    const primaryWord =
      cleanToken.split(/[\s-]+/).find((w) => w.length >= 2) ?? cleanToken;
    conditions.push(ilike(cards.name, `%${primaryWord}%`));
  }

  // Smart shorthand lookup: e.g. "SVI 125", "sv03 125", "125/197", or name/text search
  if (q) {
    const shorthandMatch = q.match(/^([a-zA-Z0-9]{2,6})\s+#?(\d{1,3}[a-z]?)(?:\/\d+)?$/);
    const fracMatch = q.match(/^#?(\d{1,3}[a-z]?)\/\d+$/);

    if (shorthandMatch) {
      const code = shorthandMatch[1];
      const num = shorthandMatch[2].replace(/^0+(?=\d)/, "");
      conditions.push(
        and(
          or(
            ilike(cardSets.ptcgoCode, code),
            ilike(cards.setId, `${code}%`),
            ilike(cardSets.name, `%${code}%`)
          ),
          or(eq(cards.localId, num), eq(cards.localId, shorthandMatch[2]))
        )
      );
    } else if (fracMatch) {
      const num = fracMatch[1].replace(/^0+(?=\d)/, "");
      conditions.push(or(eq(cards.localId, num), eq(cards.localId, fracMatch[1])));
    } else {
      const pattern = `%${q}%`;
      conditions.push(
        or(
          ilike(cards.name, pattern),
          ilike(cards.localId, pattern),
          ilike(cards.rulesText, pattern),
          ilike(cardSets.name, pattern)
        )
      );
    }
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const baseQuery = db
    .select({
      id: cards.id,
      setId: cards.setId,
      setName: cardSets.name,
      setSeries: cardSets.series,
      setReleaseDate: cardSets.releaseDate,
      setOfficialCount: cardSets.officialCount,
      setTotalCount: cardSets.totalCount,
      ptcgoCode: cardSets.ptcgoCode,
      localId: cards.localId,
      name: cards.name,
      supertype: cards.supertype,
      subtypes: cards.subtypes,
      hp: cards.hp,
      types: cards.types,
      evolvesFrom: cards.evolvesFrom,
      abilities: cards.abilities,
      attacks: cards.attacks,
      weaknesses: cards.weaknesses,
      retreatCost: cards.retreatCost,
      regulationMark: cards.regulationMark,
      legalities: cards.legalities,
      rarity: cards.rarity,
      variants: cards.variants,
      roleTags: cards.roleTags,
      rulesText: cards.rulesText,
      imageSmall: cards.imageSmall,
      imageLarge: cards.imageLarge,
      localThumbPath: cards.localThumbPath,
      localHighResPath: cards.localHighResPath,
      pricing: cards.pricing,
    })
    .from(cards)
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(whereClause)
    .orderBy(
      ...(sort === "price_desc"
        ? [
            sql`${cards.priceAvgPence} DESC NULLS LAST`,
            desc(cardSets.releaseDate),
            asc(cards.name),
          ]
        : sort === "price_asc"
          ? [
              sql`${cards.priceAvgPence} ASC NULLS LAST`,
              asc(cards.name),
            ]
          : sort === "name_asc"
            ? [asc(cards.name), desc(cardSets.releaseDate)]
            : setId || sort === "set_order"
              ? [
                  sql`NULLIF(regexp_replace(${cards.localId}, '[^0-9]', '', 'g'), '')::int NULLS LAST`,
                  asc(cards.localId),
                ]
              : [
                  sql`CASE WHEN ${cards.localThumbPath} <> '' OR ${cards.imageSmall} <> '' THEN 0 ELSE 1 END`,
                  desc(cardSets.releaseDate),
                  sql`NULLIF(regexp_replace(${cards.localId}, '[^0-9]', '', 'g'), '')::int NULLS LAST`,
                  asc(cards.localId),
                ])
    );

  let rows;
  let total = 0;

  if (dexSpecies) {
    const candidates = await baseQuery.limit(1000);
    const exactMatches = candidates.filter((r) =>
      matchCardNameToDexIds(r.name, r.supertype).includes(dexSpecies.dexId)
    );
    total = exactMatches.length;
    rows = exactMatches.slice(offset, offset + limit);
  } else {
    rows = await baseQuery.limit(limit).offset(offset);
    const [countRow] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(cards)
      .innerJoin(cardSets, eq(cards.setId, cardSets.id))
      .where(whereClause);
    total = countRow?.total ?? 0;
  }

  // Attach logged-in user's owned (ungraded + graded) and wishlist flags
  const ownedMap = new Map<string, { ungraded: number; graded: number }>();
  const wishSet = new Set<string>();

  if (user && rows.length > 0) {
    const cardIds = rows.map((r) => r.id);
    const colRows = await db
      .select({
        cardId: collectionItems.cardId,
        isGraded: collectionItems.isGraded,
        quantity: collectionItems.quantity,
      })
      .from(collectionItems)
      .where(
        and(
          eq(collectionItems.userId, user.id),
          inArray(collectionItems.cardId, cardIds)
        )
      );

    for (const c of colRows) {
      const curr = ownedMap.get(c.cardId) ?? { ungraded: 0, graded: 0 };
      if (c.isGraded) curr.graded += c.quantity;
      else curr.ungraded += c.quantity;
      ownedMap.set(c.cardId, curr);
    }

    const wishRows = await db
      .select({ cardId: wishlistItems.cardId })
      .from(wishlistItems)
      .where(
        and(
          eq(wishlistItems.userId, user.id),
          inArray(wishlistItems.cardId, cardIds)
        )
      );
    for (const w of wishRows) wishSet.add(w.cardId);
  }

  return NextResponse.json({
    dexSpecies: dexSpecies
      ? { dexId: dexSpecies.dexId, name: dexSpecies.name }
      : null,
    cards: rows.map((r) => ({
      ...r,
      thumbUrl: toCardThumbUrl({
        setId: r.setId,
        cardId: r.id,
        localThumbPath: r.localThumbPath,
        imageSmall: r.imageSmall,
      }),
      highResUrl: r.imageLarge || r.imageSmall
        ? toMediaUrl(
            r.localHighResPath || getCardHighResRelativePath(r.setId, r.id)
          )
        : "/card-placeholder.svg",
      ownedUngraded: ownedMap.get(r.id)?.ungraded ?? 0,
      ownedGraded: ownedMap.get(r.id)?.graded ?? 0,
      inWishlist: wishSet.has(r.id),
    })),
    pagination: {
      page: showAll ? 1 : page,
      limit,
      total,
      totalPages: showAll ? 1 : Math.ceil(total / limit),
      showingAll: showAll,
    },
  });
}
