import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  cards,
  cardSets,
  collectionItems,
  customCollections,
} from "@/db/schema";
import { requireUser } from "@/lib/auth";
import {
  aggregateValuation,
  resolveCardPriceRange,
  round2,
} from "@/lib/pricing";
import { buildXlsxWorkbook } from "@/lib/xlsx-export";

export const dynamic = "force-dynamic";

function escapeCsv(val: unknown): string {
  let str = String(val ?? "");
  // Prevent CSV formula injection when opened in Excel / Google Sheets
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(req: NextRequest) {
  const { user, error } = await requireUser();
  if (error) return error;

  const rawFormat = (req.nextUrl.searchParams.get("format") ?? "csv").toLowerCase();
  const format =
    rawFormat === "json" ? "json" : rawFormat === "xlsx" ? "xlsx" : "csv";

  const rows = await db
    .select({
      cardId: collectionItems.cardId,
      cardName: cards.name,
      setId: cards.setId,
      setName: cardSets.name,
      setSeries: cardSets.series,
      localId: cards.localId,
      rarity: cards.rarity,
      variant: collectionItems.variant,
      condition: collectionItems.condition,
      isGraded: collectionItems.isGraded,
      isFavorite: collectionItems.isFavorite,
      excludeFromDecks: collectionItems.excludeFromDecks,
      customCollectionName: customCollections.name,
      customCollectionExcludesDecks: customCollections.excludeFromDecks,
      gradingCompany: collectionItems.gradingCompany,
      gradeValue: collectionItems.gradeValue,
      quantity: collectionItems.quantity,
      forTradeQty: collectionItems.forTradeQty,
      binderTag: collectionItems.binderTag,
      notes: collectionItems.notes,
      pricing: cards.pricing,
    })
    .from(collectionItems)
    .innerJoin(cards, eq(collectionItems.cardId, cards.id))
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .leftJoin(
      customCollections,
      eq(collectionItems.customCollectionId, customCollections.id)
    )
    .where(eq(collectionItems.userId, user.id))
    .orderBy(desc(cardSets.releaseDate), cards.localId);

  const enriched = rows.map((r) => {
    const range = resolveCardPriceRange(r.pricing, r.variant);
    const unitLowGbp = range?.lowGbp ?? null;
    const unitAvgGbp = range?.avgGbp ?? null;
    const unitHighGbp = range?.highGbp ?? null;
    const totalAvgGbp =
      unitAvgGbp !== null ? round2(unitAvgGbp * r.quantity) : null;
    const collectorOnly =
      r.isGraded || r.excludeFromDecks || Boolean(r.customCollectionExcludesDecks);

    return {
      ...r,
      collectorOnly,
      unitLowGbp,
      unitAvgGbp,
      unitHighGbp,
      totalAvgGbp,
    };
  });

  const valuation = aggregateValuation(
    rows.map((r) => ({
      pricing: r.pricing,
      quantity: r.quantity,
      variant: r.variant,
    }))
  );

  if (format === "json") {
    const payload = {
      exportedAt: new Date().toISOString(),
      currency: "GBP",
      valuation,
      items: enriched.map(({ pricing: _pricing, ...rest }) => rest),
    };
    return new NextResponse(JSON.stringify(payload, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="pkm-tcg-collection.json"',
      },
    });
  }

  if (format === "xlsx") {
    const totalCopies = enriched.reduce((s, r) => s + r.quantity, 0);
    const uniqueCards = new Set(enriched.map((r) => r.cardId)).size;
    const gradedCopies = enriched
      .filter((r) => r.isGraded)
      .reduce((s, r) => s + r.quantity, 0);

    const xlsxBuffer = buildXlsxWorkbook([
      {
        name: "My Collection",
        headers: [
          "Card Name",
          "Set Name",
          "Series",
          "Card #",
          "Rarity",
          "Variant",
          "Condition",
          "Quantity",
          "Est. Min (GBP)",
          "Est. Avg (GBP)",
          "Est. Max (GBP)",
          "Total Est. Value (GBP)",
          "Favourite",
          "Custom Collection",
          "Collector Only",
          "Graded",
          "Grading Company",
          "Grade",
          "For Trade Qty",
          "Binder Tag",
          "Card ID",
        ],
        currencyCols: [8, 9, 10, 11],
        rows: enriched.map((r) => [
          r.cardName,
          r.setName,
          r.setSeries,
          r.localId,
          r.rarity ?? "",
          r.variant,
          r.condition,
          r.quantity,
          r.unitLowGbp,
          r.unitAvgGbp,
          r.unitHighGbp,
          r.totalAvgGbp,
          r.isFavorite,
          r.customCollectionName ?? "",
          r.collectorOnly,
          r.isGraded,
          r.gradingCompany ?? "",
          r.gradeValue ?? "",
          r.forTradeQty,
          r.binderTag ?? "",
          r.cardId,
        ]),
      },
      {
        name: "Summary",
        headers: ["Metric", "Value"],
        rows: [
          ["Account", user.username],
          ["Exported At", new Date().toLocaleString("en-GB")],
          ["Total Cards Owned", totalCopies],
          ["Unique Cards", uniqueCards],
          ["Graded Slabs", gradedCopies],
          ["Cards With GBP Prices", valuation.pricedCopies],
          ["Est. Collection Value - Min (GBP)", valuation.lowGbp],
          ["Est. Collection Value - Avg (GBP)", valuation.avgGbp],
          ["Est. Collection Value - Max (GBP)", valuation.highGbp],
        ],
        colWidths: [34, 24],
      },
    ]);

    return new NextResponse(new Uint8Array(xlsxBuffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="pkm-tcg-collection.xlsx"',
      },
    });
  }

  // CSV (UTF-8 BOM so £ and Pokémon display cleanly in both Excel and Google Sheets)
  const header = [
    "cardId",
    "cardName",
    "setId",
    "setName",
    "series",
    "number",
    "rarity",
    "variant",
    "condition",
    "quantity",
    "estMinGbp",
    "estAvgGbp",
    "estMaxGbp",
    "estTotalGbp",
    "isFavorite",
    "customCollection",
    "collectorOnly",
    "isGraded",
    "gradingCompany",
    "gradeValue",
    "forTradeQty",
    "binderTag",
  ];
  const lines = [
    header.join(","),
    ...enriched.map((r) =>
      [
        r.cardId,
        r.cardName,
        r.setId,
        r.setName,
        r.setSeries,
        r.localId,
        r.rarity ?? "",
        r.variant,
        r.condition,
        r.quantity,
        r.unitLowGbp ?? "",
        r.unitAvgGbp ?? "",
        r.unitHighGbp ?? "",
        r.totalAvgGbp ?? "",
        r.isFavorite,
        r.customCollectionName ?? "",
        r.collectorOnly,
        r.isGraded,
        r.gradingCompany ?? "",
        r.gradeValue ?? "",
        r.forTradeQty,
        r.binderTag ?? "",
      ]
        .map(escapeCsv)
        .join(",")
    ),
  ];

  return new NextResponse("\uFEFF" + lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="pkm-tcg-collection.csv"',
    },
  });
}
