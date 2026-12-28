import type { CardPriceRange, CardPricing } from "@/db/schema";

export interface FxRatesToGbp {
  eurToGbp: number;
  usdToGbp: number;
}

export const DEFAULT_FX_RATES: FxRatesToGbp = {
  eurToGbp: 0.85,
  usdToGbp: 0.78,
};

/**
 * Fetches latest EUR -> GBP and USD -> GBP conversion rates once per sync run.
 * Falls back gracefully to sensible static GBP rates when offline or unreachable.
 */
export async function fetchGbpFxRates(): Promise<FxRatesToGbp> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    const res = await fetch(
      "https://api.frankfurter.app/latest?from=GBP&to=EUR,USD",
      {
        signal: controller.signal,
        headers: { "User-Agent": "PKM-TCG-Builder/1.0" },
      }
    );
    clearTimeout(timer);
    if (!res.ok) return DEFAULT_FX_RATES;
    const data = (await res.json()) as {
      rates?: { EUR?: number; USD?: number };
    };
    const gbpPerEur =
      data.rates?.EUR && data.rates.EUR > 0.2 ? 1 / data.rates.EUR : DEFAULT_FX_RATES.eurToGbp;
    const gbpPerUsd =
      data.rates?.USD && data.rates.USD > 0.2 ? 1 / data.rates.USD : DEFAULT_FX_RATES.usdToGbp;
    return {
      eurToGbp: round2(gbpPerEur),
      usdToGbp: round2(gbpPerUsd),
    };
  } catch {
    return DEFAULT_FX_RATES;
  }
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function posNum(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return null;
  return v;
}

function clampRealisticHigh(
  rawHigh: number | null,
  avg: number | null,
  low: number | null,
  secondaryCandidates: Array<number | null>
): number | null {
  const validSecondary = secondaryCandidates.filter(
    (x): x is number => x !== null && x > 0
  );
  const baseAnchor = avg ?? (validSecondary.length > 0 ? Math.max(...validSecondary) : low);

  if (rawHigh !== null && rawHigh > 0) {
    // Guard against absurd meme/troll listings on marketplaces (e.g. £999.99 on a £0.40 card)
    if (baseAnchor !== null && rawHigh > Math.max(baseAnchor * 5, baseAnchor + 25)) {
      const realistic = Math.max(
        baseAnchor * 1.45,
        ...(validSecondary.filter((x) => x <= baseAnchor * 4))
      );
      return round2(Math.max(realistic, baseAnchor));
    }
    if (baseAnchor !== null && rawHigh < baseAnchor) {
      return round2(baseAnchor);
    }
    return round2(rawHigh);
  }

  if (validSecondary.length > 0) {
    const maxSec = Math.max(...validSecondary, baseAnchor ?? 0);
    return round2(maxSec > 0 ? maxSec : (baseAnchor ?? 0));
  }

  return baseAnchor !== null ? round2(baseAnchor) : null;
}

function buildCleanRange(params: {
  low: number | null;
  avg: number | null;
  high: number | null;
  secondary?: Array<number | null>;
}): CardPriceRange | null {
  const candidates = [
    params.low,
    params.avg,
    params.high,
    ...(params.secondary ?? []),
  ].filter((x): x is number => x !== null && x > 0);

  if (candidates.length === 0) return null;

  const avg =
    params.avg !== null && params.avg > 0
      ? round2(params.avg)
      : round2(candidates.reduce((s, n) => s + n, 0) / candidates.length);

  let low =
    params.low !== null && params.low > 0
      ? round2(params.low)
      : round2(Math.min(...candidates));
  if (low > avg) low = avg;

  const high = clampRealisticHigh(
    params.high,
    avg,
    low,
    params.secondary ?? []
  );

  return {
    lowGbp: low,
    avgGbp: avg,
    highGbp: high !== null && high >= avg ? high : avg,
  };
}

function mapVariantKey(rawKey: string): string {
  const k = rawKey.toLowerCase();
  if (k.includes("reverse")) return "reverse";
  if (k.includes("firstedition") || k.includes("1stedition")) return "firstEdition";
  if (k.includes("holo")) return "holo";
  if (k.includes("promo")) return "promo";
  return "normal";
}

