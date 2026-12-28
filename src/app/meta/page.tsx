"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Heart,
  Sparkles,
  Trophy,
} from "lucide-react";
import { UkSinglesLinks } from "@/components/UkSinglesLinks";
import { PlayGuidePanel } from "@/components/PlayGuidePanel";
import {
  CardDetailModal,
  type ExplorerCard,
} from "@/components/CardDetailModal";
import { EnergyOrb } from "@/components/EnergyBadge";
import { formatGbp, type ValuationSummary } from "@/lib/pricing";
import type {
  CardAbility,
  CardAttack,
  CardPriceRange,
  CardPricing,
  DeckPlayGuide,
} from "@/db/schema";

interface MetaDeckCard {
  cardId: string | null;
  setId: string;
  name: string;
  setName: string;
  setSeries: string;
  localId: string;
  ptcgoCode: string;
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
  pricing?: CardPricing | null;
  unitPrice?: CardPriceRange | null;
  lineAvgGbp?: number | null;
  missingAvgGbp?: number | null;
  quantity: number;
  roleLabel: string;
  ownedQty: number;
  ownedGraded: number;
  missingQty: number;
  gradedOnlyHint: boolean;
  inWishlist: boolean;
  thumbUrl: string;
  highResUrl: string;
}

interface MetaDeckRow {
  id: string;
  slug: string;
  name: string;
  archetype: string;
  format: string;
  tier: string;
  description: string;
  playGuide: DeckPlayGuide | null;
  totalCards: number;
  ownedTotal: number;
  missingTotal: number;
  completionPercent: number;
  deckValuation?: ValuationSummary;
  missingValuation?: ValuationSummary;
  cards: MetaDeckCard[];
}

