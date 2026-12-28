"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowLeftRight,
  Check,
  Minus,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Trash2,
} from "lucide-react";
import { formatGbp } from "@/lib/pricing";

interface SearchResultCard {
  id: string;
  name: string;
  localId: string;
  setName: string;
  thumbUrl: string;
  pricing?: { avgGbp?: number | null } | null;
}

interface TradeLineItem {
  cardId: string;
  name: string;
  localId: string;
  setName: string;
  thumbUrl: string;
  qty: number;
  unitGbp: number;
}

export function TradeCalculator() {
  const [giveList, setGiveList] = useState<TradeLineItem[]>([]);
  const [receiveList, setReceiveList] = useState<TradeLineItem[]>([]);
  const [giveCash, setGiveCash] = useState("");
  const [receiveCash, setReceiveCash] = useState("");
  const [activeSide, setActiveSide] = useState<"give" | "receive">("give");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResultCard[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [searching, setSearching] = useState(false);
  const [savingSwap, setSavingSwap] = useState(false);
  const [swapMsg, setSwapMsg] = useState<string | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setTotalMatches(0);
      return;
    }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          `/api/cards?q=${encodeURIComponent(q)}&showAll=true&limit=200`
        );
        if (res.ok) {
          const data = await res.json();
          setResults(data.cards ?? []);
          setTotalMatches(data.pagination?.total ?? (data.cards ?? []).length);
        }
      } finally {
        setSearching(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [query]);

  const addCardToSide = (
    card: SearchResultCard,
    side: "give" | "receive"
  ) => {
    const setter = side === "give" ? setGiveList : setReceiveList;
    const avg = card.pricing?.avgGbp ?? 0;
    setter((prev) => {
      const idx = prev.findIndex((i) => i.cardId === card.id);
      if (idx >= 0) {
        return prev.map((item, i) =>
          i === idx ? { ...item, qty: Math.min(99, item.qty + 1) } : item
        );
      }
      return [
        ...prev,
        {
          cardId: card.id,
          name: card.name,
          localId: card.localId,
          setName: card.setName,
          thumbUrl: card.thumbUrl,
          qty: 1,
          unitGbp: Number(avg.toFixed(2)),
        },
      ];
    });
  };

  const updateItem = (
    side: "give" | "receive",
    cardId: string,
    patch: Partial<TradeLineItem>
  ) => {
    const setter = side === "give" ? setGiveList : setReceiveList;
    setter((prev) =>
      prev
        .map((item) =>
          item.cardId === cardId ? { ...item, ...patch } : item
        )
        .filter((item) => item.qty > 0)
    );
  };

  const giveCardsTotal = giveList.reduce(
    (sum, i) => sum + i.unitGbp * i.qty,
    0
  );
  const receiveCardsTotal = receiveList.reduce(
    (sum, i) => sum + i.unitGbp * i.qty,
    0
  );
  const giveTotal =
    giveCardsTotal + (Number.parseFloat(giveCash) || 0);
  const receiveTotal =
    receiveCardsTotal + (Number.parseFloat(receiveCash) || 0);
  const diff = Math.round((receiveTotal - giveTotal) * 100) / 100;
  const maxSide = Math.max(0.01, giveTotal, receiveTotal);
  const diffPct = Math.round((Math.abs(diff) / maxSide) * 100);

  const isFair = Math.abs(diff) <= 1.0 || diffPct <= 6;
  const fairnessPct = Math.min(
    100,
    Math.max(0, 50 + (diff / Math.max(1, giveTotal + receiveTotal)) * 100)
  );

  const addReceivedToBinder = async () => {
    if (receiveList.length === 0) return;
    setSavingSwap(true);
    setSwapMsg(null);
    try {
      const res = await fetch("/api/collection/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: receiveList.map((r) => ({
            cardId: r.cardId,
            variant: "normal",
            condition: "NM",
            isGraded: false,
            quantity: r.qty,
          })),
        }),
      });
      if (res.ok) {
        const totalQty = receiveList.reduce((s, i) => s + i.qty, 0);
        setSwapMsg(
          `Added ${totalQty} received card${totalQty === 1 ? "" : "s"} to your collection!`
        );
      }
    } finally {
      setSavingSwap(false);
    }
  };

  const renderSideList = (
    side: "give" | "receive",
    title: string,
    list: TradeLineItem[],
    cashVal: string,
    setCashVal: (v: string) => void,
    total: number
  ) => (
    <div
      className="card-surface p-4 space-y-3 border"
      style={{
        borderColor: activeSide === side ? "var(--accent)" : undefined,
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setActiveSide(side)}
          className="text-left"
        >
          <div className="text-sm font-bold">{title}</div>
          <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            {list.reduce((s, i) => s + i.qty, 0)} card
            {list.reduce((s, i) => s + i.qty, 0) === 1 ? "" : "s"}
          </div>
        </button>
        <div
          className="text-lg font-black"
          style={{
            color: side === "receive" ? "var(--success)" : "var(--text)",
          }}
        >
          {formatGbp(total)}
        </div>
      </div>

      {list.length === 0 ? (
        <div
          className="p-4 rounded-xl text-center text-xs opacity-65"
          style={{ backgroundColor: "var(--surface-2)" }}
        >
          Search a card above and tap{" "}
          <strong>{side === "give" ? "+ Give" : "+ Receive"}</strong>
        </div>
      ) : (
        <div className="space-y-2">
          {list.map((item) => (
            <div
              key={item.cardId}
              className="p-2 rounded-xl flex items-center gap-2.5 text-xs"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              <img
                src={item.thumbUrl}
                alt={item.name}
                className="w-9 aspect-[245/342] rounded object-cover shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="font-bold truncate">{item.name}</div>
                <div className="text-[10px] opacity-70 truncate">
                  {item.setName} · #{item.localId}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    updateItem(side, item.cardId, { qty: item.qty - 1 })
                  }
                  className="w-6 h-6 rounded border flex items-center justify-center"
                  style={{ backgroundColor: "var(--surface)" }}
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="w-4 text-center font-bold">{item.qty}</span>
                <button
                  type="button"
                  onClick={() =>
                    updateItem(side, item.cardId, { qty: item.qty + 1 })
                  }
                  className="w-6 h-6 rounded border flex items-center justify-center"
                  style={{ backgroundColor: "var(--surface)" }}
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
              <input
                type="text"
                inputMode="decimal"
                value={String(item.unitGbp)}
                onChange={(e) => {
                  const n = Number.parseFloat(
                    e.target.value.replace(/[^0-9.]/g, "")
                  );
                  updateItem(side, item.cardId, {
                    unitGbp: Number.isFinite(n) ? n : 0,
                  });
                }}
                aria-label="Unit value GBP"
                className="input-field text-[11px] w-16 text-right py-1 px-1.5 font-bold"
              />
              <button
                type="button"
                onClick={() => updateItem(side, item.cardId, { qty: 0 })}
                className="p-1 opacity-60 hover:opacity-100"
                aria-label="Remove card"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Optional Cash Top-Up */}
      <div className="flex items-center justify-between gap-2 pt-2 border-t text-xs">
        <span className="opacity-75">+ Cash Top-Up (£)</span>
        <input
          type="text"
          inputMode="decimal"
          value={cashVal}
          onChange={(e) =>
            setCashVal(e.target.value.replace(/[^0-9.]/g, "").slice(0, 7))
          }
          placeholder="0.00"
          className="input-field text-xs w-24 text-right font-semibold py-1"
        />
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Live Fairness Meter Banner */}
      <div className="card-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale className="w-5 h-5" style={{ color: "var(--accent)" }} />
            <div>
              <h2 className="text-base font-bold">
                Face-to-Face Trade Value Calculator
              </h2>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                Compare live UK GBP market values on both sides at card shows or local league nights.
              </p>
            </div>
          </div>

          {(giveList.length > 0 || receiveList.length > 0) && (
            <button
              type="button"
              onClick={() => {
                setGiveList([]);
                setReceiveList([]);
                setGiveCash("");
                setReceiveCash("");
                setSwapMsg(null);
              }}
              className="btn-secondary text-xs px-3 py-1.5 inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear Trade</span>
            </button>
          )}
        </div>

        {/* Visual Fairness Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold">
            <span>You Give: {formatGbp(giveTotal)}</span>
            <span
              className="px-2.5 py-0.5 rounded-full text-[11px]"
              style={{
                backgroundColor:
                  giveTotal === 0 && receiveTotal === 0
                    ? "var(--surface-2)"
                    : isFair
                      ? "rgba(16,185,129,0.18)"
                      : diff > 0
                        ? "rgba(16,185,129,0.18)"
                        : "rgba(239,68,68,0.18)",
                color:
                  giveTotal === 0 && receiveTotal === 0
                    ? "var(--text-muted)"
                    : isFair || diff > 0
                      ? "var(--success)"
                      : "var(--danger)",
              }}
            >
              {giveTotal === 0 && receiveTotal === 0
                ? "Add cards to compare"
                : isFair
                  ? `Fair Trade (${diff >= 0 ? "+" : ""}${formatGbp(diff)})`
                  : diff > 0
                    ? `+${formatGbp(diff)} in your favour`
                    : `${formatGbp(diff)} behind`}
            </span>
            <span>You Receive: {formatGbp(receiveTotal)}</span>
          </div>
          <div className="h-2.5 rounded-full overflow-hidden bg-black/25 relative">
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${fairnessPct}%`,
                backgroundColor:
                  isFair || diff >= 0 ? "var(--success)" : "var(--danger)",
              }}
            />
            <div className="absolute inset-y-0 left-1/2 w-0.5 bg-white/70" />
          </div>
        </div>
      </div>

      {/* Quick Card Search Bar */}
      <div className="card-surface p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 opacity-55 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search UK cards (e.g. Ditto, Charizard ex, OBF 125)..."
              className="input-field pl-10 text-xs"
            />
          </div>
        </div>

        {searching && (
          <div className="text-[11px] opacity-70">Searching UK catalog...</div>
        )}

        {results.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] opacity-70">
              Showing <strong>{results.length}</strong>
              {totalMatches > results.length ? ` of ${totalMatches}` : ""} match
              {results.length === 1 ? "" : "es"}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-96 overflow-y-auto pr-1">
            {results.map((c) => (
              <div
                key={c.id}
                className="p-2 rounded-xl flex items-center gap-2 text-xs border"
                style={{ backgroundColor: "var(--surface-2)" }}
              >
                <img
                  src={c.thumbUrl}
                  alt={c.name}
                  className="w-8 aspect-[245/342] rounded object-cover shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-bold truncate">{c.name}</div>
                  <div className="text-[10px] opacity-75 truncate">
                    {c.setName} #{c.localId} ·{" "}
                    <strong style={{ color: "var(--success)" }}>
                      {c.pricing?.avgGbp != null
                        ? formatGbp(c.pricing.avgGbp)
                        : "£0.00"}
                    </strong>
                  </div>
                </div>
                <div className="flex gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => addCardToSide(c, "give")}
                    className="btn-secondary text-[10px] px-2 py-1"
                  >
                    + Give
                  </button>
                  <button
                    type="button"
                    onClick={() => addCardToSide(c, "receive")}
                    className="btn-primary text-[10px] px-2 py-1"
                  >
                    + Get
                  </button>
                </div>
              </div>
            ))}
            </div>
          </div>
        )}
      </div>

      {/* Side-by-Side Trade Columns */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {renderSideList(
          "give",
          "You Give",
          giveList,
          giveCash,
          setGiveCash,
          giveTotal
        )}
        {renderSideList(
          "receive",
          "You Receive",
          receiveList,
          receiveCash,
          setReceiveCash,
          receiveTotal
        )}
      </div>

      {/* Optional 1-Tap Save Received Cards to Collection */}
      {receiveList.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {swapMsg ? (
            <span
              className="text-xs font-semibold"
              style={{ color: "var(--success)" }}
            >
              {swapMsg}
            </span>
          ) : (
            <span className="text-xs opacity-75 inline-flex items-center gap-1">
              <ArrowLeftRight className="w-3.5 h-3.5" />
              Agreed on the trade? Log your received cards straight into My Collection:
            </span>
          )}
          <button
            type="button"
            disabled={savingSwap}
            onClick={addReceivedToBinder}
            className="btn-primary text-xs px-4 py-2 inline-flex items-center gap-1.5"
          >
            <Check className="w-4 h-4" />
            <span>
              {savingSwap
                ? "Adding..."
                : `Add ${receiveList.reduce((s, i) => s + i.qty, 0)} Received Cards to Binder`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
