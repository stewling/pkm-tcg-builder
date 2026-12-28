import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { cards, collectionItems, customCollections } from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import { aggregateValuation } from "@/lib/pricing";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  name: z.string().trim().min(1, "Collection name is required").max(60),
  description: z.string().trim().max(240).optional().default(""),
  excludeFromDecks: z.boolean().optional().default(false),
});

const patchSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(60).optional(),
  description: z.string().trim().max(240).optional(),
  excludeFromDecks: z.boolean().optional(),
});

export async function GET() {
  const { user, error } = await requireUser();
  if (error) return error;

  const cols = await db
    .select()
    .from(customCollections)
    .where(eq(customCollections.userId, user.id))
    .orderBy(desc(customCollections.createdAt));

  const assignedItems = await db
    .select({
      customCollectionId: collectionItems.customCollectionId,
      quantity: collectionItems.quantity,
      variant: collectionItems.variant,
      pricing: cards.pricing,
    })
    .from(collectionItems)
    .innerJoin(cards, eq(collectionItems.cardId, cards.id))
    .where(
      and(
        eq(collectionItems.userId, user.id),
        isNotNull(collectionItems.customCollectionId)
      )
    );

  const byCol = new Map<string, typeof assignedItems>();
  for (const row of assignedItems) {
    if (!row.customCollectionId) continue;
    const arr = byCol.get(row.customCollectionId) ?? [];
    arr.push(row);
    byCol.set(row.customCollectionId, arr);
  }

  const list = cols.map((c) => {
    const items = byCol.get(c.id) ?? [];
    const valuation = aggregateValuation(items);
    return {
      ...c,
      entryCount: items.length,
      totalCards: items.reduce((s, i) => s + i.quantity, 0),
      valuation,
    };
  });

  return NextResponse.json({ collections: list });
}

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid collection details" },
      { status: 400 }
    );
  }

  const [created] = await db
    .insert(customCollections)
    .values({
      userId: user.id,
      name: parsed.data.name,
      description: parsed.data.description,
      excludeFromDecks: parsed.data.excludeFromDecks,
    })
    .returning();

  return NextResponse.json({ collection: created }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid update" },
      { status: 400 }
    );
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.description !== undefined) {
    updates.description = parsed.data.description;
  }
  if (parsed.data.excludeFromDecks !== undefined) {
    updates.excludeFromDecks = parsed.data.excludeFromDecks;
  }

  const [updated] = await db
    .update(customCollections)
    .set(updates)
    .where(
      and(
        eq(customCollections.id, parsed.data.id),
        eq(customCollections.userId, user.id)
      )
    )
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Collection not found" }, { status: 404 });
  }
  return NextResponse.json({ collection: updated });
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

  // ON DELETE SET NULL keeps all cards safely inside the user's main collection!
  await db
    .delete(customCollections)
    .where(
      and(eq(customCollections.id, id), eq(customCollections.userId, user.id))
    );

  return NextResponse.json({ ok: true });
}
