"use client";

import React, { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";

interface DeckCardItem {
  cardId: string;
  name: string;
  setName: string;
  localId: string;
  quantity: number;
  missingQty: number;
  thumbUrl: string;
  highResUrl: string;
}

export default function PrintProxiesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [deckName, setDeckName] = useState("Deck Proxies");
  const [cards, setCards] = useState<DeckCardItem[]>([]);
  const [mode, setMode] = useState<"missing" | "all">("missing");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/decks/${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.deck?.name) setDeckName(d.deck.name);
        if (d?.cards) setCards(d.cards);
      })
      .finally(() => setLoading(false));
  }, [id]);

  // Expand each card by its missing (or total) quantity and paginate into 9 cards per UK A4 sheet
  const pages = useMemo(() => {
    const expanded: DeckCardItem[] = [];
    for (const c of cards) {
      const count = mode === "missing" ? c.missingQty : c.quantity;
      for (let i = 0; i < count; i++) expanded.push(c);
    }
    const chunks: DeckCardItem[][] = [];
    for (let i = 0; i < expanded.length; i += 9) {
      chunks.push(expanded.slice(i, i + 9));
    }
    return chunks;
  }, [cards, mode]);

  const totalProxies = pages.reduce((sum, p) => sum + p.length, 0);

  return (
    <div className="min-h-dvh bg-white text-slate-900 p-4">
      <div className="no-print max-w-4xl mx-auto mb-6 p-4 rounded-2xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/decks/${id}`}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Deck</span>
          </Link>

          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as "missing" | "all")}
            className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
          >
            <option value="missing">Missing Cards Only</option>
            <option value="all">Full Deck (All Cards)</option>
          </select>

          <span className="text-xs text-slate-600">
            {totalProxies} proxies ({pages.length} UK A4{" "}
            {pages.length === 1 ? "sheet" : "sheets"} · exact 63×88mm)
          </span>
        </div>

        <button
          onClick={() => window.print()}
          disabled={totalProxies === 0}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 text-white text-xs font-bold shadow disabled:opacity-40"
        >
          <Printer className="w-4 h-4" />
          <span>Print A4 Proxy Sheet</span>
        </button>
      </div>

      {loading ? (
        <p className="text-center text-sm text-slate-500">Loading deck...</p>
      ) : totalProxies === 0 ? (
        <div className="max-w-md mx-auto text-center py-12 space-y-2">
          <p className="font-bold">No missing cards to proxy!</p>
          <p className="text-xs text-slate-500">
            You already own all cards in {deckName}. Switch the dropdown above to &ldquo;Full Deck&rdquo; if you want to print the entire 60-card list.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {pages.map((sheet, pIdx) => (
            <div key={pIdx} className="proxy-page">
              <div className="proxy-grid">
                {sheet.map((card, idx) => (
                  <div key={`${card.cardId}-${pIdx}-${idx}`} className="proxy-card">
                    <img
                      src={card.highResUrl || card.thumbUrl}
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src =
                          card.thumbUrl || "/card-placeholder.svg";
                      }}
                      alt={card.name}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute bottom-0 inset-x-0 bg-black/75 text-white text-[7px] font-bold text-center py-0.5 tracking-wider uppercase">
                      PROXY · {card.name} (#{card.localId})
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
