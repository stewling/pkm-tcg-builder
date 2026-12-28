import { NextResponse } from "next/server";
import { and, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db";
import {
  cards,
  cardSets,
  collectionItems,
  customCollections,
  users,
  userSettings,
  wishlistItems,
} from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { toMediaUrl } from "@/lib/media-cache";

export const dynamic = "force-dynamic";

interface TradeCardSummary {
  cardId: string;
  cardName: string;
  setName: string;
  localId: string;
  thumbUrl: string;
  availableQty: number;
  desiredQty: number;
  variant: string;
}

/**
 * Opt-in Friend Trade Matcher:
 * Strictly compares only users who enabled `enableTradeMatching = true`.
 * Excludes graded slabs from auto-offered spares.
 */
export async function GET() {
  const { user, error } = await requireUser();
  if (error) return error;

  if (!user.enableTradeMatching) {
    return NextResponse.json({
      enabled: false,
      friends: [],
    });
  }

  // Find all other opted-in users on this server
  const optedInFriends = await db
    .select({
      userId: users.id,
      username: users.username,
      autoOfferSparesOverFour: userSettings.autoOfferSparesOverFour,
    })
    .from(users)
    .innerJoin(userSettings, eq(userSettings.userId, users.id))
    .where(
      and(
        eq(userSettings.enableTradeMatching, true),
        ne(users.id, user.id)
      )
    );

  if (optedInFriends.length === 0) {
    return NextResponse.json({ enabled: true, friends: [] });
  }

  const allParticipantIds = [user.id, ...optedInFriends.map((f) => f.userId)];

  // Fetch wishlists for all opted-in participants
  const allWishes = await db
    .select({
      userId: wishlistItems.userId,
      cardId: wishlistItems.cardId,
      desiredQuantity: wishlistItems.desiredQuantity,
      desiredVariant: wishlistItems.desiredVariant,
      cardName: cards.name,
      localId: cards.localId,
      setName: cardSets.name,
      imageSmall: cards.imageSmall,
      localThumbPath: cards.localThumbPath,
    })
    .from(wishlistItems)
    .innerJoin(cards, eq(wishlistItems.cardId, cards.id))
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(inArray(wishlistItems.userId, allParticipantIds));

  // Fetch playable ungraded collection rows for all opted-in participants (excluding collector-only cards!)
  const allColsRaw = await db
    .select({
      userId: collectionItems.userId,
      cardId: collectionItems.cardId,
      quantity: collectionItems.quantity,
      forTradeQty: collectionItems.forTradeQty,
      variant: collectionItems.variant,
      excludeFromDecks: collectionItems.excludeFromDecks,
      customColExcludesDecks: customCollections.excludeFromDecks,
      cardName: cards.name,
      localId: cards.localId,
      setName: cardSets.name,
      imageSmall: cards.imageSmall,
      localThumbPath: cards.localThumbPath,
    })
    .from(collectionItems)
    .innerJoin(cards, eq(collectionItems.cardId, cards.id))
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .leftJoin(
      customCollections,
      eq(collectionItems.customCollectionId, customCollections.id)
    )
    .where(
      and(
        inArray(collectionItems.userId, allParticipantIds),
        eq(collectionItems.isGraded, false)
      )
    );

  const allCols = allColsRaw.filter(
    (c) => !c.excludeFromDecks && !c.customColExcludesDecks
  );

  // Compute tradeable spares map per user: userId -> cardId -> qty
  const autoOfferByUser = new Map<string, boolean>([
    [user.id, user.autoOfferSparesOverFour],
    ...optedInFriends.map(
      (f) => [f.userId, f.autoOfferSparesOverFour] as [string, boolean]
    ),
  ]);

  const tradePoolByUser = new Map<
    string,
    Map<
      string,
      {
        qty: number;
        variant: string;
        cardName: string;
        setName: string;
        localId: string;
        thumbUrl: string;
      }
    >
  >();

  // First sum total ungraded qty & explicit forTradeQty per (userId, cardId)
  const rawSums = new Map<
    string,
    Map<
      string,
      {
        totalQty: number;
        explicitTrade: number;
        variant: string;
        cardName: string;
        setName: string;
        localId: string;
        thumbUrl: string;
      }
    >
  >();

  for (const row of allCols) {
    let uMap = rawSums.get(row.userId);
    if (!uMap) {
      uMap = new Map();
      rawSums.set(row.userId, uMap);
    }
    const existing = uMap.get(row.cardId);
    if (existing) {
      existing.totalQty += row.quantity;
      existing.explicitTrade += row.forTradeQty;
    } else {
      uMap.set(row.cardId, {
        totalQty: row.quantity,
        explicitTrade: row.forTradeQty,
        variant: row.variant,
        cardName: row.cardName,
        setName: row.setName,
        localId: row.localId,
        thumbUrl: toMediaUrl(row.localThumbPath, row.imageSmall),
      });
    }
  }

  for (const [uid, cardMap] of rawSums.entries()) {
    const autoOffer = autoOfferByUser.get(uid) ?? false;
    const pool = new Map<
      string,
      {
        qty: number;
        variant: string;
        cardName: string;
        setName: string;
        localId: string;
        thumbUrl: string;
      }
    >();
    for (const [cid, info] of cardMap.entries()) {
      const autoExtra = autoOffer ? Math.max(0, info.totalQty - 4) : 0;
      const available = Math.max(info.explicitTrade, autoExtra);
      if (available > 0) {
        pool.set(cid, {
          qty: available,
          variant: info.variant,
          cardName: info.cardName,
          setName: info.setName,
          localId: info.localId,
          thumbUrl: info.thumbUrl,
        });
      }
    }
    tradePoolByUser.set(uid, pool);
  }

  const myWishes = allWishes.filter((w) => w.userId === user.id);
  const myTradePool = tradePoolByUser.get(user.id) ?? new Map();

  const matches = optedInFriends
    .map((friend) => {
      const friendPool = tradePoolByUser.get(friend.userId) ?? new Map();
      const friendWishes = allWishes.filter((w) => w.userId === friend.userId);

      const theyHaveForYou: TradeCardSummary[] = [];
      for (const w of myWishes) {
        const avail = friendPool.get(w.cardId);
        if (avail) {
          theyHaveForYou.push({
            cardId: w.cardId,
            cardName: w.cardName,
            setName: w.setName,
            localId: w.localId,
            thumbUrl: toMediaUrl(w.localThumbPath, w.imageSmall),
            availableQty: avail.qty,
            desiredQty: w.desiredQuantity,
            variant: avail.variant,
          });
        }
      }

      const youHaveForThem: TradeCardSummary[] = [];
      for (const fw of friendWishes) {
        const avail = myTradePool.get(fw.cardId);
        if (avail) {
          youHaveForThem.push({
            cardId: fw.cardId,
            cardName: fw.cardName,
            setName: fw.setName,
            localId: fw.localId,
            thumbUrl: toMediaUrl(fw.localThumbPath, fw.imageSmall),
            availableQty: avail.qty,
            desiredQty: fw.desiredQuantity,
            variant: avail.variant,
          });
        }
      }

      return {
        username: friend.username,
        isMutual: theyHaveForYou.length > 0 && youHaveForThem.length > 0,
        theyHaveForYou,
        youHaveForThem,
      };
    })
    .filter((f) => f.theyHaveForYou.length > 0 || f.youHaveForThem.length > 0)
    .sort((a, b) => Number(b.isMutual) - Number(a.isMutual));

  return NextResponse.json({
    enabled: true,
    friends: matches,
  });
}