export interface RawTcgdexPricing {
  cardmarket?: {
    updated?: string;
    unit?: string;
    avg?: number | null;
    low?: number | null;
    trend?: number | null;
    avg1?: number | null;
    avg7?: number | null;
    avg30?: number | null;
    "avg-holo"?: number | null;
    "low-holo"?: number | null;
    "trend-holo"?: number | null;
    "avg1-holo"?: number | null;
    "avg7-holo"?: number | null;
    "avg30-holo"?: number | null;
  } | null;
  tcgplayer?: Record<string, unknown> | null;
}

/**
 * Parses TCGdex v2 `card.pricing` (Cardmarket EUR + TCGplayer USD) into unified UK GBP min/avg/max.
 */
export function parseTcgdexPricing(
  raw: RawTcgdexPricing | null | undefined,
  fx: FxRatesToGbp = DEFAULT_FX_RATES
): CardPricing | null {
  if (!raw) return null;

  const variants: Record<string, CardPriceRange> = {};
  let hasCm = false;
  let hasTcg = false;

  // 1) Parse TCGplayer variants first (provides lowPrice, midPrice, highPrice, marketPrice)
  const tcg = raw.tcgplayer;
  if (tcg && typeof tcg === "object") {
    const unit = typeof tcg.unit === "string" ? tcg.unit.toUpperCase() : "USD";
    const mult = unit === "EUR" ? fx.eurToGbp : unit === "GBP" ? 1 : fx.usdToGbp;

    for (const [key, val] of Object.entries(tcg)) {
      if (key === "updated" || key === "unit" || !val || typeof val !== "object") {
        continue;
      }
      const v = val as Record<string, unknown>;
      const low = posNum(v.lowPrice) ?? posNum(v.directLowPrice);
      const market = posNum(v.marketPrice) ?? posNum(v.midPrice);
      const mid = posNum(v.midPrice);
      const high = posNum(v.highPrice);

      const range = buildCleanRange({
        low: low !== null ? low * mult : null,
        avg: market !== null ? market * mult : null,
        high: high !== null ? high * mult : null,
        secondary: [mid !== null ? mid * mult : null],
      });

      if (range) {
        hasTcg = true;
        const mappedKey = mapVariantKey(key);
        if (!variants[mappedKey]) {
          variants[mappedKey] = range;
        }
      }
    }
  }

  // 2) Parse Cardmarket EUR (preferred for UK/EU accuracy when available!)
  const cm = raw.cardmarket;
  if (cm && typeof cm === "object") {
    const unit = (cm.unit ?? "EUR").toUpperCase();
    const mult = unit === "GBP" ? 1 : unit === "USD" ? fx.usdToGbp : fx.eurToGbp;

    const cmAvg = posNum(cm.trend) ?? posNum(cm.avg) ?? posNum(cm.avg7) ?? posNum(cm.avg30) ?? posNum(cm.avg1);
    const cmLow = posNum(cm.low);
    const cmSecondary = [
      posNum(cm.avg),
      posNum(cm.avg1),
      posNum(cm.avg7),
      posNum(cm.avg30),
      posNum(cm.trend),
    ].map((n) => (n !== null ? n * mult : null));

    const tcgNormalHigh = variants.normal?.highGbp ?? null;
    const cmNormal = buildCleanRange({
      low: cmLow !== null ? cmLow * mult : null,
      avg: cmAvg !== null ? cmAvg * mult : null,
      high: tcgNormalHigh,
      secondary: cmSecondary,
    });
    if (cmNormal) {
      hasCm = true;
      variants.normal = cmNormal;
    }

    const cmHoloAvg =
      posNum(cm["trend-holo"]) ??
      posNum(cm["avg-holo"]) ??
      posNum(cm["avg7-holo"]) ??
      posNum(cm["avg30-holo"]) ??
      posNum(cm["avg1-holo"]);
    const cmHoloLow = posNum(cm["low-holo"]);
    const cmHoloSec = [
      posNum(cm["avg-holo"]),
      posNum(cm["avg1-holo"]),
      posNum(cm["avg7-holo"]),
      posNum(cm["avg30-holo"]),
      posNum(cm["trend-holo"]),
    ].map((n) => (n !== null ? n * mult : null));

    const tcgHoloHigh = variants.holo?.highGbp ?? variants.reverse?.highGbp ?? null;
    const cmHolo = buildCleanRange({
      low: cmHoloLow !== null ? cmHoloLow * mult : null,
      avg: cmHoloAvg !== null ? cmHoloAvg * mult : null,
      high: tcgHoloHigh,
      secondary: cmHoloSec,
    });
    if (cmHolo) {
      hasCm = true;
      variants.holo = cmHolo;
      if (!variants.reverse) {
        variants.reverse = cmHolo;
      }
    }
  }

  const allRanges = Object.values(variants);
  if (allRanges.length === 0) return null;

  // Primary overall summary prefers normal -> holo -> reverse -> first available
  const primary =
    variants.normal ?? variants.holo ?? variants.reverse ?? allRanges[0];

  const overallLow = Math.min(
    ...allRanges
      .map((r) => r.lowGbp)
      .filter((n): n is number => n !== null && n > 0)
  );
  const overallHigh = Math.max(
    ...allRanges
      .map((r) => r.highGbp)
      .filter((n): n is number => n !== null && n > 0)
  );

  return {
    currency: "GBP",
    source: hasCm && hasTcg ? "mixed" : hasCm ? "cardmarket" : "tcgplayer",
    updatedAt: new Date().toISOString(),
    lowGbp: Number.isFinite(overallLow) ? round2(overallLow) : primary.lowGbp,
    avgGbp: primary.avgGbp,
    highGbp: Number.isFinite(overallHigh) ? round2(overallHigh) : primary.highGbp,
    variants,
  };
}

