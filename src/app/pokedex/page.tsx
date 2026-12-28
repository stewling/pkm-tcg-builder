"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Award,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Search,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import {
  CardDetailModal,
  type ExplorerCard,
} from "@/components/CardDetailModal";
import { EnergyOrb } from "@/components/EnergyBadge";
import { HoloCard, isCardHolographic } from "@/components/HoloCard";
import { formatGbp } from "@/lib/pricing";
import type { CardAbility, CardAttack, CardPricing } from "@/db/schema";

interface PokedexOwnedCard {
  itemId: string;
  cardId: string;
  cardName: string;
  localId: string;
  setId: string;
  setName: string;
  setSeries: string;
  ptcgoCode: string | null;
  supertype: string;
  subtypes: string[];
  hp: number | null;
  types: string[];
  evolvesFrom: string | null;
  abilities: CardAbility[];
  attacks: CardAttack[];
  retreatCost: number | null;
  regulationMark: string | null;
  rarity: string | null;
  roleTags: string[];
  rulesText: string | null;
  variant: string;
  condition: string;
  isGraded: boolean;
  isFavorite: boolean;
  gradingCompany: string | null;
  gradeValue: string | null;
  quantity: number;
  pricing: CardPricing | null;
  avgGbp: number | null;
  thumbUrl: string;
  highResUrl: string;
}

interface PokedexEntry {
  dexId: number;
  name: string;
  generation: number;
  caught: boolean;
  ownedCardCount: number;
  totalCopies: number;
  artworkUrl: string;
  types: string[];
  cards: PokedexOwnedCard[];
}

interface GenerationStat {
  gen: number;
  name: string;
  region: string;
  startDex: number;
  endDex: number;
  total: number;
  caught: number;
  percent: number;
}

interface PokedexPayload {
  overall: {
    caught: number;
    total: number;
    percent: number;
    totalPokemonCopies: number;
    uniquePokemonCards: number;
  };
  generations: GenerationStat[];
  entries: PokedexEntry[];
}

function padDex(dexId: number): string {
  return `#${String(dexId).padStart(4, "0")}`;
}

