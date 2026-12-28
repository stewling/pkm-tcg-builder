"use client";

import React, { useMemo, useState } from "react";
import { BarChart3, Plus, Shuffle } from "lucide-react";
import {
  isBasicPokemonSim,
  runOpeningHandMonteCarlo,
  type MonteCarloOpeningStats,
} from "@/lib/deck-simulator";

export interface SimCard {
  cardId: string;
  name: string;
  supertype: string;
  subtypes: string[];
  evolvesFrom?: string | null;
  roleTags?: string[];
  quantity: number;
  thumbUrl: string;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function OpeningHandSim({ cards }: { cards: SimCard[] }) {
  const flatDeck = useMemo(() => {
    const out: SimCard[] = [];
    for (const c of cards) {
      for (let i = 0; i < c.quantity; i++) out.push(c);
    }
    return out;
  }, [cards]);

  const [hand, setHand] = useState<SimCard[]>([]);
  const [prizes, setPrizes] = useState<SimCard[]>([]);
  const [library, setLibrary] = useState<SimCard[]>([]);
  const [mulligans, setMulligans] = useState(0);
  const [simSeed, setSimSeed] = useState(0);

  const monteCarlo: MonteCarloOpeningStats = useMemo(
    () => runOpeningHandMonteCarlo(cards, 1000),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cards, simSeed]
  );

  const dealNewHand = () => {
    if (flatDeck.length < 7) return;
    const shuffled = shuffle(flatDeck);
    const opening = shuffled.slice(0, 7);
    const hasBasic = opening.some(isBasicPokemonSim);
    setHand(opening);
    setPrizes(shuffled.slice(7, 13));
    setLibrary(shuffled.slice(13));
    setMulligans(hasBasic ? 0 : 1);
  };

  const drawOne = () => {
    if (library.length === 0) return;
    setHand((h) => [...h, library[0]]);
    setLibrary((l) => l.slice(1));
  };

  return (
    <div className="card-surface p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold flex items-center gap-1.5">
            <BarChart3 className="w-4 h-4" style={{ color: "var(--accent)" }} />
            <span>Opening Hand, Mulligan &amp; Monte Carlo Simulator</span>
          </h2>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            1,000 simulated games for Turn-1 consistency &amp; prize risk, plus live 7-card opening hands &amp; 6 Prize cards.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSimSeed((s) => s + 1)}
            className="btn-secondary text-xs inline-flex items-center gap-1.5 px-3"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Re-run 1,000 Sims</span>
          </button>
          <button
            type="button"
            onClick={dealNewHand}
            className="btn-primary text-xs inline-flex items-center gap-1.5 px-3"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span>Deal 7 Cards</span>
          </button>
          {hand.length > 0 && library.length > 0 && (
            <button
              type="button"
              onClick={drawOne}
              className="btn-secondary text-xs inline-flex items-center gap-1 px-3"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Draw 1 ({library.length} left)</span>
            </button>
          )}
        </div>
      </div>

