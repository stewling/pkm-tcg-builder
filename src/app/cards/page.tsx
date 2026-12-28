"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Award, Heart, Search } from "lucide-react";
import {
  CardDetailModal,
  type ExplorerCard,
} from "@/components/CardDetailModal";

interface SetOption {
  id: string;
  name: string;
  series: string;
  ptcgoCode: string;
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
  "Fairy",
];

export default function CardsExplorerPage() {
  const [query, setQuery] = useState("");
  const [setId, setSetId] = useState("");
  const [supertype, setSupertype] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [page, setPage] = useState(1);
  const [sets, setSets] = useState<SetOption[]>([]);
  const [cards, setCards] = useState<ExplorerCard[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [selectedCard, setSelectedCard] = useState<ExplorerCard | null>(null);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const initialQ = sp.get("q");
    const initialSet = sp.get("setId");
    if (initialQ) setQuery(initialQ);
    if (initialSet) setSetId(initialSet);

    fetch("/api/cards/sets")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.sets && setSets(d.sets))
      .catch(() => {});
  }, []);

  const loadCards = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "24",
      });
      if (query.trim()) params.set("q", query.trim());
      if (setId) params.set("setId", setId);
      if (supertype) params.set("supertype", supertype);
      if (typeFilter) params.set("type", typeFilter);

      const res = await fetch(`/api/cards?${params.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      setCards(data.cards ?? []);
      setTotal(data.pagination?.total ?? 0);
      setTotalPages(data.pagination?.totalPages ?? 1);
    } finally {
      setLoading(false);
    }
  }, [page, query, setId, supertype, typeFilter]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadCards();
    }, 200);
    return () => clearTimeout(t);
  }, [loadCards]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">UK Card Explorer</h1>
        <p className="text-sm" style={{ color: "var(--text-muted)" }}>
          Search by Pokémon name, move text, or shorthand like{" "}
          <code className="px-1.5 py-0.5 rounded bg-black/20 text-xs">
            SVI 125
          </code>{" "}
          or{" "}
          <code className="px-1.5 py-0.5 rounded bg-black/20 text-xs">
            125/197
          </code>
          .
        </p>
      </div>

      {/* Filters */}
      <div className="card-surface p-3.5 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 opacity-60" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search Charizard ex, SVI 125, Rare Candy, poison..."
            className="input-field pl-10"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select
            value={setId}
            onChange={(e) => {
              setSetId(e.target.value);
              setPage(1);
            }}
            className="input-field text-sm"
          >
            <option value="">All UK Sets ({sets.length})</option>
            {sets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} {s.ptcgoCode ? `(${s.ptcgoCode})` : ""}
              </option>
            ))}
          </select>

          <select
            value={supertype}
            onChange={(e) => {
              setSupertype(e.target.value);
              setPage(1);
            }}
            className="input-field text-sm"
          >
            <option value="">All Supertypes</option>
            <option value="Pokemon">Pokémon</option>
            <option value="Trainer">Trainer</option>
            <option value="Energy">Energy</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="input-field text-sm"
          >
            {TYPES.map((t) => (
              <option key={t || "all"} value={t}>
                {t || "All Energy Types"}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div
        className="text-xs flex items-center justify-between"
        style={{ color: "var(--text-muted)" }}
      >
        <span>{total.toLocaleString()} cards matched</span>
        {totalPages > 1 && (
          <span>
            Page {page} of {totalPages}
          </span>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="aspect-[245/342] rounded-xl animate-pulse"
              style={{ backgroundColor: "var(--surface-2)" }}
            />
          ))}
        </div>
      ) : cards.length === 0 ? (
        <div className="card-surface p-8 text-center space-y-2">
          <p className="font-semibold">No cards found</p>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Try another name/number, or wait for the weekly sync worker to finish initial UK catalog population.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {cards.map((card) => (
            <button
              key={card.id}
              onClick={() => setSelectedCard(card)}
              className="card-surface p-2 text-left flex flex-col gap-2 hover:scale-[1.01] transition-transform relative"
            >
              <div className="relative w-full aspect-[245/342] rounded-lg overflow-hidden bg-black/20">
                <img
                  src={card.thumbUrl}
                  alt={card.name}
                  loading="lazy"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src =
                      "/card-placeholder.svg";
                  }}
                  className="w-full h-full object-cover"
                />
                {(card.ownedUngraded ?? 0) > 0 && (
                  <span
                    className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-full text-[11px] font-bold shadow"
                    style={{
                      backgroundColor: "var(--success)",
                      color: "#052e16",
                    }}
                  >
                    {card.ownedUngraded}× Owned
                  </span>
                )}
                {(card.ownedGraded ?? 0) > 0 && (
                  <span
                    className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-0.5 shadow"
                    style={{
                      backgroundColor: "var(--warning)",
                      color: "#1c1917",
                    }}
                  >
                    <Award className="w-3 h-3" />
                    {card.ownedGraded} Graded
                  </span>
                )}
                {card.inWishlist && (
                  <span
                    className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/60"
                    style={{ color: "var(--danger)" }}
                  >
                    <Heart className="w-3.5 h-3.5" fill="currentColor" />
                  </span>
                )}
              </div>

              <div className="px-0.5">
                <div className="font-semibold text-xs sm:text-sm truncate">
                  {card.name}
                </div>
                <div
                  className="text-[11px] truncate"
                  style={{ color: "var(--text-muted)" }}
                >
                  {card.setName} · #{card.localId}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="btn-secondary text-sm disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-xs font-medium">
            {page} / {totalPages}
          </span>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="btn-secondary text-sm disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}

      {selectedCard && (
        <CardDetailModal
          card={selectedCard}
          onClose={() => setSelectedCard(null)}
          onUpdated={loadCards}
        />
      )}
    </div>
  );
}
