"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bookmark,
  CheckCircle2,
  Dices,
  Layers,
  Minus,
  Plus,
  Sparkles,
  Wand2,
} from "lucide-react";
import { OverlapWarningBanner } from "@/components/OverlapWarningBanner";
import { formatGbp, type ValuationSummary } from "@/lib/pricing";
import type { CardOverlapAlert, DeckConsistencyStats } from "@/lib/tcg-rules";

interface DeckSummary {
  id: string;
  name: string;
  format: string;
  status: "active" | "saved_for_later";
  ownershipMode: string;
  sourceType: string;
  strategyPrompt: string;
  wins: number;
  losses: number;
  totalCards: number;
  ownedPlayableCopies: number;
  missingCopies: number;
  isReadyToBuild: boolean;
  overlapCount: number;
  consistency: DeckConsistencyStats;
  deckValuation?: ValuationSummary;
  missingValuation?: ValuationSummary;
}

const TYPES = [
  "",
  "Grass",
  "Fire",
  "Water",
  "Lightning",
  "Psychic",
  "Fighting",
  "Darkness",
  "Metal",
  "Dragon",
  "Colorless",
];

const PLAYSTYLES = [
  "",
  "Fast Aggro",
  "Control / Stall",
  "Spread Damage",
  "Turbo Draw",
  "Single-Prize Box",
  "Energy Acceleration",
  "Status / Poison",
  "Mill / Disruption",
  "Casual Balanced",
];

