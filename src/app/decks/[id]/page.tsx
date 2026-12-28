"use client";

import React, { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  Check,
  CheckCircle2,
  Copy,
  Heart,
  LayoutGrid,
  LayoutList,
  Minus,
  Plus,
  Printer,
  Search,
  Share2,
  Trash2,
} from "lucide-react";
import { OverlapWarningBanner } from "@/components/OverlapWarningBanner";
import { PlayGuidePanel } from "@/components/PlayGuidePanel";
import { OpeningHandSim } from "@/components/OpeningHandSim";
import { UkSinglesLinks } from "@/components/UkSinglesLinks";
import {
  CardDetailModal,
  type ExplorerCard,
} from "@/components/CardDetailModal";
import { EnergyOrb } from "@/components/EnergyBadge";
import { HoloCard, isCardHolographic } from "@/components/HoloCard";
import { formatGbp, type ValuationSummary } from "@/lib/pricing";
import type {
  CardAbility,
  CardAttack,
  CardPriceRange,
  CardPricing,
  DeckPlayGuide,
} from "@/db/schema";
import type {
  CardOverlapAlert,
  DeckConsistencyStats,
  DeckPlayabilityReport,
  DeckValidationResult,
} from "@/lib/tcg-rules";

interface DeckCardRow {
  cardId: string;
  quantity: number;
  isMissingSuggestion: boolean;
  roleLabel: string;
  name: string;
  localId: string;
  setId: string;
  setName: string;
  setSeries?: string;
  ptcgoCode: string | null;
  supertype: string;
  subtypes: string[];
  types?: string[];
  hp?: number | null;
  evolvesFrom?: string | null;
  abilities?: CardAbility[];
  attacks?: CardAttack[];
  regulationMark?: string | null;
  roleTags?: string[];
  rulesText?: string | null;
  thumbUrl: string;
  highResUrl?: string;
  pricing?: CardPricing | null;
  unitPrice?: CardPriceRange | null;
  lineAvgGbp?: number | null;
  missingAvgGbp?: number | null;
  ownedUngraded: number;
  missingQty: number;
  gradedOnlyNotice: string | null;
}

interface DeckDetailPayload {
  deck: {
    id: string;
    name: string;
    format: string;
    status: "active" | "saved_for_later";
    ownershipMode: string;
    strategyPrompt: string;
    playGuide: DeckPlayGuide | null;
    wins: number;
    losses: number;
    matchNotes: string;
    isPublicShare: boolean;
    shareSlug: string | null;
  };
  cards: DeckCardRow[];
  validation: DeckValidationResult;
  consistency: DeckConsistencyStats;
  playability: DeckPlayabilityReport;
  overlapAlerts: CardOverlapAlert[];
  deckValuation?: ValuationSummary;
  missingValuation?: ValuationSummary;
  ptcglExport: string;
}