export default function PokedexPage() {
  const [data, setData] = useState<PokedexPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedGen, setSelectedGen] = useState<number>(1); // 0 = All National, 1..9 = Generation
  const [statusFilter, setStatusFilter] = useState<"all" | "caught" | "missing">(
    "all"
  );
  const [q, setQ] = useState("");
  const [activeSpecies, setActiveSpecies] = useState<PokedexEntry | null>(null);
  const [catalogMatches, setCatalogMatches] = useState<ExplorerCard[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [inspectCard, setInspectCard] = useState<ExplorerCard | null>(null);

  const loadPokedex = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/pokedex");
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!res.ok) return;
      const json: PokedexPayload = await res.json();
      setData(json);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPokedex();
  }, [loadPokedex]);

  // Keep active species drawer synced after adding a card via CardDetailModal
  useEffect(() => {
    if (!activeSpecies || !data) return;
    const fresh = data.entries.find((e) => e.dexId === activeSpecies.dexId);
    if (fresh) setActiveSpecies(fresh);
  }, [data, activeSpecies]);

  // Lock background page scroll while the Pokédex species modal is open
  useEffect(() => {
    if (!activeSpecies || inspectCard) return;
    const scrollY = window.scrollY;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    const prevBodyPosition = document.body.style.position;
    const prevBodyTop = document.body.style.top;
    const prevBodyWidth = document.body.style.width;

    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActiveSpecies(null);
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      document.body.style.position = prevBodyPosition;
      document.body.style.top = prevBodyTop;
      document.body.style.width = prevBodyWidth;
      window.scrollTo(0, scrollY);
    };
  }, [activeSpecies, inspectCard]);

  // Load UK catalog cards for the currently opened Pokémon species so user can browse/add cards right from Pokédex
  useEffect(() => {
    if (!activeSpecies) {
      setCatalogMatches([]);
      return;
    }
    let cancelled = false;
    setCatalogLoading(true);
    const searchTerm = activeSpecies.name
      .replace(/[♀♂]/g, "")
      .replace(/’/g, "'")
      .trim();

    fetch(
      `/api/cards?q=${encodeURIComponent(searchTerm)}&supertype=Pokemon&limit=12`
    )
      .then((r) => (r.ok ? r.json() : { cards: [] }))
      .then((d) => {
        if (!cancelled) setCatalogMatches(d.cards ?? []);
      })
      .catch(() => {
        if (!cancelled) setCatalogMatches([]);
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeSpecies?.dexId]);

  const visibleEntries = useMemo(() => {
    if (!data) return [];
    const term = q.trim().toLowerCase().replace(/^#/, "");
    return data.entries.filter((e) => {
      if (!term && selectedGen !== 0 && e.generation !== selectedGen) {
        return false;
      }
      if (term && selectedGen !== 0 && e.generation !== selectedGen) {
        // Still filter by generation when one is selected, unless All National is chosen
        return false;
      }
      if (statusFilter === "caught" && !e.caught) return false;
      if (statusFilter === "missing" && e.caught) return false;
      if (term) {
        const numStr = String(e.dexId);
        const padded = String(e.dexId).padStart(4, "0");
        if (
          !e.name.toLowerCase().includes(term) &&
          numStr !== term &&
          !padded.includes(term)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [data, selectedGen, statusFilter, q]);

  const openOwnedCardModal = (c: PokedexOwnedCard) => {
    setInspectCard({
      id: c.cardId,
      setId: c.setId,
      setName: c.setName,
      setSeries: c.setSeries,
      ptcgoCode: c.ptcgoCode,
      localId: c.localId,
      name: c.cardName,
      supertype: c.supertype,
      subtypes: c.subtypes,
      hp: c.hp,
      types: c.types,
      evolvesFrom: c.evolvesFrom,
      abilities: c.abilities,
      attacks: c.attacks,
      retreatCost: c.retreatCost,
      regulationMark: c.regulationMark,
      rarity: c.rarity,
      roleTags: c.roleTags,
      rulesText: c.rulesText,
      thumbUrl: c.thumbUrl,
      highResUrl: c.highResUrl,
      pricing: c.pricing,
      ownedUngraded: c.isGraded ? 0 : c.quantity,
      ownedGraded: c.isGraded ? c.quantity : 0,
    });
  };

  const activeGenInfo =
    selectedGen === 0
      ? null
      : data?.generations.find((g) => g.gen === selectedGen) ?? null;

  return (
    <div className="space-y-5">
      {/* Classic Pokédex Header */}
      <div className="card-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {/* Classic Pokédex LED Lens */}
            <div className="flex items-start gap-2">
              <span
                className="w-11 h-11 rounded-full flex items-center justify-center ring-4 ring-white/80 shadow-lg shrink-0"
                style={{
                  background:
                    "radial-gradient(circle at 35% 30%, #bae6fd, #0ea5e9 55%, #0369a1)",
                }}
              >
                <BookOpen className="w-5 h-5 text-white drop-shadow" />
              </span>
              <div className="flex gap-1 pt-0.5">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 ring-1 ring-white/40" />
                <span className="w-2.5 h-2.5 rounded-full bg-yellow-400 ring-1 ring-white/40" />
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 ring-1 ring-white/40" />
              </div>
            </div>

            <div>
              <h1 className="text-2xl font-bold leading-tight">
                National Pokédex
              </h1>
              <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
                Gotta catch &apos;em all! Tracks every Pokémon species you own a card for across Generations 1–9.
              </p>
            </div>
          </div>

          {data && (
            <div className="text-right">
              <div className="text-2xl font-extrabold leading-tight">
                {data.overall.caught.toLocaleString()}{" "}
                <span className="text-sm font-semibold opacity-65">
                  / {data.overall.total.toLocaleString()}
                </span>
              </div>
              <div
                className="text-xs font-bold"
                style={{ color: "var(--accent)" }}
              >
                {data.overall.percent}% National Dex Caught
              </div>
            </div>
          )}
        </div>

        {/* Overall Progress Bar */}
        {data && (
          <div className="space-y-1.5">
            <div
              className="h-3 rounded-full overflow-hidden"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              <div
                className="h-full rounded-full transition-all progress-glow"
                style={{ width: `${data.overall.percent}%` }}
              />
            </div>
            <div
              className="flex flex-wrap justify-between gap-2 text-[11px]"
              style={{ color: "var(--text-muted)" }}
            >
              <span>
                {data.overall.uniquePokemonCards.toLocaleString()} unique Pokémon cards ({data.overall.totalPokemonCopies.toLocaleString()} total copies in binder)
              </span>
              <span>
                {(data.overall.total - data.overall.caught).toLocaleString()} still to catch
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Generation Breakdown Grid (All National + Gen 1 to Gen 9) */}
      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <button
            type="button"
            onClick={() => setSelectedGen(0)}
            className="card-surface p-3 text-left space-y-1.5 transition-all"
            style={
              selectedGen === 0
                ? {
                    borderColor: "var(--accent)",
                    boxShadow: "0 0 0 2px var(--accent)",
                  }
                : undefined
            }
          >
            <div className="flex items-center justify-between gap-1">
              <span className="font-bold text-xs">All National</span>
              <span
                className="text-[11px] font-extrabold"
                style={{ color: "var(--accent)" }}
              >
                {data.overall.percent}%
              </span>
            </div>
            <div
              className="text-[11px]"
              style={{ color: "var(--text-muted)" }}
            >
              {data.overall.caught}/{data.overall.total} · Gen 1–9
            </div>
            <div
              className="h-1.5 rounded-full overflow-hidden"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              <div
                className="h-full rounded-full progress-glow"
                style={{ width: `${data.overall.percent}%` }}
              />
            </div>
          </button>

          {data.generations.map((g) => {
            const active = selectedGen === g.gen;
            return (
              <button
                key={g.gen}
                type="button"
                onClick={() => setSelectedGen(g.gen)}
                className="card-surface p-3 text-left space-y-1.5 transition-all"
                style={
                  active
                    ? {
                        borderColor: "var(--accent)",
                        boxShadow: "0 0 0 2px var(--accent)",
                      }
                    : undefined
                }
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold text-xs truncate">
                    {g.name} · {g.region}
                  </span>
                  <span
                    className="text-[11px] font-extrabold shrink-0"
                    style={{
                      color:
                        g.percent === 100 ? "var(--success)" : "var(--accent)",
                    }}
                  >
                    {g.percent}%
                  </span>
                </div>
                <div
                  className="text-[11px]"
                  style={{ color: "var(--text-muted)" }}
                >
                  {g.caught}/{g.total} · #{g.startDex}–{g.endDex}
                </div>
                <div
                  className="h-1.5 rounded-full overflow-hidden"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  <div
                    className={`h-full rounded-full ${g.percent === 100 ? "" : "progress-glow"}`}
                    style={{
                      width: `${g.percent}%`,
                      backgroundColor:
                        g.percent === 100 ? "var(--success)" : undefined,
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="card-surface p-3.5 flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 opacity-60 pointer-events-none" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={
              activeGenInfo
                ? `Search ${activeGenInfo.region} (${activeGenInfo.name}) by name or #...`
                : "Search all 1,025 Pokémon by name or # (e.g. Ditto, 0025)..."
            }
            className="input-field pl-10 text-sm"
          />
        </div>

        <div
          className="inline-flex rounded-xl p-1 border self-start sm:self-auto shrink-0"
          style={{ backgroundColor: "var(--surface-2)" }}
        >
          {(
            [
              ["all", "All"],
              ["caught", "Caught"],
              ["missing", "Missing"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold"
              style={{
                backgroundColor:
                  statusFilter === key ? "var(--accent)" : "transparent",
                color:
                  statusFilter === key ? "var(--accent-fg)" : "var(--text)",
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Selected Generation Heading */}
      {activeGenInfo && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h2 className="text-base font-bold">
            {activeGenInfo.name} — {activeGenInfo.region} Pokédex (
            {padDex(activeGenInfo.startDex)} – {padDex(activeGenInfo.endDex)})
          </h2>
          <span
            className="text-xs font-semibold"
            style={{ color: "var(--text-muted)" }}
          >
            {activeGenInfo.caught} of {activeGenInfo.total} caught ({activeGenInfo.percent}%) · Showing {visibleEntries.length}
          </span>
        </div>
      )}

      {/* Pokédex Grid */}
      {loading ? (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5">
          {Array.from({ length: 18 }).map((_, i) => (
            <div
              key={i}
              className="aspect-square rounded-xl animate-pulse"
              style={{ backgroundColor: "var(--surface-2)" }}
            />
          ))}
        </div>
      ) : visibleEntries.length === 0 ? (
        <div className="card-surface p-8 text-center space-y-2">
          <p className="font-semibold">No Pokémon match your filter</p>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Try switching to &ldquo;All National&rdquo; or clearing the search box.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5">
          {visibleEntries.map((entry) => (
            <button
              key={entry.dexId}
              type="button"
              onClick={() => setActiveSpecies(entry)}
              className="card-surface card-interactive p-2 text-left flex flex-col gap-1.5 relative overflow-hidden"
              style={
                entry.caught
                  ? {
                      borderColor: "#10b981",
                      boxShadow: "0 0 0 1px rgba(16, 185, 129, 0.45)",
                    }
                  : undefined
              }
            >
              <div
                className="relative w-full aspect-square rounded-lg overflow-hidden flex items-center justify-center p-2"
                style={{
                  background: entry.caught
                    ? "radial-gradient(circle at 50% 45%, rgba(16, 185, 129, 0.18), rgba(0, 0, 0, 0.28) 75%)"
                    : "radial-gradient(circle at 50% 45%, rgba(255, 255, 255, 0.04), rgba(0, 0, 0, 0.34) 75%)",
                }}
              >
                <img
                  src={entry.artworkUrl}
                  alt={entry.name}
                  loading="lazy"
                  className={`w-full h-full object-contain drop-shadow-md transition-all ${
                    entry.caught
                      ? ""
                      : "grayscale opacity-35 brightness-75"
                  }`}
                />

                {/* Dex Number Pill */}
                <span
                  className="absolute top-1 left-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold shadow"
                  style={{
                    backgroundColor: "rgba(15, 23, 42, 0.84)",
                    color: "#f8fafc",
                  }}
                >
                  {padDex(entry.dexId)}
                </span>

                {/* Caught Card Count Badge */}
                {entry.caught && (
                  <span
                    className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-full text-[10px] font-extrabold inline-flex items-center gap-0.5 shadow-md ring-1 ring-white/80"
                    style={{
                      backgroundColor: "#10b981",
                      color: "#022c22",
                    }}
                  >
                    <CheckCircle2 className="w-2.5 h-2.5" />
                    <span>{entry.ownedCardCount}</span>
                  </span>
                )}
              </div>

              <div className="px-0.5 flex items-center justify-between gap-1">
                <span
                  className={`font-bold text-xs truncate ${
                    entry.caught ? "" : "opacity-65"
                  }`}
                >
                  {entry.name}
                </span>
                {entry.types.length > 0 && (
                  <EnergyOrb type={entry.types[0]} size="xs" />
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Pokédex Species Detail Modal */}
      {activeSpecies && (
        <div
          className="fixed inset-0 z-40 flex items-end md:items-center justify-center bg-black/75 p-0 md:p-4 overscroll-none"
          onClick={() => setActiveSpecies(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-3xl md:rounded-2xl border p-5 space-y-5"
            style={{ backgroundColor: "var(--surface)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl p-1.5 border flex items-center justify-center shrink-0"
                  style={{
                    background: activeSpecies.caught
                      ? "radial-gradient(circle at 50% 45%, rgba(16, 185, 129, 0.2), var(--surface-2))"
                      : "var(--surface-2)",
                  }}
                >
                  <img
                    src={activeSpecies.artworkUrl}
                    alt={activeSpecies.name}
                    className={`w-full h-full object-contain drop-shadow ${
                      activeSpecies.caught ? "" : "grayscale opacity-50"
                    }`}
                  />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="text-xs font-mono font-bold px-2 py-0.5 rounded-full"
                      style={{
                        backgroundColor: "var(--surface-2)",
                        color: "var(--text-muted)",
                      }}
                    >
                      {padDex(activeSpecies.dexId)}
                    </span>
                    <span
                      className="text-xs font-bold px-2.5 py-0.5 rounded-full"
                      style={{
                        backgroundColor: activeSpecies.caught
                          ? "rgba(16, 185, 129, 0.18)"
                          : "var(--surface-2)",
                        color: activeSpecies.caught
                          ? "var(--success)"
                          : "var(--text-muted)",
                      }}
                    >
                      {activeSpecies.caught
                        ? `Caught · ${activeSpecies.ownedCardCount} unique (${activeSpecies.totalCopies} copies)`
                        : "Not Caught Yet"}
                    </span>
                    <span
                      className="text-xs"
                      style={{ color: "var(--text-muted)" }}
                    >
                      Gen {activeSpecies.generation}
                    </span>
                  </div>
                  <h2 className="text-2xl font-bold mt-1">
                    {activeSpecies.name}
                  </h2>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveSpecies(null)}
                className="p-2 rounded-xl"
                style={{ backgroundColor: "var(--surface-2)" }}
                aria-label="Close Pokédex entry"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Section 1: Cards You Own For This Pokémon */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold flex items-center gap-1.5">
                  <Sparkles
                    className="w-4 h-4"
                    style={{ color: "var(--accent)" }}
                  />
                  <span>
                    Your {activeSpecies.name} Cards ({activeSpecies.cards.length})
                  </span>
                </h3>
              </div>

              {activeSpecies.cards.length === 0 ? (
                <div
                  className="p-4 rounded-xl border text-xs text-center"
                  style={{
                    backgroundColor: "var(--surface-2)",
                    color: "var(--text-muted)",
                  }}
                >
                  You don&apos;t have any <strong>{activeSpecies.name}</strong> cards in your binder yet. Pick one from the UK catalog below to mark owned or add to your Wishlist!
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                  {activeSpecies.cards.map((c) => (
                    <button
                      key={c.itemId}
                      type="button"
                      onClick={() => openOwnedCardModal(c)}
                      className="rounded-xl border p-2 text-left flex flex-col gap-1.5 hover:scale-[1.01] transition-transform"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <HoloCard
                        src={c.thumbUrl}
                        alt={c.cardName}
                        holo={isCardHolographic({
                          variant: c.variant,
                          rarity: c.rarity,
                          name: c.cardName,
                          subtypes: c.subtypes,
                        })}
                        tiltMax={8}
                        className="w-full aspect-[245/342] rounded-lg"
                      >
                        <span
                          className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-extrabold shadow"
                          style={{
                            backgroundColor: "rgba(15, 23, 42, 0.85)",
                            color: "#ffffff",
                          }}
                        >
                          ×{c.quantity}
                        </span>
                        {c.isFavorite && (
                          <span
                            className="absolute top-1.5 left-1.5 p-1 rounded-full bg-black/60"
                            style={{ color: "#facc15" }}
                          >
                            <Star className="w-3 h-3" fill="currentColor" />
                          </span>
                        )}
                        {c.isGraded && (
                          <span
                            className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold inline-flex items-center gap-0.5"
                            style={{
                              backgroundColor: "#f59e0b",
                              color: "#1c1917",
                            }}
                          >
                            <Award className="w-2.5 h-2.5" />
                            {c.gradingCompany} {c.gradeValue}
                          </span>
                        )}
                      </HoloCard>
                      <div className="px-0.5">
                        <div className="font-bold text-xs truncate">
                          {c.cardName}
                        </div>
                        <div
                          className="text-[10px] truncate"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {c.setName} · #{c.localId}
                        </div>
                        <div className="flex items-center justify-between text-[10px] mt-0.5">
                          <span className="capitalize opacity-75">
                            {c.variant} · {c.condition}
                          </span>
                          {c.avgGbp !== null && (
                            <span
                              className="font-bold"
                              style={{ color: "var(--success)" }}
                            >
                              {formatGbp(c.avgGbp)}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Section 2: Available UK Cards in Catalog */}
            <div className="space-y-2.5 pt-3 border-t">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold">
                  UK Cards Featuring {activeSpecies.name}
                </h3>
                <Link
                  href={`/cards?q=${encodeURIComponent(
                    activeSpecies.name.replace(/[♀♂]/g, "").replace(/’/g, "'")
                  )}`}
                  className="text-xs font-semibold inline-flex items-center gap-1 underline"
                  style={{ color: "var(--accent)" }}
                >
                  <span>See All in UK Card Explorer</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>

              {catalogLoading ? (
                <div className="text-xs opacity-70 py-4 text-center">
                  Loading UK catalog cards...
                </div>
              ) : catalogMatches.length === 0 ? (
                <div
                  className="text-xs py-3 text-center"
                  style={{ color: "var(--text-muted)" }}
                >
                  No UK cards found in local catalog yet for {activeSpecies.name}.
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
                  {catalogMatches.map((card) => (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => setInspectCard(card)}
                      className="rounded-xl border p-1.5 text-left flex flex-col gap-1 hover:scale-[1.02] transition-transform"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <div className="relative w-full aspect-[245/342] rounded-md overflow-hidden bg-black/20">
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
                            className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold"
                            style={{
                              backgroundColor: "#10b981",
                              color: "#022c22",
                            }}
                          >
                            Owned
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-semibold truncate">
                        {card.name}
                      </div>
                      <div
                        className="text-[9px] truncate"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {card.setName}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {inspectCard && (
        <CardDetailModal
          card={inspectCard}
          onClose={() => setInspectCard(null)}
          onUpdated={loadPokedex}
        />
      )}
    </div>
  );
}
