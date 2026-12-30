import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  cards,
  cardSets,
  collectionItems,
  soldLedgerItems,
} from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import {
  CARD_LANGUAGE_CODES,
  summarizeSoldLedger,
} from "@/lib/collector-utils";
import { toCardThumbUrl } from "@/lib/media-cache";
import { round2 } from "@/lib/pricing";

export const dynamic = "force-dynamic";

const createLedgerSchema = z.object({
  collectionItemId: z.string().uuid().optional(),
  cardId: z.string().min(1).max(120).optional(),
  cardName: z.string().trim().min(1).max(140).optional(),
  setName: z.string().trim().max(140).optional(),
  localId: z.string().trim().max(40).optional(),
  thumbUrl: z.string().trim().max(400).optional(),
  variant: z.string().trim().max(40).default("normal"),
  condition: z.string().trim().max(20).default("NM"),
  language: z.enum(CARD_LANGUAGE_CODES).default("EN"),
  isGraded: z.boolean().default(false),
  gradingCompany: z.string().trim().max(30).nullable().optional(),
  gradeValue: z.string().trim().max(20).nullable().optional(),
  disposition: z.enum(["sold", "traded"]).default("sold"),
  quantity: z.number().int().min(1).max(999).default(1),
  paidGbp: z.number().min(0).max(500_000).nullable().optional(),
  proceedsGbp: z.number().min(0).max(500_000).default(0),
  feesGbp: z.number().min(0).max(100_000).default(0),
  notes: z.string().trim().max(300).default(""),
});

export async function GET() {
  const { user, error } = await requireUser();
  if (error) return error;

  const rows = await db
    .select()
    .from(soldLedgerItems)
    .where(eq(soldLedgerItems.userId, user.id))
    .orderBy(desc(soldLedgerItems.disposedAt))
    .limit(500);

  const summary = summarizeSoldLedger(
    rows.map((r) => ({
      disposition: r.disposition,
      quantity: r.quantity,
      paidPence: r.paidPence,
      proceedsPence: r.proceedsPence,
      feesPence: r.feesPence,
    }))
  );

  return NextResponse.json({
    items: rows.map((r) => {
      const proceedsGbp = round2(r.proceedsPence / 100);
      const feesGbp = round2(r.feesPence / 100);
      const netProceedsGbp = round2((r.proceedsPence - r.feesPence) / 100);
      const paidGbp =
        r.paidPence !== null && r.paidPence !== undefined
          ? round2(r.paidPence / 100)
          : null;
      const profitGbp =
        paidGbp !== null ? round2(netProceedsGbp - paidGbp) : null;

      return {
        ...r,
        proceedsGbp,
        feesGbp,
        netProceedsGbp,
        paidGbp,
        profitGbp,
      };
    }),
    summary,
  });
}

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const parsed = createLedgerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid ledger entry" },
      { status: 400 }
    );
  }
  const data = parsed.data;

  let cardId = data.cardId ?? null;
  let cardName = data.cardName ?? "";
  let setName = data.setName ?? "";
  let localId = data.localId ?? "";
  let thumbUrl = data.thumbUrl ?? "";
  let variant = data.variant;
  let condition = data.condition;
  let language: string = data.language;
  let isGraded = data.isGraded;
  let gradingCompany = data.gradingCompany ?? null;
  let gradeValue = data.gradeValue ?? null;
  let qtyToDispose = data.quantity;
  let paidPenceTotal: number | null =
    data.paidGbp !== undefined && data.paidGbp !== null
      ? Math.round(data.paidGbp * 100)
      : null;

  let removedFromCollection = false;
  let remainingCollectionQty = 0;

  if (data.collectionItemId) {
    const [row] = await db
      .select({
        item: collectionItems,
        cardName: cards.name,
        localId: cards.localId,
        setId: cards.setId,
        setName: cardSets.name,
        imageSmall: cards.imageSmall,
        localThumbPath: cards.localThumbPath,
      })
      .from(collectionItems)
      .innerJoin(cards, eq(collectionItems.cardId, cards.id))
      .innerJoin(cardSets, eq(cards.setId, cardSets.id))
      .where(
        and(
          eq(collectionItems.id, data.collectionItemId),
          eq(collectionItems.userId, user.id)
        )
      )
      .limit(1);

    if (!row) {
      return NextResponse.json(
        { error: "Collection entry not found" },
        { status: 404 }
      );
    }

    qtyToDispose = Math.min(row.item.quantity, Math.max(1, data.quantity));
    cardId = row.item.cardId;
    cardName = row.cardName;
    setName = row.setName;
    localId = row.localId;
    thumbUrl = toCardThumbUrl({
      setId: row.setId,
      cardId: row.item.cardId,
      localThumbPath: row.localThumbPath,
      imageSmall: row.imageSmall,
    });
    variant = row.item.variant;
    condition = row.item.condition;
    language = row.item.language || "EN";
    isGraded = row.item.isGraded;
    gradingCompany = row.item.gradingCompany;
    gradeValue = row.item.gradeValue;

    if (
      paidPenceTotal === null &&
      !row.item.isPackPull &&
      row.item.paidPence !== null &&
      row.item.paidPence !== undefined
    ) {
      paidPenceTotal = row.item.paidPence * qtyToDispose;
    }

    const nextQty = row.item.quantity - qtyToDispose;
    remainingCollectionQty = Math.max(0, nextQty);
    if (nextQty <= 0) {
      await db
        .delete(collectionItems)
        .where(
          and(
            eq(collectionItems.id, row.item.id),
            eq(collectionItems.userId, user.id)
          )
        );
      removedFromCollection = true;
    } else {
      await db
        .update(collectionItems)
        .set({
          quantity: nextQty,
          forTradeQty: Math.min(row.item.forTradeQty, nextQty),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(collectionItems.id, row.item.id),
            eq(collectionItems.userId, user.id)
          )
        );
    }
  }

  if (!cardName) {
    return NextResponse.json({ error: "Missing card name" }, { status: 400 });
  }

  const [inserted] = await db
    .insert(soldLedgerItems)
    .values({
      userId: user.id,
      cardId,
      cardName,
      setName: setName || "Unknown Set",
      localId: localId || "?",
      thumbUrl,
      variant,
      condition,
      language,
      isGraded,
      gradingCompany,
      gradeValue,
      disposition: data.disposition,
      quantity: qtyToDispose,
      paidPence: paidPenceTotal,
      proceedsPence: Math.round(data.proceedsGbp * 100),
      feesPence: Math.round(data.feesGbp * 100),
      notes: data.notes,
      disposedAt: new Date(),
    })
    .returning();

  return NextResponse.json(
    {
      entry: inserted,
      removedFromCollection,
      remainingCollectionQty,
    },
    { status: 201 }
  );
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
    .delete(soldLedgerItems)
    .where(
      and(eq(soldLedgerItems.id, id), eq(soldLedgerItems.userId, user.id))
    );

  return NextResponse.json({ ok: true });
}
