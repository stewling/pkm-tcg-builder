import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { collectionItems, wishlistItems } from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";

const acquireSchema = z.object({
  wishlistId: z.string().uuid(),
  quantityAcquired: z.number().int().min(1).max(99).optional(),
  variant: z
    .enum(["normal", "reverse", "holo", "promo", "firstEdition", "stamped"])
    .optional(),
});

/**
 * 1-tap "Got It -> Move to Collection": adds card to user's collection and decrements/removes from wishlist.
 */
export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = acquireSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const [wish] = await db
    .select()
    .from(wishlistItems)
    .where(
      and(
        eq(wishlistItems.id, parsed.data.wishlistId),
        eq(wishlistItems.userId, user.id)
      )
    )
    .limit(1);

  if (!wish) {
    return NextResponse.json({ error: "Wishlist item not found" }, { status: 404 });
  }

  const qty = parsed.data.quantityAcquired ?? wish.desiredQuantity;
  const resolvedVariant =
    parsed.data.variant ??
    (["normal", "reverse", "holo", "promo", "firstEdition", "stamped"].includes(
      wish.desiredVariant
    )
      ? wish.desiredVariant
      : "normal");

  // Add to collection (merge if matching ungraded item exists)
  const [existing] = await db
    .select()
    .from(collectionItems)
    .where(
      and(
        eq(collectionItems.userId, user.id),
        eq(collectionItems.cardId, wish.cardId),
        eq(collectionItems.variant, resolvedVariant),
        eq(collectionItems.condition, "NM"),
        eq(collectionItems.isGraded, false)
      )
    )
    .limit(1);

  if (existing) {
    await db
      .update(collectionItems)
      .set({
        quantity: existing.quantity + qty,
        updatedAt: new Date(),
      })
      .where(
        and(eq(collectionItems.id, existing.id), eq(collectionItems.userId, user.id))
      );
  } else {
    await db.insert(collectionItems).values({
      userId: user.id,
      cardId: wish.cardId,
      variant: resolvedVariant,
      condition: "NM",
      isGraded: false,
      quantity: qty,
      forTradeQty: 0,
      binderTag: "",
      updatedAt: new Date(),
    });
  }

  const remaining = wish.desiredQuantity - qty;
  if (remaining <= 0) {
    await db
      .delete(wishlistItems)
      .where(and(eq(wishlistItems.id, wish.id), eq(wishlistItems.userId, user.id)));
  } else {
    await db
      .update(wishlistItems)
      .set({ desiredQuantity: remaining })
      .where(and(eq(wishlistItems.id, wish.id), eq(wishlistItems.userId, user.id)));
  }

  return NextResponse.json({ ok: true, removedFromWishlist: remaining <= 0 });
}
