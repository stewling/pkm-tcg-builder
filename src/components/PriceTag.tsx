"use client";

import React from "react";
import { Coins } from "lucide-react";
import type { CardPriceRange, CardPricing } from "@/db/schema";
import {
  formatGbp,
  resolveCardPriceRange,
  type ValuationSummary,
} from "@/lib/pricing";

export function PriceRangeBox({
  pricing,
  variant,
}: {
  pricing: CardPricing | null | undefined;
  variant?: string;
}) {
  const range: CardPriceRange | null = resolveCardPriceRange(pricing, variant);

  if (!range || range.avgGbp === null) {
    return (
      <div
        className="p-3 rounded-xl border text-xs flex items-center justify-between gap-2"
        style={{ backgroundColor: "var(--surface-2)" }}
      >
        <div className="flex items-center gap-1.5 font-semibold">
          <Coins className="w-4 h-4 opacity-70" />
          <span>UK Market Price (GBP)</span>
        </div>
        <span style={{ color: "var(--text-muted)" }}>
          Pending next price sync
        </span>
      </div>
    );
  }

  return (
    <div
      className="p-3 rounded-xl border space-y-2"
      style={{ backgroundColor: "var(--surface-2)" }}
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-bold flex items-center gap-1.5">
          <Coins className="w-4 h-4" style={{ color: "var(--success)" }} />
          <span>Est. UK Market Price</span>
        </span>
        <span
          className="text-[10px] uppercase tracking-wide"
          style={{ color: "var(--text-muted)" }}
        >
          {pricing?.source === "cardmarket"
            ? "Cardmarket → GBP"
            : pricing?.source === "tcgplayer"
              ? "TCGplayer → GBP"
              : "Cardmarket + TCGplayer → GBP"}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        <div
          className="rounded-lg p-2 border"
          style={{ backgroundColor: "var(--surface)" }}
        >
          <div
            className="text-[10px] uppercase font-semibold"
            style={{ color: "var(--text-muted)" }}
          >
            Min (Low)
          </div>
          <div className="text-sm font-bold mt-0.5">
            {formatGbp(range.lowGbp)}
          </div>
        </div>
        <div
          className="rounded-lg p-2 border"
          style={{
            backgroundColor: "var(--surface)",
            borderColor: "var(--success)",
          }}
        >
          <div
            className="text-[10px] uppercase font-semibold"
            style={{ color: "var(--success)" }}
          >
            Average
          </div>
          <div
            className="text-sm font-extrabold mt-0.5"
            style={{ color: "var(--success)" }}
          >
            {formatGbp(range.avgGbp)}
          </div>
        </div>
        <div
          className="rounded-lg p-2 border"
          style={{ backgroundColor: "var(--surface)" }}
        >
          <div
            className="text-[10px] uppercase font-semibold"
            style={{ color: "var(--text-muted)" }}
          >
            Max (High)
          </div>
          <div className="text-sm font-bold mt-0.5">
            {formatGbp(range.highGbp)}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ValuationCard({
  title,
  valuation,
  subtitle,
  compact = false,
}: {
  title: string;
  valuation: ValuationSummary | null | undefined;
  subtitle?: string;
  compact?: boolean;
}) {
  if (!valuation || valuation.totalCopies === 0) return null;

  const hasPrices = valuation.pricedCopies > 0;

  return (
    <div
      className={`card-surface ${compact ? "p-3.5" : "p-4"} flex flex-wrap items-center justify-between gap-3`}
      style={{
        borderColor: hasPrices
          ? "color-mix(in srgb, var(--success) 45%, var(--border))"
          : undefined,
      }}
    >
      <div className="space-y-0.5 min-w-0">
        <div className="text-xs font-bold flex items-center gap-1.5">
          <Coins className="w-4 h-4" style={{ color: "var(--success)" }} />
          <span>{title}</span>
        </div>
        <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
          {hasPrices ? (
            <>
              Range: <strong>{formatGbp(valuation.lowGbp)}</strong> min –{" "}
              <strong>{formatGbp(valuation.highGbp)}</strong> max ·{" "}
              {valuation.pricedCopies}/{valuation.totalCopies} cards priced
              {subtitle ? ` · ${subtitle}` : ""}
            </>
          ) : (
            "No cached market prices yet — run Settings → Sync Now to populate UK GBP values."
          )}
        </div>
      </div>

      <div className="text-right shrink-0">
        <div
          className="text-[10px] uppercase tracking-wide font-semibold"
          style={{ color: "var(--text-muted)" }}
        >
          Est. Average
        </div>
        <div
          className="text-2xl font-extrabold leading-tight"
          style={{ color: hasPrices ? "var(--success)" : "var(--text-muted)" }}
        >
          {hasPrices ? formatGbp(valuation.avgGbp) : "—"}
        </div>
      </div>
    </div>
  );
}
