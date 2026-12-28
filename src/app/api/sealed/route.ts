import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { cardSets, sealedItems } from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import { toSetAssetUrl } from "@/lib/media-cache";
import { round2 } from "@/lib/pricing";

export const dynamic = "force-dynamic";

const PRODUCT_TYPES = [
  "booster_box",
  "etb",
  "bundle",
  "tin",
  "collection_box",
  "blister",
  "pack",
  "other",
] as const;

const createSealedSchema = z.object({
  name: z.string().trim().min(2).max(120),
  productType: z.enum(PRODUCT_TYPES).default("etb"),
  setId: z.string().trim().max(80).nullable().optional(),
  quantity: z.number().int().min(1).max(999).default(1),
  paidUnitGbp: z.number().min(0).max(100000).nullable().optional(),
  estUnitGbp: z.number().min(0).max(100000).nullable().optional(),
  notes: z.string().trim().max(240).optional().default(""),
});

const patchSealedSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(2).max(120).optional(),
  productType: z.enum(PRODUCT_TYPES).optional(),
  setId: z.string().trim().max(80).nullable().optional(),
  quantity: z.number().int().min(0).max(999).optional(),
  paidUnitGbp: z.number().min(0).max(100000).nullable().optional(),
  estUnitGbp: z.number().min(0).max(100000).nullable().optional(),
  notes: z.string().trim().max(240).optional(),
});

export async function GET() {
  const { user, error } = await requireUser();
  if (error) return error;

  const rows = await db
    .select({
      id: sealedItems.id,
      name: sealedItems.name,
      productType: sealedItems.productType,
      setId: sealedItems.setId,
      setName: cardSets.name,
      localLogoPath: cardSets.localLogoPath,
      logoUrl: cardSets.logoUrl,
      quantity: sealedItems.quantity,
      paidPence: sealedItems.paidPence,
      estValuePence: sealedItems.estValuePence,
      notes: sealedItems.notes,
      updatedAt: sealedItems.updatedAt,
    })
    .from(sealedItems)
    .leftJoin(cardSets, eq(sealedItems.setId, cardSets.id))
    .where(eq(sealedItems.userId, user.id))
    .orderBy(desc(sealedItems.updatedAt));

  let totalQty = 0;
  let totalEstGbp = 0;
  let totalPaidGbp = 0;
  let trackedPaidEstGbp = 0;

  const items = rows.map((r) => {
    totalQty += r.quantity;
    const paidUnitGbp =
      r.paidPence !== null && r.paidPence !== undefined
        ? round2(r.paidPence / 100)
        : null;
    const estUnitGbp =
      r.estValuePence !== null && r.estValuePence !== undefined
        ? round2(r.estValuePence / 100)
        : paidUnitGbp;
    const paidTotalGbp =
      paidUnitGbp !== null ? round2(paidUnitGbp * r.quantity) : null;
    const estTotalGbp =
      estUnitGbp !== null ? round2(estUnitGbp * r.quantity) : null;

    if (estTotalGbp !== null) totalEstGbp += estTotalGbp;
    if (paidTotalGbp !== null) {
      totalPaidGbp += paidTotalGbp;
      if (estTotalGbp !== null) trackedPaidEstGbp += estTotalGbp;
    }

    const gainLossGbp =
      paidTotalGbp !== null && estTotalGbp !== null
        ? round2(estTotalGbp - paidTotalGbp)
        : null;

    return {
      id: r.id,
      name: r.name,
      productType: r.productType,
      setId: r.setId,
      setName: r.setName ?? null,
      setLogoUrl: r.setId
        ? toSetAssetUrl({
            setId: r.setId,
            kind: "logo",
            localPath: r.localLogoPath,
            remoteUrl: r.logoUrl,
          })
        : "",
      quantity: r.quantity,
      paidUnitGbp,
      estUnitGbp,
      paidTotalGbp,
      estTotalGbp,
      gainLossGbp,
      notes: r.notes ?? "",
      updatedAt: r.updatedAt,
    };
  });

  const gainLossGbp =
    totalPaidGbp > 0 ? round2(trackedPaidEstGbp - totalPaidGbp) : null;
  const gainLossPct =
    totalPaidGbp > 0 && gainLossGbp !== null
      ? round2((gainLossGbp / totalPaidGbp) * 100)
      : null;

  return NextResponse.json({
    items,
    summary: {
      totalItems: items.length,
      totalQty,
      totalEstGbp: round2(totalEstGbp),
      totalPaidGbp: round2(totalPaidGbp),
      gainLossGbp,
      gainLossPct,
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
  const parsed = createSealedSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid sealed item input" },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const paidPence =
    d.paidUnitGbp !== undefined && d.paidUnitGbp !== null
      ? Math.round(d.paidUnitGbp * 100)
      : null;
  const estValuePence =
    d.estUnitGbp !== undefined && d.estUnitGbp !== null
      ? Math.round(d.estUnitGbp * 100)
      : paidPence;

  const [created] = await db
    .insert(sealedItems)
    .values({
      userId: user.id,
      name: d.name,
      productType: d.productType,
      setId: d.setId || null,
      quantity: d.quantity,
      paidPence,
      estValuePence,
      notes: d.notes,
      updatedAt: new Date(),
    })
    .returning();

  return NextResponse.json({ item: created }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = patchSealedSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid update" },
      { status: 400 }
    );
  }

  const d = parsed.data;
  if (d.quantity === 0) {
    await db
      .delete(sealedItems)
      .where(and(eq(sealedItems.id, d.id), eq(sealedItems.userId, user.id)));
    return NextResponse.json({ deleted: true });
  }

  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (d.name !== undefined) updates.name = d.name;
  if (d.productType !== undefined) updates.productType = d.productType;
  if (d.setId !== undefined) updates.setId = d.setId || null;
  if (d.quantity !== undefined) updates.quantity = d.quantity;
  if (d.paidUnitGbp !== undefined) {
    updates.paidPence =
      d.paidUnitGbp === null ? null : Math.round(d.paidUnitGbp * 100);
  }
  if (d.estUnitGbp !== undefined) {
    updates.estValuePence =
      d.estUnitGbp === null ? null : Math.round(d.estUnitGbp * 100);
  }
  if (d.notes !== undefined) updates.notes = d.notes;

  const [updated] = await db
    .update(sealedItems)
    .set(updates)
    .where(and(eq(sealedItems.id, d.id), eq(sealedItems.userId, user.id)))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Sealed item not found" }, { status: 404 });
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
    return NextResponse.json({ error: "Invalid sealed item ID" }, { status: 400 });
  }

  await db
    .delete(sealedItems)
    .where(and(eq(sealedItems.id, id), eq(sealedItems.userId, user.id)));

  return NextResponse.json({ deleted: true });
}
