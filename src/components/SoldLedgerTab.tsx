"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Receipt, Repeat2, Trash2, TrendingDown, TrendingUp } from "lucide-react";
import { formatGbp } from "@/lib/pricing";
import type { RealisedLedgerSummary } from "@/lib/collector-utils";

export interface SoldLedgerRow {
  id: string;
  cardId: string | null;
  cardName: string;
  setName: string;
  localId: string;
  thumbUrl: string;
  variant: string;
  condition: string;
  language: string;
  isGraded: boolean;
  gradingCompany: string | null;
  gradeValue: string | null;
  disposition: "sold" | "traded";
  quantity: number;
  paidGbp: number | null;
  proceedsGbp: number;
  feesGbp: number;
  netProceedsGbp: number;
  profitGbp: number | null;
  notes: string;
  disposedAt: string;
}

export function SoldLedgerTab({
  onChanged,
}: {
  onChanged?: () => void;
}) {
  const [items, setItems] = useState<SoldLedgerRow[]>([]);
  const [summary, setSummary] = useState<RealisedLedgerSummary | null>(null);
  const [filter, setFilter] = useState<"all" | "sold" | "traded">("all");
  const [loading, setLoading] = useState(true);

  const loadLedger = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/collection/ledger");
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.items ?? []);
      setSummary(data.summary ?? null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLedger();
  }, [loadLedger]);

  const deleteEntry = async (id: string) => {
    const res = await fetch(`/api/collection/ledger?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      await loadLedger();
      onChanged?.();
    }
  };

  const visible = items.filter((it) =>
    filter === "all" ? true : it.disposition === filter
  );

  return (
    <div className="space-y-4">
      {/* Realised P&L Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="card-surface p-3.5">
          <div className="text-[11px] uppercase tracking-wide opacity-65">
            Net Proceeds
          </div>
          <div className="text-lg font-extrabold mt-0.5">
            {formatGbp(summary?.totalNetProceedsGbp ?? 0)}
          </div>
          <div className="text-[10px] opacity-65">
            {summary?.totalFeesGbp
              ? `After ${formatGbp(summary.totalFeesGbp)} fees`
              : `${summary?.soldCards ?? 0} sold · ${summary?.tradedCards ?? 0} traded`}
          </div>
        </div>

        <div className="card-surface p-3.5">
          <div className="text-[11px] uppercase tracking-wide opacity-65">
            Cost Basis Tracked
          </div>
          <div className="text-lg font-extrabold mt-0.5">
            {formatGbp(summary?.totalCostBasisGbp ?? 0)}
          </div>
          <div className="text-[10px] opacity-65">
            {summary?.costTrackedEntries ?? 0} entries with paid £
          </div>
        </div>

        <div className="card-surface p-3.5 col-span-2">
          <div className="text-[11px] uppercase tracking-wide opacity-65 flex items-center gap-1">
            {(summary?.realisedProfitGbp ?? 0) >= 0 ? (
              <TrendingUp className="w-3.5 h-3.5" style={{ color: "var(--success)" }} />
            ) : (
              <TrendingDown className="w-3.5 h-3.5" style={{ color: "var(--danger)" }} />
            )}
            <span>Realised Profit / Loss (GBP)</span>
          </div>
          <div
            className="text-lg font-extrabold mt-0.5"
            style={{
              color:
                summary?.realisedProfitGbp === null ||
                summary?.realisedProfitGbp === undefined
                  ? "var(--text-muted)"
                  : summary.realisedProfitGbp >= 0
                    ? "var(--success)"
                    : "var(--danger)",
            }}
          >
            {summary?.realisedProfitGbp === null ||
            summary?.realisedProfitGbp === undefined
              ? "—"
              : `${summary.realisedProfitGbp >= 0 ? "+" : ""}${formatGbp(summary.realisedProfitGbp)}`}
          </div>
          <div className="text-[10px] opacity-65">
            Log sales &amp; trades directly from any card&apos;s detail modal
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div
          className="inline-flex rounded-xl p-1 border text-xs font-bold"
          style={{ backgroundColor: "var(--surface)" }}
        >
          {(["all", "sold", "traded"] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className="px-3 py-1.5 rounded-lg capitalize"
              style={
                filter === f
                  ? {
                      backgroundColor: "var(--accent)",
                      color: "var(--accent-fg)",
                    }
                  : { color: "var(--text-muted)" }
              }
            >
              {f === "all"
                ? `All (${items.length})`
                : f === "sold"
                  ? "Sold"
                  : "Traded"}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="text-sm opacity-70 py-8 text-center">
          Loading ledger...
        </div>
      ) : visible.length === 0 ? (
        <div className="card-surface p-8 text-center space-y-2">
          <Receipt
            className="w-8 h-8 mx-auto opacity-60"
            style={{ color: "var(--accent)" }}
          />
          <p className="font-semibold text-sm">No sold or traded cards logged yet</p>
          <p className="text-xs max-w-md mx-auto" style={{ color: "var(--text-muted)" }}>
            Tap any owned card in your binder and choose <strong>Mark Sold / Traded</strong> to automatically remove it from your collection and record your realised UK £ profit or trade value here.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {visible.map((row) => {
            const dateStr = new Date(row.disposedAt).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "short",
              year: "numeric",
            });
            return (
              <div
                key={row.id}
                className="card-surface p-3 flex items-center gap-3"
              >
                <img
                  src={row.thumbUrl || "/card-placeholder.svg"}
                  alt={row.cardName}
                  className="w-11 aspect-[245/342] rounded-md object-cover bg-black/20 shrink-0"
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-bold text-sm truncate">
                      {row.cardName}
                    </span>
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded-full font-bold uppercase inline-flex items-center gap-0.5"
                      style={{
                        backgroundColor:
                          row.disposition === "traded"
                            ? "rgba(56,189,248,0.16)"
                            : "rgba(16,185,129,0.16)",
                        color:
                          row.disposition === "traded"
                            ? "#38bdf8"
                            : "var(--success)",
                      }}
                    >
                      {row.disposition === "traded" ? (
                        <Repeat2 className="w-2.5 h-2.5" />
                      ) : (
                        <Receipt className="w-2.5 h-2.5" />
                      )}
                      {row.disposition} ×{row.quantity}
                    </span>
                    {row.isGraded && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 font-bold">
                        {row.gradingCompany} {row.gradeValue}
                      </span>
                    )}
                    {row.language && row.language !== "EN" && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/25 font-bold">
                        {row.language}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] opacity-70 truncate">
                    {row.setName} · #{row.localId} · {row.variant} · {row.condition} ·{" "}
                    {dateStr}
                  </div>
                  {row.notes && (
                    <div className="text-[11px] opacity-80 italic truncate">
                      &ldquo;{row.notes}&rdquo;
                    </div>
                  )}
                </div>

                <div className="text-right shrink-0 space-y-0.5">
                  <div className="text-sm font-extrabold">
                    {formatGbp(row.netProceedsGbp)}
                  </div>
                  {row.feesGbp > 0 && (
                    <div className="text-[10px] opacity-60">
                      Gross {formatGbp(row.proceedsGbp)} − {formatGbp(row.feesGbp)}
                    </div>
                  )}
                  {row.profitGbp !== null && (
                    <div
                      className="text-[11px] font-bold"
                      style={{
                        color:
                          row.profitGbp >= 0
                            ? "var(--success)"
                            : "var(--danger)",
                      }}
                    >
                      {row.profitGbp >= 0 ? "+" : ""}
                      {formatGbp(row.profitGbp)} P&amp;L
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => deleteEntry(row.id)}
                  className="p-2 rounded-lg opacity-60 hover:opacity-100 shrink-0"
                  title="Delete ledger entry"
                  aria-label="Delete ledger entry"
                  style={{ color: "var(--danger)" }}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