export interface RawPtcgApiPricing {
  cardmarket?: {
    updatedAt?: string;
    prices?: {
      averageSellPrice?: number | null;
      lowPrice?: number | null;
      trendPrice?: number | null;
      reverseHoloSell?: number | null;
      reverseHoloLow?: number | null;
      reverseHoloTrend?: number | null;
      lowPriceExPlus?: number | null;
      avg1?: number | null;
      avg7?: number | null;
      avg30?: number | null;
    };
  };
  tcgplayer?: {
    updatedAt?: string;
    prices?: Record<
      string,
      {
        low?: number | null;
        mid?: number | null;
        high?: number | null;
        market?: number | null;
        directLow?: number | null;
      }
    >;
  };
}

/**
 * Parses pokemontcg.io v2 card pricing (`cardmarket` + `tcgplayer`) into unified UK GBP min/avg/max.
 */
export function parsePtcgApiPricing(
  raw: RawPtcgApiPricing | null | undefined,
  fx: FxRatesToGbp = DEFAULT_FX_RATES
): CardPricing | null {
  if (!raw) return null;

  const variants: Record<string, CardPriceRange> = {};
  let hasCm = false;
  let hasTcg = false;

  const tcgPrices = raw.tcgplayer?.prices;
  if (tcgPrices && typeof tcgPrices === "object") {
    for (const [key, val] of Object.entries(tcgPrices)) {
      if (!val || typeof val !== "object") continue;
      const low = posNum(val.low) ?? posNum(val.directLow);
      const market = posNum(val.market) ?? posNum(val.mid);
      const mid = posNum(val.mid);
      const high = posNum(val.high);

      const range = buildCleanRange({
        low: low !== null ? low * fx.usdToGbp : null,
        avg: market !== null ? market * fx.usdToGbp : null,
        high: high !== null ? high * fx.usdToGbp : null,
        secondary: [mid !== null ? mid * fx.usdToGbp : null],
      });
      if (range) {
        hasTcg = true;
        const mappedKey = mapVariantKey(key);
        if (!variants[mappedKey]) {
          variants[mappedKey] = range;
        }
      }
    }
  }

  const cm = raw.cardmarket?.prices;
  if (cm && typeof cm === "object") {
    const cmAvg =
      posNum(cm.trendPrice) ??
      posNum(cm.averageSellPrice) ??
      posNum(cm.avg7) ??
      posNum(cm.avg30) ??
      posNum(cm.avg1);
    const cmLow = posNum(cm.lowPrice) ?? posNum(cm.lowPriceExPlus);
    const cmSec = [
      posNum(cm.averageSellPrice),
      posNum(cm.avg1),
      posNum(cm.avg7),
      posNum(cm.avg30),
      posNum(cm.trendPrice),
      posNum(cm.lowPriceExPlus),
    ].map((n) => (n !== null ? n * fx.eurToGbp : null));

    const cmNormal = buildCleanRange({
      low: cmLow !== null ? cmLow * fx.eurToGbp : null,
      avg: cmAvg !== null ? cmAvg * fx.eurToGbp : null,
      high: variants.normal?.highGbp ?? variants.holo?.highGbp ?? null,
      secondary: cmSec,
    });
    if (cmNormal) {
      hasCm = true;
      variants.normal = cmNormal;
    }

    const revAvg = posNum(cm.reverseHoloTrend) ?? posNum(cm.reverseHoloSell);
    const revLow = posNum(cm.reverseHoloLow);
    const cmRev = buildCleanRange({
      low: revLow !== null ? revLow * fx.eurToGbp : null,
      avg: revAvg !== null ? revAvg * fx.eurToGbp : null,
      high: variants.reverse?.highGbp ?? null,
      secondary: [
        posNum(cm.reverseHoloSell) !== null
          ? posNum(cm.reverseHoloSell)! * fx.eurToGbp
          : null,
        posNum(cm.reverseHoloTrend) !== null
          ? posNum(cm.reverseHoloTrend)! * fx.eurToGbp
          : null,
      ],
    });
    if (cmRev) {
      hasCm = true;
      variants.reverse = cmRev;
    }
  }

  const allRanges = Object.values(variants);
  if (allRanges.length === 0) return null;

  const primary =
    variants.normal ?? variants.holo ?? variants.reverse ?? allRanges[0];
  const overallLow = Math.min(
    ...allRanges
      .map((r) => r.lowGbp)
      .filter((n): n is number => n !== null && n > 0)
  );
  const overallHigh = Math.max(
    ...allRanges
      .map((r) => r.highGbp)
      .filter((n): n is number => n !== null && n > 0)
  );

  return {
    currency: "GBP",
    source: hasCm && hasTcg ? "mixed" : hasCm ? "cardmarket" : "tcgplayer",
    updatedAt: new Date().toISOString(),
    lowGbp: Number.isFinite(overallLow) ? round2(overallLow) : primary.lowGbp,
    avgGbp: primary.avgGbp,
    highGbp: Number.isFinite(overallHigh) ? round2(overallHigh) : primary.highGbp,
    variants,
  };
}

