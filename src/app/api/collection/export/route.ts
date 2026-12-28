import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { cards, cardSets, collectionItems } from "@/db/schema";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

function escapeCsv(val: unknown): string {
  const str = String(val ?? "");
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(req: NextRequest) {
  const { user, error } = await requireUser();
  if (error) return error;

  const format = req.nextUrl.searchParams.get("format") === "json" ? "json" : "csv";

  const rows = await db
    .select({
      cardId: collectionItems.cardId,
      cardName: cards.name,
      setId: cards.setId,
      setName: cardSets.name,
      localId: cards.localId,
      variant: collectionItems.variant,
      condition: collectionItems.condition,
      isGraded: collectionItems.isGraded,
      gradingCompany: collectionItems.gradingCompany,
      gradeValue: collectionItems.gradeValue,
      quantity: collectionItems.quantity,
      forTradeQty: collectionItems.forTradeQty,
      binderTag: collectionItems.binderTag,
    })
    .from(collectionItems)
    .innerJoin(cards, eq(collectionItems.cardId, cards.id))
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(eq(collectionItems.userId, user.id));

  if (format === "json") {
    return new NextResponse(JSON.stringify({ exportedAt: new Date().toISOString(), items: rows }, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": 'attachment; filename="pkm-tcg-collection.json"',
      },
    });
  }

  const header = [
    "cardId",
    "cardName",
    "setId",
    "setName",
    "number",
    "variant",
    "condition",
    "isGraded",
    "gradingCompany",
    "gradeValue",
    "quantity",
    "forTradeQty",
    "binderTag",
  ];
  const lines = [
    header.join(","),
    ...rows.map((r) =>
      [
        r.cardId,
        r.cardName,
        r.setId,
        r.setName,
        r.localId,
        r.variant,
        r.condition,
        r.isGraded,
        r.gradingCompany ?? "",
        r.gradeValue ?? "",
        r.quantity,
        r.forTradeQty,
        r.binderTag ?? "",
      ]
        .map(escapeCsv)
        .join(",")
    ),
  ];

  return new NextResponse(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="pkm-tcg-collection.csv"',
    },
  });
}
