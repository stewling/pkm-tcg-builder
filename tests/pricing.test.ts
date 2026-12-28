import { describe, expect, it } from "vitest";
import {
  aggregateValuation,
  formatGbp,
  parsePtcgApiPricing,
  parseTcgdexPricing,
  resolveCardPriceRange,
  toPriceAvgPence,
} from "@/lib/pricing";

const FX = { eurToGbp: 0.85, usdToGbp: 0.8 };

describe("UK GBP Card Pricing & Valuation Engine", () => {
  it("parses TCGdex Cardmarket EUR + TCGplayer USD into clean GBP Min/Avg/Max", () => {
    const parsed = parseTcgdexPricing(
      {
        cardmarket: {
          unit: "EUR",
          low: 2.0,
          avg: 4.5,
          trend: 5.0,
          "low-holo": 6.0,
          "trend-holo": 10.0,
        },
        tcgplayer: {
          unit: "USD",
          normal: {
            lowPrice: 2.5,
            midPrice: 5.0,
            highPrice: 8.0,
            marketPrice: 4.8,
          },
          holofoil: {
            lowPrice: 7.5,
            midPrice: 12.0,
            highPrice: 16.0,
            marketPrice: 11.5,
          },
        },
      },
      FX
    );

    expect(parsed).not.toBeNull();
    expect(parsed!.currency).toBe("GBP");
    expect(parsed!.source).toBe("mixed");
    // Cardmarket normal trend 5.0 EUR * 0.85 = £4.25
    expect(parsed!.avgGbp).toBe(4.25);
    // Low across variants: 2.0 EUR * 0.85 = £1.70
    expect(parsed!.lowGbp).toBe(1.7);
    // Holo variant: 10.0 EUR * 0.85 = £8.50 avg, high 16.0 USD * 0.8 = £12.80
    const holoRange = resolveCardPriceRange(parsed, "holo");
    expect(holoRange?.avgGbp).toBe(8.5);
    expect(holoRange?.highGbp).toBe(12.8);
    expect(toPriceAvgPence(parsed)).toBe(425);
  });

  it("clamps absurd marketplace troll high listings so Min/Avg/Max stays realistic", () => {
    const parsed = parsePtcgApiPricing(
      {
        tcgplayer: {
          prices: {
            normal: {
              low: 0.1,
              mid: 0.35,
              high: 999.99, // Troll listing
              market: 0.25,
            },
          },
        },
      },
      FX
    );

    expect(parsed).not.toBeNull();
    expect(parsed!.avgGbp).toBe(0.2);
    expect(parsed!.lowGbp).toBe(0.08);
    // Should be clamped well below £999.99 (around £0.29)
    expect(parsed!.highGbp!).toBeLessThan(2);
    expect(parsed!.highGbp!).toBeGreaterThanOrEqual(parsed!.avgGbp!);
  });

  it("aggregates collection and deck valuations accurately across variants and quantities", () => {
    const cardA = parsePtcgApiPricing(
      {
        cardmarket: {
          prices: { lowPrice: 1.0, trendPrice: 2.0, reverseHoloLow: 2.0, reverseHoloTrend: 4.0 },
        },
      },
      FX
    );
    const cardB = parsePtcgApiPricing(
      {
        tcgplayer: {
          prices: { holofoil: { low: 10.0, market: 15.0, high: 20.0 } },
        },
      },
      FX
    );

    const summary = aggregateValuation([
      { pricing: cardA, quantity: 3, variant: "reverse" }, // 3 * (4.0 * 0.85 = 3.40) = 10.20
      { pricing: cardB, quantity: 2, variant: "holo" }, // 2 * (15.0 * 0.8 = 12.00) = 24.00
      { pricing: null, quantity: 4, variant: "normal" }, // unpriced
    ]);

    expect(summary.totalCopies).toBe(9);
    expect(summary.pricedCopies).toBe(5);
    expect(summary.avgGbp).toBe(34.2);
    expect(summary.lowGbp).toBeLessThanOrEqual(summary.avgGbp);
    expect(summary.highGbp).toBeGreaterThanOrEqual(summary.avgGbp);
    expect(formatGbp(summary.avgGbp)).toBe("£34.20");
    expect(formatGbp(null)).toBe("—");
  });
});