export default function DecksPage() {
  const router = useRouter();
  const [decks, setDecks] = useState<DeckSummary[]>([]);
  const [overlapAlerts, setOverlapAlerts] = useState<CardOverlapAlert[]>([]);
  const [tab, setTab] = useState<"active" | "saved_for_later">("active");
  const [loading, setLoading] = useState(true);

  // Generator form state
  const [format, setFormat] = useState<"unlimited" | "standard" | "expanded" | "glc">("unlimited");
  const [ownershipMode, setOwnershipMode] = useState<"owned_only" | "near_complete">("owned_only");
  const [maxMissingInput, setMaxMissingInput] = useState("6");
  const parsedMaxMissing = Math.max(
    1,
    Math.min(20, Number.parseInt(maxMissingInput, 10) || 6)
  );
  const [focusType, setFocusType] = useState("");
  const [focusPokemon, setFocusPokemon] = useState("");
  const [focusMove, setFocusMove] = useState("");
  const [playstyle, setPlaystyle] = useState("");
  const [freePrompt, setFreePrompt] = useState("");
  const [surpriseStyle, setSurpriseStyle] = useState<"anti_meta" | "rogue" | "wildcard">("anti_meta");
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [genReasons, setGenReasons] = useState<string[]>([]);

  const loadDecks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/decks");
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setDecks(data.decks ?? []);
      setOverlapAlerts(data.overlapAlerts ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDecks();
  }, [loadDecks]);

  const generateDeck = async (mode: "custom" | "surprise_me") => {
    setGenerating(true);
    setGenError(null);
    setGenReasons([]);
    try {
      const res = await fetch("/api/decks/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          format,
          ownershipMode,
          maxMissingAllowed: parsedMaxMissing,
          focusType: mode === "custom" ? focusType || undefined : undefined,
          focusPokemon: mode === "custom" ? focusPokemon || undefined : undefined,
          focusMoveOrMechanic: mode === "custom" ? focusMove || undefined : undefined,
          playstyle: mode === "custom" ? playstyle || undefined : undefined,
          freePrompt: mode === "custom" ? freePrompt || undefined : undefined,
          surpriseStyle: mode === "surprise_me" ? surpriseStyle : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setGenError(data.error ?? "Could not generate a playable deck");
        if (Array.isArray(data.reasons)) setGenReasons(data.reasons);
        return;
      }
      router.push(`/decks/${data.deck.id}`);
    } finally {
      setGenerating(false);
    }
  };

  const createBlankDeck = async () => {
    const res = await fetch("/api/decks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "New Custom Deck",
        format,
        status: "active",
        ownershipMode,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      router.push(`/decks/${data.deck.id}`);
    }
  };

  const visibleDecks = decks.filter((d) => d.status === tab);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Layers className="w-6 h-6" style={{ color: "var(--accent)" }} />
            <span>Deck Builder</span>
          </h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Build legal 60-card decks from your playable (ungraded) UK collection — by Type, Pokémon, Moves, Playstyle, or Surprise Me!
          </p>
        </div>
        <button
          onClick={createBlankDeck}
          className="btn-secondary text-sm inline-flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          <span>Blank Manual Deck</span>
        </button>
      </div>

      {/* Physical Card Reuse Overlap Alerts */}
      <OverlapWarningBanner alerts={overlapAlerts} />

      {/* Hybrid AI + Rule-Engine Deck Generator */}
      <section className="card-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wand2 className="w-5 h-5" style={{ color: "var(--accent)" }} />
            <h2 className="text-lg font-bold">Generate a Deck From My Collection</h2>
          </div>
          <span
            className="text-[11px] font-semibold px-2.5 py-1 rounded-full"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            Graded slabs auto-excluded
          </span>
        </div>

        {/* Shared Format & Ownership Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label className="text-xs font-semibold">Format</label>
            <select
              value={format}
              onChange={(e) =>
                setFormat(
                  e.target.value as "unlimited" | "standard" | "expanded" | "glc"
                )
              }
              className="input-field text-sm mt-1"
            >
              <option value="unlimited">Casual / Unlimited (All UK Eras)</option>
              <option value="standard">Standard</option>
              <option value="expanded">Expanded</option>
              <option value="glc">Gym Leader Challenge (GLC)</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold">Card Ownership</label>
            <select
              value={ownershipMode}
              onChange={(e) =>
                setOwnershipMode(
                  e.target.value as "owned_only" | "near_complete"
                )
              }
              className="input-field text-sm mt-1"
            >
              <option value="owned_only">Strictly Owned Cards Only</option>
              <option value="near_complete">
                Near-Complete (Suggest Missing Cards)
              </option>
            </select>
          </div>
          {ownershipMode === "near_complete" ? (
            <div>
              <label className="text-xs font-semibold">
                Max Missing Cards (1–20)
              </label>
              <div className="flex items-center gap-1.5 mt-1">
                <button
                  type="button"
                  aria-label="Decrease max missing cards"
                  onClick={() =>
                    setMaxMissingInput(String(Math.max(1, parsedMaxMissing - 1)))
                  }
                  className="btn-secondary px-3 py-2 shrink-0"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={maxMissingInput}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/[^0-9]/g, "").slice(0, 2);
                    setMaxMissingInput(digits);
                  }}
                  onBlur={() => setMaxMissingInput(String(parsedMaxMissing))}
                  placeholder="1–20"
                  className="input-field text-sm text-center font-semibold"
                />
                <button
                  type="button"
                  aria-label="Increase max missing cards"
                  onClick={() =>
                    setMaxMissingInput(String(Math.min(20, parsedMaxMissing + 1)))
                  }
                  className="btn-secondary px-3 py-2 shrink-0"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            <div>
              <label className="text-xs font-semibold">Surprise Me Style</label>
              <select
                value={surpriseStyle}
                onChange={(e) =>
                  setSurpriseStyle(
                    e.target.value as "anti_meta" | "rogue" | "wildcard"
                  )
                }
                className="input-field text-sm mt-1"
              >
                <option value="anti_meta">Anti-Meta Disruptor</option>
                <option value="rogue">Playable Off-Beat Rogue</option>
                <option value="wildcard">Total Wild Card</option>
              </select>
            </div>
          )}
        </div>

        {/* Custom Strategy Prompt Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <select
            value={focusType}
            onChange={(e) => setFocusType(e.target.value)}
            className="input-field text-sm"
          >
            {TYPES.map((t) => (
              <option key={t || "any"} value={t}>
                {t ? `Type: ${t}` : "Any Type"}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={focusPokemon}
            onChange={(e) => setFocusPokemon(e.target.value)}
            placeholder="Featured Pokémon (e.g. Gengar)"
            className="input-field text-sm"
          />

          <input
            type="text"
            value={focusMove}
            onChange={(e) => setFocusMove(e.target.value)}
            placeholder="Move or mechanic (e.g. poison, snipe)"
            className="input-field text-sm"
          />

          <select
            value={playstyle}
            onChange={(e) => setPlaystyle(e.target.value)}
            className="input-field text-sm"
          >
            {PLAYSTYLES.map((p) => (
              <option key={p || "any"} value={p}>
                {p || "Any Playstyle / Strategy"}
              </option>
            ))}
          </select>
        </div>

        <input
          type="text"
          value={freePrompt}
          onChange={(e) => setFreePrompt(e.target.value)}
          placeholder="Optional strategy notes (e.g. 'fast energy acceleration around Charizard ex with hand disruption')"
          className="input-field text-sm"
        />

        {genError && (
          <div
            className="text-xs p-3.5 rounded-xl space-y-1.5 border"
            style={{
              backgroundColor: "rgba(239,68,68,0.12)",
              borderColor: "var(--danger)",
              color: "var(--danger)",
            }}
          >
            <div className="font-bold">{genError}</div>
            {genReasons.length > 0 && (
              <ul className="list-disc pl-4 space-y-0.5 opacity-95">
                {genReasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2.5 pt-1">
          <button
            onClick={() => generateDeck("custom")}
            disabled={generating}
            className="btn-primary flex-1 sm:flex-none inline-flex items-center justify-center gap-2 text-sm px-5"
          >
            <Sparkles className="w-4 h-4" />
            <span>{generating ? "Building 60-Card Deck..." : "Build Strategy Deck"}</span>
          </button>

          <button
            onClick={() => generateDeck("surprise_me")}
            disabled={generating}
            className="btn-secondary flex-1 sm:flex-none inline-flex items-center justify-center gap-2 text-sm px-5 font-semibold"
            style={{
              borderColor: "var(--accent)",
              color: "var(--accent)",
            }}
          >
            <Dices className="w-4 h-4" />
            <span>Surprise Me! (Anti-Meta / Random)</span>
          </button>
        </div>
      </section>

      {/* Active vs Saved for Later Tabs */}
      <div className="flex gap-2">
        <button
          onClick={() => setTab("active")}
          className="px-4 py-2.5 rounded-xl text-xs font-bold border"
          style={{
            backgroundColor: tab === "active" ? "var(--accent)" : "var(--surface)",
            color: tab === "active" ? "var(--accent-fg)" : "var(--text)",
          }}
        >
          Active Decks ({decks.filter((d) => d.status === "active").length})
        </button>
        <button
          onClick={() => setTab("saved_for_later")}
          className="px-4 py-2.5 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5"
          style={{
            backgroundColor:
              tab === "saved_for_later" ? "var(--accent)" : "var(--surface)",
            color:
              tab === "saved_for_later" ? "var(--accent-fg)" : "var(--text)",
          }}
        >
          <Bookmark className="w-3.5 h-3.5" />
          <span>
            Saved for Later (
            {decks.filter((d) => d.status === "saved_for_later").length})
          </span>
        </button>
      </div>

      {loading ? (
        <div className="py-10 text-center text-sm opacity-70">Loading decks...</div>
      ) : visibleDecks.length === 0 ? (
        <div className="card-surface p-8 text-center space-y-2">
          <p className="font-semibold">
            {tab === "active"
              ? "No active decks yet"
              : "No saved-for-later target decks yet"}
          </p>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            {tab === "active"
              ? "Use the generator above (or hit Surprise Me!) to create your first 60-card deck."
              : "Browse the Popular & Meta tab to Save for Later any deck you want to collect toward!"}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {visibleDecks.map((d) => {
            const pct =
              d.totalCards > 0
                ? Math.min(
                    100,
                    Math.round((d.ownedPlayableCopies / d.totalCards) * 100)
                  )
                : 0;

            return (
              <Link
                key={d.id}
                href={`/decks/${d.id}`}
                className="card-surface p-4 space-y-3 hover:opacity-95 transition-opacity block"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-base truncate">{d.name}</div>
                    <div
                      className="text-xs flex flex-wrap gap-1.5 mt-0.5"
                      style={{ color: "var(--text-muted)" }}
                    >
                      <span className="uppercase font-semibold">{d.format}</span>
                      <span>·</span>
                      <span>{d.totalCards}/60 cards</span>
                      <span>·</span>
                      <span>
                        W/L: {d.wins}-{d.losses}
                      </span>
                    </div>
                  </div>
                  {d.isReadyToBuild && d.status === "saved_for_later" && (
                    <span
                      className="text-[11px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 shrink-0"
                      style={{
                        backgroundColor: "var(--success)",
                        color: "#052e16",
                      }}
                    >
                      <CheckCircle2 className="w-3 h-3" /> 100% Ready!
                    </span>
                  )}
                </div>

                {/* Progress bar */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span>
                      Playable Owned: {d.ownedPlayableCopies}/{d.totalCards} ({pct}%)
                    </span>
                    {d.missingCopies > 0 && (
                      <span style={{ color: "var(--warning)" }}>
                        Need {d.missingCopies}
                      </span>
                    )}
                  </div>
                  <div
                    className="h-1.5 rounded-full overflow-hidden"
                    style={{ backgroundColor: "var(--surface-2)" }}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${pct}%`,
                        backgroundColor:
                          d.missingCopies === 0
                            ? "var(--success)"
                            : "var(--accent)",
                      }}
                    />
                  </div>
                </div>

                <div
                  className="flex flex-wrap gap-2 text-[11px] pt-1"
                  style={{ color: "var(--text-muted)" }}
                >
                  {d.deckValuation && d.deckValuation.pricedCopies > 0 && (
                    <>
                      <span
                        className="font-bold"
                        style={{ color: "var(--success)" }}
                        title={`Range: ${formatGbp(d.deckValuation.lowGbp)} – ${formatGbp(d.deckValuation.highGbp)}`}
                      >
                        Est. {formatGbp(d.deckValuation.avgGbp)}
                      </span>
                      {d.missingCopies > 0 &&
                        d.missingValuation &&
                        d.missingValuation.pricedCopies > 0 && (
                          <span
                            className="font-semibold"
                            style={{ color: "var(--warning)" }}
                          >
                            ({formatGbp(d.missingValuation.avgGbp)} missing)
                          </span>
                        )}
                      <span>·</span>
                    </>
                  )}
                  <span>Mulligan: {d.consistency.mulliganChancePercent}%</span>
                  <span>·</span>
                  <span>Basics: {d.consistency.basicPokemonCount}</span>
                  <span>·</span>
                  <span>Draw/Search: {d.consistency.drawAndSearchCount}</span>
                  {d.overlapCount > 0 && (
                    <span
                      className="font-semibold"
                      style={{ color: "var(--warning)" }}
                    >
                      · {d.overlapCount} shared cards
                    </span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
