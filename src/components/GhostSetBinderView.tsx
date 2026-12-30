"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Ghost, Plus } from "lucide-react";
import type { ExplorerCard } from "./CardDetailModal";
import { HoloCard, isCardHolographic } from "./HoloCard";
import { formatGbp } from "@/lib/pricing";

export function GhostSetBinderView({
  setId,
  setName,
  ownedCardIds,
  ownedQtyMap,
  onInspectCard,
}: {
  setId: string;
  setName: string;
  ownedCardIds: Set<string>;
  ownedQtyMap: Map<string, number>;
  onInspectCard: (card: ExplorerCard) => void;
}) {
  const [setCards, setSetCards] = useState<ExplorerCard[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(
      `/api/cards?setId=${encodeURIComponent(setId)}&showAll=true&sort=set_order`
    )
      .then((r) => (r.ok ? r.json() : { cards: [] }))
      .then((d) => {
        if (active) setSetCards(d.cards ?? []);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [setId]);

  const pages = useMemo(() => {
    const out: ExplorerCard[][] = [];
    for (let i = 0; i < setCards.length; i += 9) {
      out.push(setCards.slice(i, i + 9));
    }
    return out;
  }, [setCards]);

  const ownedInSet = useMemo(
    () => setCards.filter((c) => ownedCardIds.has(c.id)).length,
    [setCards, ownedCardIds]
  );

  if (loading) {
    return (
      <div className="card-surface p-6 text-center text-xs opacity-70">
        Loading {setName} master binder slots...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="card-surface p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-bold">
          <Ghost className="w-4 h-4" style={{ color: "var(--accent)" }} />
          <span>
            {setName} — Master 9-Pocket View ({ownedInSet} / {setCards.length} slots filled)
          </span>
        </div>
        <span className="text-[11px] opacity-70">
          Tap any greyed-out ghost slot to mark owned or add to Wishlist
        </span>
      </div>

      {pages.map((pageCards, pageIdx) => (
        <div
          key={`ghost-page-${pageIdx}`}
          className="binder-sheet p-2.5 sm:p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide opacity-70 px-1">
            <span>
              {setName} · Page {pageIdx + 1} of {pages.length}
            </span>
            <span>
              Slots {pageIdx * 9 + 1}–{pageIdx * 9 + pageCards.length}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {pageCards.map((card) => {
              const isOwned = ownedCardIds.has(card.id);
              const qty = ownedQtyMap.get(card.id) ?? 0;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onInspectCard(card)}
                  className={`binder-pocket p-1.5 sm:p-2 flex flex-col gap-1 text-left transition-all hover:scale-[1.01] ${
                    isOwned ? "" : "border border-dashed opacity-70 hover:opacity-100"
                  }`}
                >
                  <div className="relative w-full">
                    {isOwned ? (
                      <HoloCard
                        src={card.thumbUrl}
                        alt={card.name}
                        holo={isCardHolographic({
                          rarity: card.rarity,
                          name: card.name,
                          subtypes: card.subtypes,
                        })}
                        tiltMax={7}
                        className="w-full aspect-[245/342] rounded-lg"
                      >
                        <span
                          className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-extrabold shadow ring-1 ring-white/40"
                          style={{
                            backgroundColor: "rgba(15, 23, 42, 0.86)",
                            color: "#ffffff",
                          }}
                        >
                          ×{qty}
                        </span>
                      </HoloCard>
                    ) : (
                      <div className="relative w-full aspect-[245/342] rounded-lg overflow-hidden bg-black/30">
                        <img
                          src={card.thumbUrl || "/card-placeholder.svg"}
                          alt={card.name}
                          loading="lazy"
                          className="w-full h-full object-cover grayscale opacity-35"
                        />
                        <div className="absolute inset-0 flex flex-col items-center justify-center p-1 text-center bg-black/25">
                          <span className="px-2 py-0.5 rounded-full bg-black/75 text-white text-[9px] sm:text-[10px] font-bold inline-flex items-center gap-0.5">
                            <Plus className="w-2.5 h-2.5" />
                            Missing
                          </span>
                          <span className="text-[10px] font-extrabold text-white/90 mt-1 drop-shadow">
                            #{card.localId}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="px-0.5 min-w-0">
                    <div className="text-[10px] sm:text-xs font-bold truncate">
                      {card.name}
                    </div>
                    <div
                      className="text-[9px] sm:text-[10px] truncate flex items-center gap-1"
                      style={{ color: "var(--text-muted)" }}
                    >
                      <span>#{card.localId}</span>
                      {card.pricing?.avgGbp !== null &&
                        card.pricing?.avgGbp !== undefined && (
                          <span className="font-semibold">
                            · {formatGbp(card.pricing.avgGbp)}
                          </span>
                        )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