      {/* Monte Carlo 1,000-Draw Odds Dashboard */}
      {monteCarlo.iterations > 0 && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
            <div
              className="p-3 rounded-xl"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              <div className="opacity-70 text-[11px]">Playable Opening 7</div>
              <div
                className="font-extrabold text-base mt-0.5"
                style={{
                  color:
                    monteCarlo.basicOpeningPct >= 80
                      ? "var(--success)"
                      : monteCarlo.basicOpeningPct >= 65
                        ? "#f59e0b"
                        : "var(--danger)",
                }}
              >
                {monteCarlo.basicOpeningPct}%
              </div>
              <div className="text-[10px] opacity-70">
                Avg {monteCarlo.avgBasicsInHand} Basics
              </div>
            </div>

            <div
              className="p-3 rounded-xl"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              <div className="opacity-70 text-[11px]">Mulligan Rate</div>
              <div
                className="font-extrabold text-base mt-0.5"
                style={{
                  color:
                    monteCarlo.mulliganPct <= 20
                      ? "var(--success)"
                      : monteCarlo.mulliganPct <= 35
                        ? "#f59e0b"
                        : "var(--danger)",
                }}
              >
                {monteCarlo.mulliganPct}%
              </div>
              <div className="text-[10px] opacity-70">
                {monteCarlo.basicCount} Basics in deck
              </div>
            </div>

            <div
              className="p-3 rounded-xl"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              <div className="opacity-70 text-[11px]">Turn-1 Supporter</div>
              <div className="font-extrabold text-base mt-0.5">
                {monteCarlo.supporterTurn1Pct}%
              </div>
              <div className="text-[10px] opacity-70">
                {monteCarlo.supporterCount} Supporters
              </div>
            </div>

            <div
              className="p-3 rounded-xl"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              <div className="opacity-70 text-[11px]">Turn-1 Ball / Search</div>
              <div className="font-extrabold text-base mt-0.5">
                {monteCarlo.searchTurn1Pct}%
              </div>
              <div className="text-[10px] opacity-70">
                {monteCarlo.searchTrainerCount} search cards
              </div>
            </div>

            <div
              className="p-3 rounded-xl col-span-2 sm:col-span-1"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              <div className="opacity-70 text-[11px]">Turn-1 Energy</div>
              <div className="font-extrabold text-base mt-0.5">
                {monteCarlo.energyTurn1Pct}%
              </div>
              <div className="text-[10px] opacity-70">
                {monteCarlo.energyCount} Energy
              </div>
            </div>
          </div>

          {monteCarlo.keyCardPrizeRisk.length > 0 && (
            <div
              className="p-3 rounded-xl text-xs space-y-1.5"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              <div className="font-semibold opacity-80">
                Low-Copy Prize Risk (All copies stuck in your 6 Prize cards):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {monteCarlo.keyCardPrizeRisk.map((k) => (
                  <span
                    key={k.cardId}
                    className="px-2.5 py-1 rounded-lg border text-[11px]"
                    style={{ backgroundColor: "var(--surface)" }}
                  >
                    <strong>{k.name}</strong> ({k.copies}×):{" "}
                    <span
                      className="font-bold"
                      style={{
                        color: k.allPrizedPct >= 8 ? "#f59e0b" : "var(--text)",
                      }}
                    >
                      {k.allPrizedPct}%
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {hand.length > 0 && (
        <div className="space-y-4 pt-2 border-t">
          {mulligans > 0 ? (
            <div
              className="p-2.5 rounded-xl text-xs font-semibold"
              style={{
                backgroundColor: "rgba(239,68,68,0.15)",
                color: "var(--danger)",
              }}
            >
              Mulligan! No Basic Pokémon in this opening 7 — hit &ldquo;Deal 7 Cards&rdquo; to reshuffle.
            </div>
          ) : (
            <div
              className="p-2.5 rounded-xl text-xs font-semibold"
              style={{
                backgroundColor: "rgba(16,185,129,0.15)",
                color: "var(--success)",
              }}
            >
              Playable Opening Hand ({hand.filter(isBasicPokemonSim).length} Basic Pokémon)
            </div>
          )}

          <div>
            <div className="text-xs font-semibold mb-2 opacity-75">
              Opening Hand ({hand.length})
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
              {hand.map((c, idx) => (
                <div key={`${c.cardId}-${idx}`} className="space-y-1 text-center">
                  <img
                    src={c.thumbUrl}
                    alt={c.name}
                    className="w-full aspect-[245/342] rounded-lg object-cover shadow"
                  />
                  <div className="text-[10px] font-medium truncate">
                    {c.name}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {prizes.length > 0 && (
            <div>
              <div className="text-xs font-semibold mb-2 opacity-75">
                6 Prize Cards (Check what got prized!)
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {prizes.map((p, idx) => (
                  <div
                    key={`${p.cardId}-p-${idx}`}
                    className="space-y-1 text-center"
                  >
                    <img
                      src={p.thumbUrl}
                      alt={p.name}
                      className="w-full aspect-[245/342] rounded-lg object-cover shadow opacity-90"
                    />
                    <div className="text-[10px] font-medium truncate">
                      {p.name}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