export default function DeckDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const [data, setData] = useState<DeckDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState("");
  const [copiedPtcgl, setCopiedPtcgl] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [tipsLoading, setTipsLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [deckViewMode, setDeckViewMode] = useState<"list" | "spread">("list");
  const [inspectCard, setInspectCard] = useState<ExplorerCard | null>(null);

  const openInspectModal = (c: DeckCardRow) => {
    setInspectCard({
      id: c.cardId,
      setId: c.setId,
      setName: c.setName,
      setSeries: c.setSeries ?? "",
      ptcgoCode: c.ptcgoCode,
      localId: c.localId,
      name: c.name,
      supertype: c.supertype,
      subtypes: c.subtypes ?? [],
      hp: c.hp ?? null,
      types: c.types ?? [],
      evolvesFrom: c.evolvesFrom ?? null,
      abilities: c.abilities ?? [],
      attacks: c.attacks ?? [],
      retreatCost: null,
      regulationMark: c.regulationMark ?? null,
      rarity: null,
      roleTags: c.roleTags ?? [],
      rulesText: c.rulesText ?? null,
      thumbUrl: c.thumbUrl,
      highResUrl: c.highResUrl || c.thumbUrl,
      pricing: c.pricing ?? null,
      ownedUngraded: c.ownedUngraded,
    });
  };

  // Quick add card search
  const [searchQ, setSearchQ] = useState("");
  const [searchResults, setSearchResults] = useState<
    Array<{ id: string; name: string; setName: string; localId: string; thumbUrl: string }>
  >([]);

  const loadDeck = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/decks/${encodeURIComponent(id)}`);
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!res.ok) return;
      const json: DeckDetailPayload = await res.json();
      setData(json);
      setNotes(json.deck.matchNotes ?? "");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadDeck();
  }, [loadDeck]);

  useEffect(() => {
    if (searchQ.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    const t = setTimeout(async () => {
      const res = await fetch(
        `/api/cards?q=${encodeURIComponent(searchQ.trim())}&limit=8`
      );
      if (res.ok) {
        const d = await res.json();
        setSearchResults(d.cards ?? []);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [searchQ]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  const patchDeck = async (payload: Record<string, unknown>) => {
    await fetch(`/api/decks/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    await loadDeck();
  };

  const updateCardQty = async (cardId: string, delta: number) => {
    if (!data) return;
    const nextCards = data.cards
      .map((c) => ({
        cardId: c.cardId,
        quantity: c.cardId === cardId ? c.quantity + delta : c.quantity,
        isMissingSuggestion: c.isMissingSuggestion,
        roleLabel: c.roleLabel,
      }))
      .filter((c) => c.quantity > 0);
    await patchDeck({ cards: nextCards });
  };

  const addCardToDeck = async (cardId: string) => {
    if (!data) return;
    const existing = data.cards.find((c) => c.cardId === cardId);
    const nextCards = existing
      ? data.cards.map((c) => ({
          cardId: c.cardId,
          quantity: c.cardId === cardId ? c.quantity + 1 : c.quantity,
          isMissingSuggestion: c.isMissingSuggestion,
          roleLabel: c.roleLabel,
        }))
      : [
          ...data.cards.map((c) => ({
            cardId: c.cardId,
            quantity: c.quantity,
            isMissingSuggestion: c.isMissingSuggestion,
            roleLabel: c.roleLabel,
          })),
          { cardId, quantity: 1, isMissingSuggestion: false, roleLabel: "" },
        ];
    await patchDeck({ cards: nextCards });
    setSearchQ("");
    setSearchResults([]);
  };

  const addMissingToWishlist = async () => {
    if (!data) return;
    const missing = data.cards.filter((c) => c.missingQty > 0);
    if (missing.length === 0) return;
    const res = await fetch("/api/wishlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: missing.map((m) => ({
          cardId: m.cardId,
          desiredVariant: "any",
          desiredQuantity: m.missingQty,
          priority: "high",
          notes: `Needed for ${data.deck.name}`,
        })),
      }),
    });
    if (res.ok) {
      showToast(`Added ${missing.length} missing cards to your Wishlist!`);
    }
  };

  const generateTips = async () => {
    setTipsLoading(true);
    try {
      await fetch(`/api/decks/${encodeURIComponent(id)}/tips`, {
        method: "POST",
      });
      await loadDeck();
    } finally {
      setTipsLoading(false);
    }
  };

  const deleteDeck = async () => {
    await fetch(`/api/decks/${encodeURIComponent(id)}`, { method: "DELETE" });
    router.push("/decks");
  };

  if (loading || !data) {
    return (
      <div className="py-12 text-center text-sm opacity-70">
        Loading deck...
      </div>
    );
  }

  const {
    deck,
    cards,
    validation,
    consistency,
    playability,
    overlapAlerts,
    deckValuation,
    missingValuation,
    ptcglExport,
  } = data;
  const missingCards = cards.filter((c) => c.missingQty > 0);
  const grouped = {
    Pokemon: cards.filter((c) => c.supertype.toLowerCase() === "pokemon"),
    Trainer: cards.filter((c) => c.supertype.toLowerCase() === "trainer"),
    Energy: cards.filter((c) => c.supertype.toLowerCase() === "energy"),
  };

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/decks"
          className="btn-secondary text-xs inline-flex items-center gap-1.5 px-3"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>All Decks</span>
        </Link>

        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() =>
              patchDeck({
                status:
                  deck.status === "active" ? "saved_for_later" : "active",
              })
            }
            className="btn-secondary text-xs inline-flex items-center gap-1.5 px-3"
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>
              {deck.status === "active"
                ? "Move to Saved for Later"
                : "Activate Deck"}
            </span>
          </button>

          <Link
            href={`/decks/${deck.id}/proxies`}
            className="btn-secondary text-xs inline-flex items-center gap-1.5 px-3"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print A4 Proxies</span>
          </Link>

          <button
            onClick={() => {
              navigator.clipboard.writeText(ptcglExport);
              setCopiedPtcgl(true);
              setTimeout(() => setCopiedPtcgl(false), 1800);
            }}
            className="btn-secondary text-xs inline-flex items-center gap-1.5 px-3"
          >
            {copiedPtcgl ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copiedPtcgl ? "Copied PTCGL" : "Copy PTCGL"}</span>
          </button>

          <button
            onClick={async () => {
              if (!deck.isPublicShare) {
                await patchDeck({ isPublicShare: true });
              }
              if (deck.shareSlug) {
                const url = `${window.location.origin}/share/${deck.shareSlug}`;
                navigator.clipboard.writeText(url);
                setCopiedShare(true);
                setTimeout(() => setCopiedShare(false), 2000);
              }
            }}
            className="btn-secondary text-xs inline-flex items-center gap-1.5 px-3"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>
              {copiedShare
                ? "Share Link Copied!"
                : deck.isPublicShare
                  ? "Copy Share Link"
                  : "Share Deck"}
            </span>
          </button>

          <button
            onClick={deleteDeck}
            className="btn-secondary text-xs px-3"
            style={{ color: "var(--danger)" }}
            aria-label="Delete deck"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {toast && (
        <div
          className="card-surface p-3 text-xs font-semibold"
          style={{ color: "var(--success)" }}
        >
          {toast}
        </div>
      )}

      {/* Deck Title + Legality Badge */}
      <div className="card-surface p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold">{deck.name}</h1>
            <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
              Format: <strong className="uppercase">{deck.format}</strong> · Status:{" "}
              <strong>
                {deck.status === "active" ? "Active Deck" : "Saved for Later"}
              </strong>
              {deck.strategyPrompt ? ` · ${deck.strategyPrompt}` : ""}
            </p>
          </div>
          <span
            className="text-xs font-bold px-3 py-1 rounded-full inline-flex items-center gap-1"
            style={{
              backgroundColor: validation.valid
                ? "rgba(16,185,129,0.2)"
                : "rgba(239,68,68,0.2)",
              color: validation.valid ? "var(--success)" : "var(--danger)",
            }}
          >
            {validation.valid ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" /> Legal 60-Card Deck
              </>
            ) : (
              <>
                <AlertCircle className="w-3.5 h-3.5" /> {validation.totalCards}/60
                ({validation.errors.length} rule issues)
              </>
            )}
          </span>
        </div>

        {/* Consistency Snapshot */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 text-center">
          <div
            className="p-2.5 rounded-xl"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <div className="text-[11px] opacity-70">Mulligan Chance</div>
            <div className="text-base font-bold">
              {consistency.mulliganChancePercent}%
            </div>
          </div>
          <div
            className="p-2.5 rounded-xl"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <div className="text-[11px] opacity-70">Basic Pokémon</div>
            <div className="text-base font-bold">
              {consistency.basicPokemonCount}
            </div>
          </div>
          <div
            className="p-2.5 rounded-xl"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <div className="text-[11px] opacity-70">Draw &amp; Search</div>
            <div className="text-base font-bold">
              {consistency.drawAndSearchCount}
            </div>
          </div>
          <div
            className="p-2.5 rounded-xl"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <div className="text-[11px] opacity-70">Avg Attack Cost</div>
            <div className="text-base font-bold">
              {consistency.averageAttackEnergyCost} Energy
            </div>
          </div>
          <div
            className="p-2.5 rounded-xl col-span-2 sm:col-span-1"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <div className="text-[11px] opacity-70">P / T / E Split</div>
            <div className="text-base font-bold">
              {consistency.pokemonCount}/{consistency.trainerCount}/
              {consistency.energyCount}
            </div>
          </div>
        </div>

        {/* Deck Valuation Strip (Full Deck Value + Cost to Buy Missing Cards) */}
        {deckValuation && deckValuation.pricedCopies > 0 && (
          <div
            className="rounded-xl p-3 border flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{
              backgroundColor: "var(--surface-2)",
              borderColor: "color-mix(in srgb, var(--success) 40%, var(--border))",
            }}
          >
            <div className="space-y-0.5">
              <div className="font-bold">
                Est. Deck Value:{" "}
                <span style={{ color: "var(--success)" }}>
                  {formatGbp(deckValuation.avgGbp)}
                </span>{" "}
                <span className="font-normal opacity-75">
                  (Min {formatGbp(deckValuation.lowGbp)} – Max{" "}
                  {formatGbp(deckValuation.highGbp)})
                </span>
              </div>
              <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                {deckValuation.pricedCopies}/{deckValuation.totalCopies} deck cards priced in UK GBP
              </div>
            </div>

            {missingCards.length > 0 &&
            missingValuation &&
            missingValuation.pricedCopies > 0 ? (
              <div className="text-right">
                <div className="text-[10px] uppercase font-semibold opacity-70">
                  Cost to Complete
                </div>
                <div
                  className="text-base font-extrabold"
                  style={{ color: "var(--warning)" }}
                >
                  ~{formatGbp(missingValuation.avgGbp)}
                </div>
              </div>
            ) : missingCards.length === 0 ? (
              <span
                className="px-2.5 py-1 rounded-full font-bold text-[11px]"
                style={{
                  backgroundColor: "rgba(16, 185, 129, 0.16)",
                  color: "var(--success)",
                }}
              >
                All Cards Owned (£0.00 needed)
              </span>
            ) : null}
          </div>
        )}

        {/* Playability Warning Banner (Legal != Playable!) */}
        {playability && playability.issues.length > 0 && (
          <div
            className="rounded-xl border p-3.5 space-y-1.5 text-xs"
            style={{
              backgroundColor:
                playability.status === "unplayable"
                  ? "rgba(239,68,68,0.12)"
                  : "rgba(245,158,11,0.12)",
              borderColor:
                playability.status === "unplayable"
                  ? "var(--danger)"
                  : "var(--warning)",
            }}
          >
            <div
              className="font-bold flex items-center justify-between gap-2"
              style={{
                color:
                  playability.status === "unplayable"
                    ? "var(--danger)"
                    : "var(--warning)",
              }}
            >
              <span>
                {playability.status === "unplayable"
                  ? "Playability Problem — This deck won't work well in a real game"
                  : "Playability Caveats — Legal, but could play smoother"}
              </span>
              <span>Score: {playability.score}/100</span>
            </div>
            <ul className="list-disc pl-4 space-y-0.5">
              {playability.issues.map((issue, i) => (
                <li key={i}>{issue.message}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Rule Errors & Warnings */}
        {(validation.errors.length > 0 || validation.warnings.length > 0) && (
          <div className="space-y-1.5 pt-2">
            {validation.errors.map((err, i) => (
              <div
                key={`e-${i}`}
                className="text-xs px-3 py-2 rounded-xl"
                style={{
                  backgroundColor: "rgba(239,68,68,0.12)",
                  color: "var(--danger)",
                }}
              >
                {err.message}
              </div>
            ))}
            {validation.warnings.map((w, i) => (
              <div
                key={`w-${i}`}
                className="text-xs px-3 py-2 rounded-xl"
                style={{
                  backgroundColor: "rgba(245,158,11,0.12)",
                  color: "var(--warning)",
                }}
              >
                {w.message}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Physical Reuse Overlap Alerts */}
      <OverlapWarningBanner alerts={overlapAlerts} />

      {/* How to Play & Setup Tips */}
      <PlayGuidePanel
        guide={deck.playGuide}
        onGenerate={generateTips}
        generating={tipsLoading}
      />

      {/* Missing Cards Shopping List (UK Singles + Wishlist + Proxies) */}
      {missingCards.length > 0 && (
        <section className="card-surface p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold">
                Missing Cards Needed ({missingCards.reduce((s, c) => s + c.missingQty, 0)} copies)
              </h2>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Order UK singles, add to your Wishlist, or print UK A4 paper proxies to test first.
              </p>
            </div>
            <button
              onClick={addMissingToWishlist}
              className="btn-primary text-xs inline-flex items-center gap-1.5 px-3"
            >
              <Heart className="w-3.5 h-3.5" />
              <span>Add All Missing to Wishlist</span>
            </button>
          </div>

          <div className="space-y-2">
            {missingCards.map((c) => (
              <div
                key={c.cardId}
                className="p-3 rounded-xl space-y-2"
                style={{ backgroundColor: "var(--surface-2)" }}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => openInspectModal(c)}
                    className="text-left hover:opacity-80 transition-opacity"
                  >
                    <span className="font-bold underline decoration-dotted">
                      Need {c.missingQty}× {c.name}
                    </span>{" "}
                    <span className="opacity-70">
                      ({c.setName} #{c.localId})
                    </span>
                    {c.unitPrice?.avgGbp !== null &&
                      c.unitPrice?.avgGbp !== undefined && (
                        <span
                          className="ml-1.5 font-bold"
                          style={{ color: "var(--success)" }}
                        >
                          · {formatGbp(c.unitPrice.avgGbp)} ea
                          {c.missingQty > 1 && c.missingAvgGbp !== null
                            ? ` (~${formatGbp(c.missingAvgGbp)})`
                            : ""}
                        </span>
                      )}
                    {c.gradedOnlyNotice && (
                      <div
                        className="text-[11px] font-medium mt-0.5"
                        style={{ color: "var(--warning)" }}
                      >
                        {c.gradedOnlyNotice}
                      </div>
                    )}
                  </button>
                </div>
                <UkSinglesLinks
                  card={{
                    name: c.name,
                    localId: c.localId,
                    setName: c.setName,
                    ptcgoCode: c.ptcgoCode,
                  }}
                  compact
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Deck Editor Card List */}
      <section className="card-surface p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-bold">
              Decklist ({validation.totalCards} / 60)
            </h2>

            <div
              className="inline-flex rounded-xl p-0.5 border"
              style={{ backgroundColor: "var(--surface-2)" }}
              role="group"
              aria-label="Decklist view mode"
            >
              <button
                type="button"
                onClick={() => setDeckViewMode("list")}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1"
                style={{
                  backgroundColor:
                    deckViewMode === "list" ? "var(--accent)" : "transparent",
                  color:
                    deckViewMode === "list"
                      ? "var(--accent-fg)"
                      : "var(--text)",
                }}
              >
                <LayoutList className="w-3.5 h-3.5" />
                <span>List</span>
              </button>
              <button
                type="button"
                onClick={() => setDeckViewMode("spread")}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1"
                style={{
                  backgroundColor:
                    deckViewMode === "spread" ? "var(--accent)" : "transparent",
                  color:
                    deckViewMode === "spread"
                      ? "var(--accent-fg)"
                      : "var(--text)",
                }}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Visual Spread</span>
              </button>
            </div>
          </div>

          {/* Quick Add Card Search */}
          <div className="relative sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-60 pointer-events-none" />
            <input
              type="search"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Add card to deck..."
              className="input-field pl-9 text-xs"
            />
            {searchResults.length > 0 && (
              <div
                className="absolute z-20 mt-1 w-full rounded-xl border shadow-xl max-h-64 overflow-y-auto"
                style={{ backgroundColor: "var(--surface)" }}
              >
                {searchResults.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => addCardToDeck(r.id)}
                    className="w-full p-2 text-left text-xs flex items-center gap-2 hover:opacity-80 border-b"
                  >
                    <img src={r.thumbUrl} alt={r.name} className="w-7 rounded" />
                    <div className="min-w-0 flex-1">
                      <div className="font-bold truncate">{r.name}</div>
                      <div className="opacity-70 truncate">
                        {r.setName} #{r.localId}
                      </div>
                    </div>
                    <Plus className="w-4 h-4 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {(["Pokemon", "Trainer", "Energy"] as const).map((groupName) => {
          const list = grouped[groupName];
          if (list.length === 0) return null;
          const groupSum = list.reduce((s, c) => s + c.quantity, 0);

          return (
            <div key={groupName} className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wide opacity-75">
                {groupName} ({groupSum})
              </div>
              {deckViewMode === "spread" ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                  {list.map((c) => {
                    const holo = isCardHolographic({
                      name: c.name,
                      subtypes: c.subtypes,
                    });
                    return (
                      <div
                        key={c.cardId}
                        className="rounded-xl p-2 flex flex-col gap-2 border"
                        style={{ backgroundColor: "var(--surface-2)" }}
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => openInspectModal(c)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              openInspectModal(c);
                            }
                          }}
                          className="cursor-pointer"
                          title="Tap to inspect card details"
                        >
                          <HoloCard
                            src={c.thumbUrl}
                            alt={c.name}
                            holo={holo}
                            tiltMax={9}
                            className="w-full aspect-[245/342] rounded-lg"
                          >
                            <span
                              className="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-full text-xs font-extrabold shadow-lg ring-2 ring-white/80"
                              style={{
                                backgroundColor: "var(--accent)",
                                color: "var(--accent-fg)",
                              }}
                            >
                              ×{c.quantity}
                            </span>
                            {c.missingQty > 0 && (
                              <span
                                className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-extrabold shadow-md"
                                style={{
                                  backgroundColor: "#f59e0b",
                                  color: "#1c1917",
                                }}
                              >
                                Need {c.missingQty}
                              </span>
                            )}
                          </HoloCard>
                        </div>

                        <div className="flex items-center justify-between gap-1 px-0.5">
                          <div className="min-w-0 flex items-center gap-1">
                            {c.types && c.types.length > 0 && (
                              <EnergyOrb type={c.types[0]} size="xs" />
                            )}
                            <span className="font-bold text-xs truncate">
                              {c.name}
                            </span>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              onClick={() => updateCardQty(c.cardId, -1)}
                              className="w-6 h-6 rounded border flex items-center justify-center"
                              style={{ backgroundColor: "var(--surface)" }}
                              aria-label="Remove one"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <button
                              onClick={() => updateCardQty(c.cardId, 1)}
                              className="w-6 h-6 rounded border flex items-center justify-center"
                              style={{ backgroundColor: "var(--surface)" }}
                              aria-label="Add one"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {list.map((c) => (
                    <div
                      key={c.cardId}
                      className="p-2.5 rounded-xl flex items-center gap-2.5 text-xs"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <button
                        type="button"
                        onClick={() => openInspectModal(c)}
                        className="shrink-0 rounded overflow-hidden hover:scale-[1.04] transition-transform"
                        title="Tap to inspect card details"
                      >
                        <img
                          src={c.thumbUrl}
                          alt={c.name}
                          className="w-10 aspect-[245/342] rounded object-cover"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => openInspectModal(c)}
                        className="flex-1 min-w-0 text-left hover:opacity-85 transition-opacity"
                      >
                        <div className="font-bold truncate flex items-center gap-1.5">
                          {c.types && c.types.length > 0 && (
                            <EnergyOrb type={c.types[0]} size="xs" />
                          )}
                          <span className="truncate">{c.name}</span>
                        </div>
                        <div className="opacity-70 truncate text-[11px]">
                          {c.setName} #{c.localId}
                          {c.roleLabel ? ` · ${c.roleLabel}` : ""}
                          {c.unitPrice?.avgGbp !== null &&
                            c.unitPrice?.avgGbp !== undefined && (
                              <span
                                className="font-semibold ml-1"
                                style={{ color: "var(--success)" }}
                              >
                                · {formatGbp(c.unitPrice.avgGbp)}
                                {c.quantity > 1 && c.lineAvgGbp !== null
                                  ? ` (${formatGbp(c.lineAvgGbp)})`
                                  : ""}
                              </span>
                            )}
                        </div>
                        {c.missingQty > 0 && (
                          <span
                            className="text-[10px] font-bold"
                            style={{ color: "var(--warning)" }}
                          >
                            Missing {c.missingQty}
                          </span>
                        )}
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => updateCardQty(c.cardId, -1)}
                          className="w-7 h-7 rounded-lg border flex items-center justify-center"
                          style={{ backgroundColor: "var(--surface)" }}
                          aria-label="Remove one"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-6 text-center font-bold">
                          {c.quantity}
                        </span>
                        <button
                          onClick={() => updateCardQty(c.cardId, 1)}
                          className="w-7 h-7 rounded-lg border flex items-center justify-center"
                          style={{ backgroundColor: "var(--surface)" }}
                          aria-label="Add one"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* Win / Loss Play Log & Tweak Notes */}
      <section className="card-surface p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold">Win / Loss Record &amp; Tweak Notes</h2>
          <div className="flex items-center gap-2 text-xs">
            <button
              onClick={() => patchDeck({ wins: deck.wins + 1 })}
              className="btn-secondary px-3 py-1.5 font-bold"
              style={{ color: "var(--success)" }}
            >
              + Win ({deck.wins})
            </button>
            <button
              onClick={() => patchDeck({ losses: deck.losses + 1 })}
              className="btn-secondary px-3 py-1.5 font-bold"
              style={{ color: "var(--danger)" }}
            >
              + Loss ({deck.losses})
            </button>
          </div>
        </div>

        <textarea
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Record matchups & tweak ideas (e.g. 'Struggled against Charizard ex — try adding 1 more Boss's Orders')"
          className="input-field text-xs py-2.5"
        />
        <button
          onClick={async () => {
            await patchDeck({ matchNotes: notes });
            showToast("Match notes saved!");
          }}
          className="btn-secondary text-xs px-4"
        >
          Save Notes
        </button>
      </section>

      {/* Opening Hand & Mulligan Simulator */}
      <OpeningHandSim
        cards={cards.map((c) => ({
          cardId: c.cardId,
          name: c.name,
          supertype: c.supertype,
          subtypes: c.subtypes,
          evolvesFrom: c.evolvesFrom,
          roleTags: c.roleTags,
          quantity: c.quantity,
          thumbUrl: c.thumbUrl,
        }))}
      />
      {inspectCard && (
        <CardDetailModal
          card={inspectCard}
          onClose={() => setInspectCard(null)}
          onUpdated={loadDeck}
        />
      )}
    </div>
  );
}