export function toPriceAvgPence(pricing: CardPricing | null | undefined): number | null {
  if (!pricing || pricing.avgGbp === null || !Number.isFinite(pricing.avgGbp)) {
    return null;
  }
  return Math.max(0, Math.round(pricing.avgGbp * 100));
}

/**
 * Resolves the best Min / Avg / Max GBP range for a given card and optional printing variant.
 */
export function resolveCardPriceRange(
  pricing: CardPricing | null | undefined,
  variant?: string | null
): CardPriceRange | null {
  if (!pricing) return null;

  if (variant && variant !== "any" && pricing.variants) {
    const key = mapVariantKey(variant);
    const vRange = pricing.variants[key];
    if (vRange && vRange.avgGbp !== null) {
      return vRange;
    }
  }

  if (pricing.avgGbp !== null || pricing.lowGbp !== null || pricing.highGbp !== null) {
    return {
      lowGbp: pricing.lowGbp,
      avgGbp: pricing.avgGbp,
      highGbp: pricing.highGbp,
    };
  }

  return null;
}

export interface ValuationSummary {
  lowGbp: number;
  avgGbp: number;
  highGbp: number;
  pricedCopies: number;
  totalCopies: number;
}

export function aggregateValuation(
  entries: Array<{
    pricing: CardPricing | null | undefined;
    quantity: number;
    variant?: string | null;
  }>
): ValuationSummary {
  let low = 0;
  let avg = 0;
  let high = 0;
  let pricedCopies = 0;
  let totalCopies = 0;

  for (const e of entries) {
    if (e.quantity <= 0) continue;
    totalCopies += e.quantity;
    const range = resolveCardPriceRange(e.pricing, e.variant);
    if (!range || range.avgGbp === null) continue;

    const unitAvg = range.avgGbp;
    const unitLow = range.lowGbp ?? unitAvg;
    const unitHigh = range.highGbp ?? unitAvg;

    low += unitLow * e.quantity;
    avg += unitAvg * e.quantity;
    high += unitHigh * e.quantity;
    pricedCopies += e.quantity;
  }

  return {
    lowGbp: round2(low),
    avgGbp: round2(avg),
    highGbp: round2(high),
    pricedCopies,
    totalCopies,
  };
}

export function formatGbp(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return "—";
  }
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}
