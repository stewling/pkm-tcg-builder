"use client";

import React, { useEffect, useState } from "react";
import {
  BarChart3,
  Check,
  Copy,
  ExternalLink,
  Share2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { formatGbp } from "@/lib/pricing";

export interface SetBreakdownItem {
  setId: string;
  setName: string;
  totalGbp: number;
  cardCount: number;
  pctShare: number;
}

export interface PriceMoverItem {
  cardId: string;
  cardName: string;
  setName: string;
  localId: string;
  thumbUrl: string;
  oldGbp: number;
  newGbp: number;
  deltaGbp: number;
  deltaPct: number;
}

export function PortfolioInsightsPanel({
  setBreakdown,
  movers,
  onSelectSet,
}: {
  setBreakdown: SetBreakdownItem[];
  movers: { gainers: PriceMoverItem[]; losers: PriceMoverItem[] };
  onSelectSet?: (setId: string) => void;
}) {
  const [section, setSection] = useState<"sets" | "movers" | "share">("sets");
  const [shareState, setShareState] = useState<{
    enabled: boolean;
    slug: string | null;
    sharePath: string | null;
    forTradeCards: number;
  }>({ enabled: false, slug: null, sharePath: null, forTradeCards: 0 });
  const [shareBusy, setShareBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("/api/tradelist")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setShareState({
            enabled: Boolean(d.enabled),
            slug: d.slug ?? null,
            sharePath: d.sharePath ?? null,
            forTradeCards: d.forTradeCards ?? 0,
          });
        }
      })
      .catch(() => {});
  }, []);

  const toggleTradeShare = async (nextEnabled: boolean) => {
    setShareBusy(true);
    try {
      const res = await fetch("/api/tradelist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      if (res.ok) {
        const d = await res.json();
        setShareState((prev) => ({
          ...prev,
          enabled: Boolean(d.enabled),
          slug: d.slug ?? prev.slug,
          sharePath: d.sharePath ?? prev.sharePath,
        }));
      }
    } finally {
      setShareBusy(false);
    }
  };

  const copyShareUrl = () => {
    if (!shareState.sharePath) return;
    const full = `${window.location.origin}${shareState.sharePath}`;
    navigator.clipboard?.writeText(full).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const hasMovers = movers.gainers.length > 0 || movers.losers.length > 0;

  return (
    <div className="card-surface p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-bold uppercase tracking-wide flex items-center gap-1.5">
          <BarChart3 className="w-4 h-4" style={{ color: "var(--accent)" }} />
          <span>Portfolio Insights &amp; Trade Share</span>
        </div>
        <div
          className="inline-flex rounded-xl p-0.5 border text-[11px] font-bold"
          style={{ backgroundColor: "var(--surface-2)" }}
        >
          <button
            type="button"
            onClick={() => setSection("sets")}
            className="px-2.5 py-1 rounded-lg"
            style={
              section === "sets"
                ? { backgroundColor: "var(--accent)", color: "var(--accent-fg)" }
                : { color: "var(--text-muted)" }
            }
          >
            Set Value
          </button>
          <button
            type="button"
            onClick={() => setSection("movers")}
            className="px-2.5 py-1 rounded-lg"
            style={
              section === "movers"
                ? { backgroundColor: "var(--accent)", color: "var(--accent-fg)" }
                : { color: "var(--text-muted)" }
            }
          >
            30d Movers
          </button>
          <button
            type="button"
            onClick={() => setSection("share")}
            className="px-2.5 py-1 rounded-lg inline-flex items-center gap-1"
            style={
              section === "share"
                ? { backgroundColor: "var(--accent)", color: "var(--accent-fg)" }
                : { color: "var(--text-muted)" }
            }
          >
            <Share2 className="w-3 h-3" />
            <span>Trade Link</span>
          </button>
        </div>
      </div>

      {section === "sets" && (
        <div className="space-y-2">
          {setBreakdown.length === 0 ? (
            <p className="text-xs opacity-70">
              Add priced cards to your binder to see which UK sets hold the most value.
            </p>
          ) : (
            setBreakdown.map((s) => (
              <button
                key={s.setId}
                type="button"
                onClick={() => onSelectSet?.(s.setId)}
                className="w-full text-left space-y-1 hover:opacity-85 transition-opacity"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold truncate">
                    {s.setName}{" "}
                    <span className="opacity-60 font-normal">
                      ({s.cardCount} cards)
                    </span>
                  </span>
                  <span className="font-bold shrink-0">
                    {formatGbp(s.totalGbp)}{" "}
                    <span className="text-[10px] opacity-65">
                      ({s.pctShare}%)
                    </span>
                  </span>
                </div>
                <div
                  className="h-2 rounded-full overflow-hidden"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.max(4, s.pctShare)}%`,
                      backgroundColor: "var(--accent)",
                    }}
                  />
                </div>
              </button>
            ))
          )}
        </div>
      )}

      {section === "movers" && (
        <div>
          {!hasMovers ? (
            <p className="text-xs opacity-70">
              30-day card movers appear automatically after at least 2 price sync days record changes for cards you own.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div
                  className="text-[11px] font-bold uppercase flex items-center gap-1"
                  style={{ color: "var(--success)" }}
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>Top Gainers</span>
                </div>
                {movers.gainers.length === 0 ? (
                  <p className="text-[11px] opacity-60">No upward movers yet.</p>
                ) : (
                  movers.gainers.map((m) => (
                    <div
                      key={m.cardId}
                      className="flex items-center gap-2 p-2 rounded-xl text-xs"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <img
                        src={m.thumbUrl}
                        alt={m.cardName}
                        className="w-7 aspect-[245/342] rounded object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold truncate">{m.cardName}</div>
                        <div className="text-[10px] opacity-65 truncate">
                          {m.setName} · #{m.localId}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className="font-extrabold"
                          style={{ color: "var(--success)" }}
                        >
                          +{formatGbp(m.deltaGbp)}
                        </div>
                        <div className="text-[10px] opacity-70">
                          +{m.deltaPct}% · {formatGbp(m.newGbp)}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-1.5">
                <div
                  className="text-[11px] font-bold uppercase flex items-center gap-1"
                  style={{ color: "var(--danger)" }}
                >
                  <TrendingDown className="w-3.5 h-3.5" />
                  <span>Top Drops</span>
                </div>
                {movers.losers.length === 0 ? (
                  <p className="text-[11px] opacity-60">No drops recorded.</p>
                ) : (
                  movers.losers.map((m) => (
                    <div
                      key={m.cardId}
                      className="flex items-center gap-2 p-2 rounded-xl text-xs"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <img
                        src={m.thumbUrl}
                        alt={m.cardName}
                        className="w-7 aspect-[245/342] rounded object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold truncate">{m.cardName}</div>
                        <div className="text-[10px] opacity-65 truncate">
                          {m.setName} · #{m.localId}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className="font-extrabold"
                          style={{ color: "var(--danger)" }}
                        >
                          {formatGbp(m.deltaGbp)}
                        </div>
                        <div className="text-[10px] opacity-70">
                          {m.deltaPct}% · {formatGbp(m.newGbp)}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {section === "share" && (
        <div className="space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold">Public Shareable Trade Binder Link</div>
              <p className="text-[11px] opacity-70">
                Share a live read-only page of your{" "}
                <strong>{shareState.forTradeCards} card(s)</strong> marked For Trade (with UK £ prices &amp; photos) before local league nights.
              </p>
            </div>
            <button
              type="button"
              disabled={shareBusy}
              onClick={() => toggleTradeShare(!shareState.enabled)}
              className={
                shareState.enabled
                  ? "btn-primary px-3 py-1.5 text-xs"
                  : "btn-secondary px-3 py-1.5 text-xs"
              }
            >
              {shareBusy
                ? "Updating..."
                : shareState.enabled
                  ? "Public Link ON"
                  : "Enable Public Link"}
            </button>
          </div>

          {shareState.enabled && shareState.sharePath && (
            <div
              className="p-2.5 rounded-xl border flex flex-wrap items-center gap-2"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              <code className="text-[11px] flex-1 min-w-0 truncate">
                {typeof window !== "undefined"
                  ? `${window.location.origin}${shareState.sharePath}`
                  : shareState.sharePath}
              </code>
              <button
                type="button"
                onClick={copyShareUrl}
                className="btn-secondary px-2.5 py-1 text-[11px] inline-flex items-center gap-1"
              >
                {copied ? (
                  <>
                    <Check className="w-3 h-3" />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy Link</span>
                  </>
                )}
              </button>
              <a
                href={shareState.sharePath}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary px-2.5 py-1 text-[11px] inline-flex items-center gap-1"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Open</span>
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
