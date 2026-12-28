"use client";

import React, { useMemo, useState } from "react";
import { Shuffle, Plus } from "lucide-react";

export interface SimCard {
  cardId: string;
  name: string;
  supertype: string;
  subtypes: string[];
  evolvesFrom?: string | null;
  quantity: number;
  thumbUrl: string;
}

function isBasic(c: SimCard): boolean {
  if (c.supertype.toLowerCase() !== "pokemon") return false;
  const subs = c.subtypes.map((s) => s.toLowerCase());
  if (subs.includes("basic")) return true;
  return !c.evolvesFrom && !subs.includes("stage 1") && !subs.includes("stage 2");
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

  const dealNewHand = () => {
    if (flatDeck.length < 7) return;
    const shuffled = shuffle(flatDeck);
    const opening = shuffled.slice(0, 7);
    const hasBasic = opening.some(isBasic);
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
          <h2 className="text-base font-bold">Opening Hand &amp; Mulligan Simulator</h2>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Test 7-card opening hands, check mulligans, and peek at your 6 Prize cards.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={dealNewHand}
            className="btn-primary text-xs inline-flex items-center gap-1.5 px-3"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span>Deal 7 Cards</span>
          </button>
          {hand.length > 0 && library.length > 0 && (
            <button
              onClick={drawOne}
              className="btn-secondary text-xs inline-flex items-center gap-1 px-3"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Draw 1 ({library.length} left)</span>
            </button>
          )}
        </div>
      </div>

      {hand.length > 0 && (
        <div className="space-y-4">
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
              Playable Opening Hand ({hand.filter(isBasic).length} Basic Pokémon)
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
              <div className="text-xs font-semibold mb-1.5 opacity-75">
                6 Prize Cards (Check what got prized!)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {prizes.map((p, idx) => (
                  <span
                    key={`${p.cardId}-p-${idx}`}
                    className="text-xs px-2.5 py-1 rounded-lg border"
                    style={{ backgroundColor: "var(--surface-2)" }}
                  >
                    {p.name}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
