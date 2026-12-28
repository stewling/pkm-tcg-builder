import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import {
  collectionItems,
  customCollections,
  decks,
  wishlistItems,
} from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";

export const dynamic = "force-dynamic";

const resetSchema = z.object({
  confirmation: z.string().trim(),
  includeCustomCollections: z.boolean().optional().default(true),
  includeWishlist: z.boolean().optional().default(false),
  includeDecks: z.boolean().optional().default(false),
});

/**
 * Full user-scoped collection reset. Requires typing the exact confirmation phrase "DELETE".
 * Only ever deletes the authenticated user's own rows.
 */
export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = resetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid reset request" },
      { status: 400 }
    );
  }

  if (parsed.data.confirmation.toUpperCase() !== "DELETE") {
    return NextResponse.json(
      { error: 'Please type "DELETE" to confirm resetting your collection.' },
      { status: 400 }
    );
  }

  const deletedItems = await db
    .delete(collectionItems)
    .where(eq(collectionItems.userId, user.id))
    .returning({ id: collectionItems.id });

  let deletedCustomCols = 0;
  if (parsed.data.includeCustomCollections) {
    const cols = await db
      .delete(customCollections)
      .where(eq(customCollections.userId, user.id))
      .returning({ id: customCollections.id });
    deletedCustomCols = cols.length;
  }

  let deletedWishlist = 0;
  if (parsed.data.includeWishlist) {
    const wish = await db
      .delete(wishlistItems)
      .where(eq(wishlistItems.userId, user.id))
      .returning({ id: wishlistItems.id });
    deletedWishlist = wish.length;
  }

  let deletedDecks = 0;
  if (parsed.data.includeDecks) {
    const d = await db
      .delete(decks)
      .where(eq(decks.userId, user.id))
      .returning({ id: decks.id });
    deletedDecks = d.length;
  }

  return NextResponse.json({
    ok: true,
    deleted: {
      collectionItems: deletedItems.length,
      customCollections: deletedCustomCols,
      wishlistItems: deletedWishlist,
      decks: deletedDecks,
    },
  });
}
