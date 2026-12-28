import { NextRequest, NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { cardPriceHistory, cards } from "@/db/schema";
import { resolveCardPriceRange, round2 } from "@/lib/pricing";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const cardId = (id ?? "").trim();
  if (!cardId || cardId.length > 120) {
    return NextResponse.json({ error: "Invalid card ID" }, { status: 400 });
  }

  const rows = await db
    .select({
      date: cardPriceHistory.snapshotDate,
      avgPence: cardPriceHistory.avgPence,
      lowPence: cardPriceHistory.lowPence,
      highPence: cardPriceHistory.highPence,
    })
    .from(cardPriceHistory)
    .where(eq(cardPriceHistory.cardId, cardId))
    .orderBy(asc(cardPriceHistory.snapshotDate))
    .limit(52);

  if (rows.length > 0) {
    return NextResponse.json({
      points: rows.map((r) => ({
        date: r.date,
        avgGbp: round2(r.avgPence / 100),
        lowGbp: r.lowPence !== null ? round2(r.lowPence / 100) : null,
        highGbp: r.highPence !== null ? round2(r.highPence / 100) : null,
      })),
    });
  }

  // Seed today's baseline point from live card pricing if available
  const [card] = await db
    .select({ pricing: cards.pricing })
    .from(cards)
    .where(eq(cards.id, cardId))
    .limit(1);

  const range = resolveCardPriceRange(card?.pricing, "normal");
  if (range?.avgGbp !== null && range?.avgGbp !== undefined) {
    const today = new Date().toISOString().slice(0, 10);
    await db
      .insert(cardPriceHistory)
      .values({
        cardId,
        snapshotDate: today,
        avgPence: Math.round(range.avgGbp * 100),
        lowPence: range.lowGbp !== null ? Math.round(range.lowGbp * 100) : null,
        highPence:
          range.highGbp !== null ? Math.round(range.highGbp * 100) : null,
      })
      .onConflictDoNothing()
      .catch(() => {});

    return NextResponse.json({
      points: [
        {
          date: today,
          avgGbp: range.avgGbp,
          lowGbp: range.lowGbp,
          highGbp: range.highGbp,
        },
      ],
    });
  }

  return NextResponse.json({ points: [] });
}
