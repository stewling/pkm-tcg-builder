import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { collectionItems, customCollections } from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";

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

  const list = await db
    .select({
      id: customCollections.id,
      name: customCollections.name,
      description: customCollections.description,
      excludeFromDecks: customCollections.excludeFromDecks,
      createdAt: customCollections.createdAt,
      entryCount: sql<number>`count(${collectionItems.id})::int`,
      totalCards: sql<number>`coalesce(sum(${collectionItems.quantity}), 0)::int`,
    })
    .from(customCollections)
    .leftJoin(
      collectionItems,
      and(
        eq(collectionItems.customCollectionId, customCollections.id),
        eq(collectionItems.userId, user.id)
      )
    )
    .where(eq(customCollections.userId, user.id))
    .groupBy(customCollections.id)
    .orderBy(desc(customCollections.createdAt));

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