export default function MetaDecksPage() {
  const router = useRouter();
  const [decks, setDecks] = useState<MetaDeckRow[]>([]);
  const [formatFilter, setFormatFilter] = useState("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [inspectCard, setInspectCard] = useState<ExplorerCard | null>(null);

  const loadMeta = () => {
    fetch("/api/meta")
      .then((r) => (r.ok ? r.json() : { decks: [] }))
      .then((d) => setDecks(d.decks ?? []))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadMeta();
  }, []);

  const openCardModal = (c: MetaDeckCard) => {
    if (!c.cardId) return;
    setInspectCard({
      id: c.cardId,
      setId: c.setId,
      setName: c.setName,
      setSeries: c.setSeries,
      ptcgoCode: c.ptcgoCode,
      localId: c.localId,
      name: c.name,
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
      pricing: c.pricing ?? null,
      ownedUngraded: c.ownedQty,
      ownedGraded: c.ownedGraded,
      inWishlist: c.inWishlist,
    });
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const saveForLater = async (deck: MetaDeckRow) => {
    setBusyId(deck.id);
    try {
      const res = await fetch("/api/meta/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          metaDeckId: deck.id,
          status: "saved_for_later",
        }),
      });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (res.ok) {
        showToast(
          `Saved "${deck.name}" to your Saved for Later decks! Progress updates automatically as you add cards.`
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  const adaptToCollection = async (deck: MetaDeckRow) => {
    setBusyId(deck.id);
    try {
      const res = await fetch("/api/decks/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "adapt_meta",
          metaDeckId: deck.id,
          format: deck.format === "glc" ? "glc" : deck.format === "standard" ? "standard" : "unlimited",
          ownershipMode: "near_complete",
          maxMissingAllowed: 8,
        }),
      });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      const data = await res.json();
      if (res.ok && data.deck?.id) {
        router.push(`/decks/${data.deck.id}`);
      } else {
        showToast(data.error ?? "Add some cards to your collection first to adapt this deck.");
      }
    } finally {
      setBusyId(null);
    }
  };

  const addMissingToWishlist = async (deck: MetaDeckRow) => {
    const missing = deck.cards.filter((c) => c.missingQty > 0 && c.cardId);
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
          notes: `Target Meta Deck: ${deck.name}`,
        })),
      }),
    });
    if (res.ok) {
      showToast(`Added ${missing.length} needed cards from ${deck.name} to your Wishlist!`);
    }
  };

  const visible =
    formatFilter === "all"
      ? decks
      : decks.filter((d) => d.format === formatFilter);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Trophy className="w-6 h-6" style={{ color: "var(--accent)" }} />
          <span>Popular &amp; Current Meta Decks</span>
        </h1>
        <p className="text-sm mt-1" style={{ color: "var(--text-muted)" }}>
          Updated automatically every week. See how close your ungraded collection is to each deck, shop missing UK singles, or Save for Later to track your progress.
        </p>
      </div>

      {toast && (
        <div
          className="card-surface p-3 text-xs font-semibold"
          style={{ color: "var(--success)" }}
        >
          {toast}
        </div>
      )}

      <div className="flex gap-2 overflow-x-auto pb-1">
        {(["all", "standard", "expanded", "glc"] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFormatFilter(f)}
            className="px-3.5 py-2 rounded-xl text-xs font-bold uppercase border shrink-0"
            style={{
              backgroundColor:
                formatFilter === f ? "var(--accent)" : "var(--surface)",
              color: formatFilter === f ? "var(--accent-fg)" : "var(--text)",
            }}
          >
            {f === "all" ? `All (${decks.length})` : f}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-10 text-center text-sm opacity-70">
          Loading popular &amp; meta decks...
        </div>
      ) : visible.length === 0 ? (
        <div className="card-surface p-8 text-center text-sm opacity-75">
          No meta decks loaded yet — the weekly sync worker populates them automatically on boot.
        </div>
      ) : (
        <div className="space-y-4">
          {visible.map((deck) => {
            const expanded = expandedId === deck.id;
            const needed = deck.cards.filter((c) => c.missingQty > 0);
            const owned = deck.cards.filter((c) => c.missingQty === 0);

            return (
              <div key={deck.id} className="card-surface p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 flex-1 min-w-[220px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="text-[11px] font-bold px-2 py-0.5 rounded-full uppercase"
                        style={{
                          backgroundColor: "var(--accent-soft)",
                          color: "var(--accent)",
                        }}
                      >
                        {deck.tier} · {deck.format}
                      </span>
                      <span className="text-xs font-bold">
                        {deck.ownedTotal}/{deck.totalCards} owned ({deck.completionPercent}%)
                      </span>
                    </div>
                    <h2 className="text-xl font-bold">{deck.name}</h2>
                    <p
                      className="text-xs leading-relaxed"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {deck.description}
                    </p>

                    {deck.deckValuation && deck.deckValuation.pricedCopies > 0 && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                        <span
                          className="px-2.5 py-1 rounded-lg font-bold border"
                          style={{
                            backgroundColor: "var(--surface-2)",
                            color: "var(--success)",
                          }}
                          title={`Full 60-card range: ${formatGbp(deck.deckValuation.lowGbp)} min – ${formatGbp(deck.deckValuation.highGbp)} max (${deck.deckValuation.pricedCopies}/${deck.deckValuation.totalCopies} cards priced)`}
                        >
                          Full Deck: {formatGbp(deck.deckValuation.avgGbp)}{" "}
                          <span className="font-normal opacity-75">
                            ({formatGbp(deck.deckValuation.lowGbp)}–
                            {formatGbp(deck.deckValuation.highGbp)})
                          </span>
                        </span>

                        {deck.missingTotal > 0 &&
                        deck.missingValuation &&
                        deck.missingValuation.pricedCopies > 0 ? (
                          <span
                            className="px-2.5 py-1 rounded-lg font-bold border"
                            style={{
                              backgroundColor: "rgba(245, 158, 11, 0.14)",
                              borderColor: "rgba(245, 158, 11, 0.45)",
                              color: "var(--warning)",
                            }}
                            title={`Missing cards range: ${formatGbp(deck.missingValuation.lowGbp)} – ${formatGbp(deck.missingValuation.highGbp)}`}
                          >
                            Missing Cost: ~{formatGbp(deck.missingValuation.avgGbp)}
                          </span>
                        ) : deck.missingTotal === 0 ? (
                          <span
                            className="px-2.5 py-1 rounded-lg font-bold"
                            style={{
                              backgroundColor: "rgba(16, 185, 129, 0.16)",
                              color: "var(--success)",
                            }}
                          >
                            £0.00 to complete!
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => saveForLater(deck)}
                      disabled={busyId === deck.id}
                      className="btn-primary text-xs inline-flex items-center gap-1.5 px-3"
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                      <span>Save for Later</span>
                    </button>
                    <button
                      onClick={() => adaptToCollection(deck)}
                      disabled={busyId === deck.id}
                      className="btn-secondary text-xs inline-flex items-center gap-1.5 px-3"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Adapt to My Cards</span>
                    </button>
                  </div>
                </div>

                {/* Ownership Progress Bar */}
                <div
                  className="h-2 rounded-full overflow-hidden"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  <div
                    className={`h-full rounded-full transition-all ${
                      deck.missingTotal === 0 ? "" : "progress-glow"
                    }`}
                    style={{
                      width: `${deck.completionPercent}%`,
                      backgroundColor:
                        deck.missingTotal === 0 ? "var(--success)" : undefined,
                    }}
                  />
                </div>

                <button
                  onClick={() => setExpandedId(expanded ? null : deck.id)}
                  className="w-full flex items-center justify-between text-xs font-semibold py-1"
                  style={{ color: "var(--accent)" }}
                >
                  <span>
                    {expanded
                      ? "Hide cards needed & setup guide"
                      : `View ${needed.length} cards needed, UK singles links & play guide`}
                  </span>
                  {expanded ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>

                {expanded && (
                  <div className="space-y-4 pt-2 border-t">
                    {deck.playGuide && <PlayGuidePanel guide={deck.playGuide} />}

                    {needed.length > 0 && (
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-bold">
                            Cards You Still Need ({deck.missingTotal} copies)
                          </h3>
                          <button
                            onClick={() => addMissingToWishlist(deck)}
                            className="btn-secondary text-xs inline-flex items-center gap-1.5 px-3"
                          >
                            <Heart className="w-3.5 h-3.5" />
                            <span>Add Needed to Wishlist</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {needed.map((c, idx) => (
                            <div
                              key={`${deck.id}-need-${idx}`}
                              className="p-3 rounded-xl space-y-2 text-xs"
                              style={{ backgroundColor: "var(--surface-2)" }}
                            >
                              <button
                                type="button"
                                onClick={() => openCardModal(c)}
                                disabled={!c.cardId}
                                className="w-full flex items-center gap-2.5 text-left hover:opacity-85 transition-opacity disabled:cursor-default"
                                title={
                                  c.cardId
                                    ? "Tap to inspect card attacks, abilities & add to binder/wishlist"
                                    : "Card not yet linked to UK catalog"
                                }
                              >
                                <img
                                  src={c.thumbUrl}
                                  alt={c.name}
                                  className="w-11 aspect-[245/342] rounded object-cover shrink-0 shadow"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="font-bold flex items-center gap-1.5 flex-wrap">
                                    {c.types && c.types.length > 0 && (
                                      <EnergyOrb type={c.types[0]} size="xs" />
                                    )}
                                    <span>
                                      Need {c.missingQty}×{" "}
                                      <span
                                        className={
                                          c.cardId
                                            ? "underline decoration-dotted"
                                            : ""
                                        }
                                      >
                                        {c.name}
                                      </span>{" "}
                                      <span className="opacity-65 font-normal">
                                        (have {c.ownedQty}/{c.quantity})
                                      </span>
                                    </span>
                                  </div>
                                  <div className="opacity-70 text-[11px]">
                                    {c.roleLabel}
                                    {c.setName ? ` · ${c.setName}` : ""}
                                    {c.unitPrice?.avgGbp !== null &&
                                      c.unitPrice?.avgGbp !== undefined && (
                                        <>
                                          {" "}
                                          ·{" "}
                                          <strong style={{ color: "var(--success)" }}>
                                            {formatGbp(c.unitPrice.avgGbp)} ea
                                            {c.missingQty > 1 && c.missingAvgGbp !== null
                                              ? ` (~${formatGbp(c.missingAvgGbp)})`
                                              : ""}
                                          </strong>
                                        </>
                                      )}
                                    {c.cardId ? " · Tap to view card" : ""}
                                  </div>
                                  {c.gradedOnlyHint && (
                                    <div
                                      className="text-[10px] font-semibold"
                                      style={{ color: "var(--warning)" }}
                                    >
                                      Owned graded slab only (excluded from decks)
                                    </div>
                                  )}
                                </div>
                              </button>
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
                      </div>
                    )}

                    {owned.length > 0 && (
                      <div className="space-y-1.5">
                        <h3 className="text-sm font-bold">
                          Cards You Already Own ({owned.length} slots complete — tap any card to inspect)
                        </h3>
                        <div className="flex flex-wrap gap-1.5">
                          {owned.map((c, idx) => (
                            <button
                              type="button"
                              key={`${deck.id}-own-${idx}`}
                              onClick={() => openCardModal(c)}
                              disabled={!c.cardId}
                              className="text-xs px-2.5 py-1 rounded-lg border hover:opacity-85 transition-opacity inline-flex items-center gap-1.5"
                              style={{
                                backgroundColor: "rgba(16,185,129,0.12)",
                                borderColor: "var(--success)",
                              }}
                            >
                              {c.types && c.types.length > 0 && (
                                <EnergyOrb type={c.types[0]} size="xs" />
                              )}
                              <span>
                                {c.quantity}× {c.name}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {inspectCard && (
        <CardDetailModal
          card={inspectCard}
          onClose={() => setInspectCard(null)}
          onUpdated={loadMeta}
        />
      )}
    </div>
  );
}
