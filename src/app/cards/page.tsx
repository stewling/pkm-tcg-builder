"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Award,
  Check,
  CheckSquare,
  Heart,
  Layers,
  Minus,
  Plus,
  Search,
  Square,
  X,
} from "lucide-react";
import {
  CardDetailModal,
  type ExplorerCard,
} from "@/components/CardDetailModal";
import { AddPromoCardModal } from "@/components/AddPromoCardModal";
import { EnergyOrb } from "@/components/EnergyBadge";
import { formatGbp } from "@/lib/pricing";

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
  const [dexId, setDexId] = useState<number | null>(null);
  const [dexSpeciesName, setDexSpeciesName] = useState<string | null>(null);
  const [setId, setSetId] = useState("");
  const [supertype, setSupertype] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [page, setPage] = useState(1);
  const [showAllMode, setShowAllMode] = useState(false);
  const [hideOwned, setHideOwned] = useState(false);
  const [sets, setSets] = useState<SetOption[]>([]);
  const [cards, setCards] = useState<ExplorerCard[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [selectedCard, setSelectedCard] = useState<ExplorerCard | null>(null);

  // Mass-select mode for rapid binder / set logging (with per-card quantities)
  const [massMode, setMassMode] = useState(false);
  const [selectedQty, setSelectedQty] = useState<Record<string, number>>({});
  const [bulkVariant, setBulkVariant] = useState<
    "normal" | "reverse" | "holo" | "promo" | "firstEdition" | "stamped"
  >("normal");
  const [bulkCondition, setBulkCondition] = useState<
    "NM" | "LP" | "MP" | "HP" | "DMG"
  >("NM");
  const [bulkQty, setBulkQty] = useState(1);
  const [bulkCustomColId, setBulkCustomColId] = useState("");
  const [bulkExcludeDecks, setBulkExcludeDecks] = useState(false);
  const [customCollections, setCustomCollections] = useState<
    Array<{ id: string; name: string; excludeFromDecks: boolean }>
  >([]);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [quickUndo, setQuickUndo] = useState<{
    itemId: string;
    cardName: string;
  } | null>(null);
  const [quickAddingId, setQuickAddingId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [showAddPromoModal, setShowAddPromoModal] = useState(false);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const initialQ = sp.get("q");
    const initialSet = sp.get("setId");
    const initialHideOwned = sp.get("hideOwned");
    const initialDex = Number.parseInt(sp.get("dexId") ?? "", 10);
    if (initialQ) setQuery(initialQ);
    if (initialSet) setSetId(initialSet);
    if (initialHideOwned === "true") setHideOwned(true);
    if (Number.isFinite(initialDex) && initialDex >= 1 && initialDex <= 1025) {
      setDexId(initialDex);
    }

    fetch("/api/cards/sets")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.sets && setSets(d.sets))
      .catch(() => {});

    fetch("/api/custom-collections")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.collections && setCustomCollections(d.collections))
      .catch(() => {});

    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user?.role === "admin") setIsAdmin(true);
      })
      .catch(() => {});
  }, []);

  const loadCards = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: showAllMode ? "500" : "24",
      });
      if (query.trim()) params.set("q", query.trim());
      if (dexId) params.set("dexId", String(dexId));
      if (setId) params.set("setId", setId);
      if (supertype) params.set("supertype", supertype);
      if (typeFilter) params.set("type", typeFilter);
      if (showAllMode && !setId) params.set("showAll", "true");
      if (hideOwned) params.set("hideOwned", "true");

      const res = await fetch(`/api/cards?${params.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      setCards(data.cards ?? []);
      setDexSpeciesName(data.dexSpecies?.name ?? null);
      setTotal(data.pagination?.total ?? 0);
      setTotalPages(data.pagination?.totalPages ?? 1);
    } finally {
      setLoading(false);
    }
  }, [page, query, dexId, setId, supertype, typeFilter, showAllMode, hideOwned]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadCards();
    }, 200);
    return () => clearTimeout(t);
  }, [loadCards]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  // Collectr-style 1-Tap Quick Add (+1 Normal NM directly from grid tile)
  const quickAddOne = async (card: ExplorerCard) => {
    if (quickAddingId) return;
    setQuickAddingId(card.id);
    try {
      const res = await fetch("/api/collection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardId: card.id,
          variant: "normal",
          condition: "NM",
          quantity: 1,
        }),
      });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setCards((prev) =>
          prev.map((c) =>
            c.id === card.id
              ? { ...c, ownedUngraded: (c.ownedUngraded ?? 0) + 1 }
              : c
          )
        );
        if (data.item?.id) {
          setQuickUndo({ itemId: data.item.id, cardName: card.name });
        }
        showToast(`Added +1 ${card.name} (#${card.localId}) to your binder!`);
      }
    } finally {
      setQuickAddingId(null);
    }
  };

  const undoQuickAdd = async () => {
    if (!quickUndo) return;
    await fetch(`/api/collection?id=${encodeURIComponent(quickUndo.itemId)}`, {
      method: "DELETE",
    }).catch(() => {});
    setQuickUndo(null);
    setToast(null);
    await loadCards();
  };

  const selectedEntries = Object.entries(selectedQty);
  const selectedCount = selectedEntries.length;
  const totalSelectedCopies = selectedEntries.reduce(
    (sum, [, qty]) => sum + qty,
    0
  );

  const toggleSelect = (cardId: string) => {
    setSelectedQty((prev) => {
      const next = { ...prev };
      if (next[cardId]) delete next[cardId];
      else next[cardId] = bulkQty;
      return next;
    });
  };

  const adjustSelectedQty = (cardId: string, delta: number) => {
    setSelectedQty((prev) => {
      const curr = prev[cardId] ?? 0;
      const updated = curr + delta;
      const next = { ...prev };
      if (updated <= 0) {
        delete next[cardId];
      } else {
        next[cardId] = Math.min(99, updated);
      }
      return next;
    });
  };

  const selectAllShown = () => {
    setSelectedQty((prev) => {
      const next = { ...prev };
      for (const c of cards) {
        if (!next[c.id]) next[c.id] = bulkQty;
      }
      return next;
    });
  };

  const selectUnownedShown = () => {
    setSelectedQty((prev) => {
      const next = { ...prev };
      for (const c of cards) {
        if ((c.ownedUngraded ?? 0) === 0 && (c.ownedGraded ?? 0) === 0) {
          if (!next[c.id]) next[c.id] = bulkQty;
        }
      }
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedQty({});
  };

  const markSelectedOwned = async () => {
    if (selectedCount === 0) return;
    setBulkSaving(true);
    try {
      const items = selectedEntries.map(([cardId, quantity]) => ({
        cardId,
        variant: bulkVariant,
        condition: bulkCondition,
        isGraded: false,
        excludeFromDecks: bulkExcludeDecks,
        customCollectionId: bulkCustomColId || null,
        quantity,
      }));
      const res = await fetch("/api/collection/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      const data = await res.json();
      if (res.ok) {
        showToast(
          `Marked ${data.imported} card${data.imported === 1 ? "" : "s"} (${totalSelectedCopies} total ${bulkVariant} ${totalSelectedCopies === 1 ? "copy" : "copies"}) as owned!`
        );
        setSelectedQty({});
        await loadCards();
      } else {
        showToast(data.error ?? "Failed to mark cards as owned");
      }
    } finally {
      setBulkSaving(false);
    }
  };

  const addSelectedToWishlist = async () => {
    if (selectedCount === 0) return;
    setBulkSaving(true);
    try {
      const picked = selectedEntries.slice(0, 60);
      const res = await fetch("/api/wishlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: picked.map(([cardId, desiredQuantity]) => ({
            cardId,
            desiredVariant: bulkVariant,
            desiredQuantity,
            priority: "normal",
          })),
        }),
      });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (res.ok) {
        showToast(`Added ${picked.length} cards to your Wishlist!`);
        setSelectedQty({});
        await loadCards();
      }
    } finally {
      setBulkSaving(false);
    }
  };

  const isSetSelected = Boolean(setId);
  const showPagination = !isSetSelected && !showAllMode && totalPages > 1;

  return (
    <div className="space-y-4 pb-20">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">UK Card Explorer</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Search by Pokémon name, move text, or shorthand like{" "}
            <code className="px-1.5 py-0.5 rounded bg-black/20 text-xs">
              SVI 125
            </code>
            . Pick a set to view all cards at once and mass-mark owned.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowAddPromoModal(true)}
              className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3.5"
              title="Add a missing promo or newly released UK card"
            >
              <Plus className="w-4 h-4" />
              <span>Add Promo / Card</span>
            </button>
          )}
          <button
            onClick={() => {
              setMassMode((m) => {
                if (m) setSelectedQty({});
                return !m;
              });
            }}
            className={
              massMode
                ? "btn-primary inline-flex items-center gap-1.5 text-xs px-3.5"
                : "btn-secondary inline-flex items-center gap-1.5 text-xs px-3.5"
            }
          >
            <CheckSquare className="w-4 h-4" />
            <span>{massMode ? "Exit Mass Select" : "Mass Select"}</span>
          </button>
        </div>
      </div>

      {toast && (
        <div
          className="card-surface p-3 text-xs font-semibold flex items-center justify-between gap-2"
          style={{ color: "var(--success)" }}
        >
          <span>{toast}</span>
          {quickUndo && (
            <button
              type="button"
              onClick={undoQuickAdd}
              className="btn-secondary text-[11px] px-2.5 py-1 shrink-0"
            >
              Undo
            </button>
          )}
        </div>
      )}

      {/* Filters */}
      <div className="card-surface p-3.5 space-y-3">
        {dexId && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs" style={{ backgroundColor: "var(--surface-2)" }}>
            <span>
              <strong>Exact Pokédex Species Filter:</strong>{" "}
              #{String(dexId).padStart(4, "0")} {dexSpeciesName ?? ""} (excludes similarly named Pokémon)
            </span>
            <button
              type="button"
              onClick={() => {
                setDexId(null);
                setDexSpeciesName(null);
                setPage(1);
                window.history.replaceState(null, "", "/cards");
              }}
              className="inline-flex items-center gap-1 font-semibold underline"
              style={{ color: "var(--accent)" }}
            >
              <X className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          </div>
        )}
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 opacity-60 pointer-events-none" />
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
              setSelectedQty({});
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

        {/* Mass Select Quick Helpers + All-Cards Display Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t">
          <div
            className="text-xs flex flex-wrap items-center gap-2"
            style={{ color: "var(--text-muted)" }}
          >
            <span>
              {isSetSelected
                ? `Showing all ${cards.length.toLocaleString()} cards in set`
                : showAllMode
                  ? `Showing ${cards.length.toLocaleString()} of ${total.toLocaleString()} cards (up to 500)`
                  : `${total.toLocaleString()} cards matched · Page ${page} of ${totalPages}`}
            </span>

            <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium">
              <input
                type="checkbox"
                checked={hideOwned}
                onChange={(e) => {
                  setHideOwned(e.target.checked);
                  setPage(1);
                }}
                className="w-3.5 h-3.5"
              />
              <span>Hide Owned Cards</span>
            </label>

            {!isSetSelected && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={showAllMode}
                  onChange={(e) => {
                    setShowAllMode(e.target.checked);
                    setPage(1);
                  }}
                  className="w-3.5 h-3.5"
                />
                <span>Display All (up to 500)</span>
              </label>
            )}
          </div>

          {massMode && cards.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={selectAllShown}
                className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border"
                style={{ backgroundColor: "var(--surface-2)" }}
              >
                Select All ({cards.length})
              </button>
              <button
                onClick={selectUnownedShown}
                className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border"
                style={{ backgroundColor: "var(--surface-2)" }}
              >
                Select Unowned
              </button>
              {selectedCount > 0 && (
                <button
                  onClick={clearSelection}
                  className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border"
                  style={{ color: "var(--danger)" }}
                >
                  Clear ({selectedCount})
                </button>
              )}
            </div>
          )}
        </div>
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
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
          {cards.map((card) => {
            const pickedQty = selectedQty[card.id] ?? 0;
            const isPicked = pickedQty > 0;
            return (
              <div
                key={card.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (massMode) toggleSelect(card.id);
                  else setSelectedCard(card);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    if (massMode) toggleSelect(card.id);
                    else setSelectedCard(card);
                  }
                }}
                className="card-surface card-interactive p-2 text-left flex flex-col gap-2 relative cursor-pointer select-none"
                style={
                  isPicked
                    ? {
                        borderColor: "var(--accent)",
                        boxShadow: "0 0 0 2px var(--accent)",
                      }
                    : (card.ownedUngraded ?? 0) > 0
                      ? {
                          borderColor: "#10b981",
                          boxShadow: "0 0 0 1px rgba(16, 185, 129, 0.55)",
                        }
                      : undefined
                }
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
                    className={`w-full h-full object-cover transition-opacity ${
                      massMode && isPicked ? "opacity-85" : ""
                    }`}
                  />

                  {/* Mass Select Checkbox / Quantity Pill Overlay */}
                  {massMode && (
                    <span
                      className="absolute top-1.5 right-1.5 min-w-7 h-7 px-1.5 rounded-lg flex items-center justify-center shadow-md border text-xs font-extrabold"
                      style={{
                        backgroundColor: isPicked
                          ? "var(--accent)"
                          : "rgba(15, 23, 42, 0.78)",
                        color: isPicked ? "var(--accent-fg)" : "#ffffff",
                        borderColor: isPicked ? "var(--accent)" : "#94a3b8",
                      }}
                    >
                      {isPicked ? (
                        pickedQty > 1 ? (
                          `×${pickedQty}`
                        ) : (
                          <Check className="w-4 h-4 stroke-[3]" />
                        )
                      ) : (
                        <Square className="w-4 h-4 opacity-80" />
                      )}
                    </span>
                  )}

                  {(card.ownedUngraded ?? 0) > 0 && (
                    <span
                      className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded-full text-[11px] font-extrabold inline-flex items-center gap-1 shadow-lg ring-2 ring-white/95"
                      style={{
                        backgroundColor: "#10b981",
                        color: "#022c22",
                      }}
                    >
                      <Check className="w-3 h-3 stroke-[3]" />
                      <span>{card.ownedUngraded}× Owned</span>
                    </span>
                  )}
                  {(card.ownedGraded ?? 0) > 0 && (
                    <span
                      className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-extrabold inline-flex items-center gap-0.5 shadow-lg ring-2 ring-white/90"
                      style={{
                        backgroundColor: "#f59e0b",
                        color: "#1c1917",
                      }}
                    >
                      <Award className="w-3 h-3" />
                      {card.ownedGraded} Graded
                    </span>
                  )}
                  {!massMode && card.inWishlist && (
                    <span
                      className="absolute top-1.5 left-1.5 p-1 rounded-full bg-black/65"
                      style={{ color: "var(--danger)" }}
                    >
                      <Heart className="w-3.5 h-3.5" fill="currentColor" />
                    </span>
                  )}

                  {!massMode && (
                    <button
                      type="button"
                      disabled={quickAddingId === card.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        quickAddOne(card);
                      }}
                      title={`Quick-add +1 ${card.name} to My Collection`}
                      aria-label={`Quick-add 1 ${card.name}`}
                      className="absolute top-1.5 right-1.5 px-2 py-1 rounded-full text-[11px] font-extrabold inline-flex items-center gap-0.5 shadow-lg ring-1 ring-white/50 active:scale-95 transition-transform"
                      style={{
                        backgroundColor: "var(--accent)",
                        color: "var(--accent-fg)",
                      }}
                    >
                      <Plus className="w-3 h-3 stroke-[3]" />
                      <span>1</span>
                    </button>
                  )}
                </div>

                <div className="px-0.5">
                  <div className="font-semibold text-xs sm:text-sm truncate flex items-center gap-1">
                    {card.types && card.types.length > 0 && (
                      <EnergyOrb type={card.types[0]} size="xs" />
                    )}
                    <span className="truncate">{card.name}</span>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="text-[11px] truncate"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {card.setName} · #{card.localId}
                    </span>
                    {card.pricing?.avgGbp !== null &&
                      card.pricing?.avgGbp !== undefined && (
                        <span
                          className="text-[11px] font-bold shrink-0"
                          style={{ color: "var(--success)" }}
                          title={`Min ${formatGbp(card.pricing.lowGbp)} · Avg ${formatGbp(card.pricing.avgGbp)} · Max ${formatGbp(card.pricing.highGbp)}`}
                        >
                          {formatGbp(card.pricing.avgGbp)}
                        </span>
                      )}
                  </div>
                </div>

                {/* Per-Card Quantity Stepper when selected in Mass Select mode */}
                {massMode && isPicked && (
                  <div
                    className="flex items-center justify-between gap-1 pt-1 border-t"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        adjustSelectedQty(card.id, -1);
                      }}
                      className="w-8 h-8 rounded-lg border flex items-center justify-center active:scale-95"
                      style={{ backgroundColor: "var(--surface-2)" }}
                      aria-label={`Decrease quantity for ${card.name}`}
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span
                      className="text-xs font-extrabold px-1"
                      style={{ color: "var(--accent)" }}
                    >
                      Add {pickedQty}×
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        adjustSelectedQty(card.id, 1);
                      }}
                      className="w-8 h-8 rounded-lg border flex items-center justify-center active:scale-95"
                      style={{
                        backgroundColor: "var(--accent)",
                        color: "var(--accent-fg)",
                        borderColor: "var(--accent)",
                      }}
                      aria-label={`Increase quantity for ${card.name}`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination ONLY shown when viewing All UK Sets without Display All */}
      {showPagination && (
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

      {/* Floating Mass Action Bar (Mobile & Desktop friendly) */}
      {massMode && selectedCount > 0 && (
        <div className="fixed bottom-20 md:bottom-5 left-3 right-3 md:left-72 md:right-8 z-40">
          <div
            className="max-w-4xl mx-auto rounded-2xl border shadow-2xl p-3.5 flex flex-wrap items-center justify-between gap-2.5"
            style={{
              backgroundColor: "var(--surface)",
              borderColor: "var(--accent)",
            }}
          >
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className="font-bold px-2.5 py-1 rounded-full"
                style={{
                  backgroundColor: "var(--accent-soft)",
                  color: "var(--accent)",
                }}
              >
                {selectedCount} {selectedCount === 1 ? "card" : "cards"}
                {totalSelectedCopies !== selectedCount
                  ? ` (${totalSelectedCopies} copies)`
                  : ""}
              </span>

              <select
                value={bulkVariant}
                onChange={(e) =>
                  setBulkVariant(
                    e.target.value as
                      | "normal"
                      | "reverse"
                      | "holo"
                      | "promo"
                      | "firstEdition"
                      | "stamped"
                  )
                }
                className="rounded-lg border px-2 py-1.5 text-xs"
                style={{ backgroundColor: "var(--surface-2)" }}
                aria-label="Bulk variant"
              >
                <option value="normal">Normal</option>
                <option value="reverse">Reverse Holo</option>
                <option value="holo">Holo</option>
                <option value="promo">Promo</option>
                <option value="firstEdition">1st Edition</option>
                <option value="stamped">Stamped</option>
              </select>

              <select
                value={bulkCondition}
                onChange={(e) =>
                  setBulkCondition(
                    e.target.value as "NM" | "LP" | "MP" | "HP" | "DMG"
                  )
                }
                className="rounded-lg border px-2 py-1.5 text-xs"
                style={{ backgroundColor: "var(--surface-2)" }}
                aria-label="Bulk condition"
              >
                <option value="NM">NM</option>
                <option value="LP">LP</option>
                <option value="MP">MP</option>
                <option value="HP">HP</option>
                <option value="DMG">DMG</option>
              </select>

              <input
                type="number"
                min={1}
                max={99}
                value={bulkQty}
                onChange={(e) =>
                  setBulkQty(Math.max(1, Number(e.target.value) || 1))
                }
                className="w-14 rounded-lg border px-2 py-1.5 text-xs text-center"
                style={{ backgroundColor: "var(--surface-2)" }}
                title="Default quantity for newly selected cards"
                aria-label="Default bulk quantity"
              />

              {customCollections.length > 0 && (
                <select
                  value={bulkCustomColId}
                  onChange={(e) => setBulkCustomColId(e.target.value)}
                  className="rounded-lg border px-2 py-1.5 text-xs max-w-[160px]"
                  style={{ backgroundColor: "var(--surface-2)" }}
                  aria-label="Target custom collection"
                >
                  <option value="">Main Binder</option>
                  {customCollections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}

              <label className="inline-flex items-center gap-1 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={bulkExcludeDecks}
                  onChange={(e) => setBulkExcludeDecks(e.target.checked)}
                  className="w-3.5 h-3.5"
                />
                <span>No Decks</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={markSelectedOwned}
                disabled={bulkSaving}
                className="btn-primary text-xs inline-flex items-center gap-1.5 px-3.5"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>
                  {bulkSaving
                    ? "Saving..."
                    : totalSelectedCopies !== selectedCount
                      ? `Mark ${totalSelectedCopies} Copies Owned`
                      : `Mark ${selectedCount} Owned`}
                </span>
              </button>

              <button
                onClick={addSelectedToWishlist}
                disabled={bulkSaving}
                className="btn-secondary text-xs inline-flex items-center gap-1 px-2.5"
                title="Add selected cards to Wishlist"
              >
                <Heart className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={clearSelection}
                className="btn-secondary text-xs px-2.5"
                title="Clear selection"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedCard && (
        <CardDetailModal
          card={selectedCard}
          onClose={() => setSelectedCard(null)}
          onUpdated={loadCards}
        />
      )}

      {showAddPromoModal && sets.length > 0 && (
        <AddPromoCardModal
          sets={sets}
          defaultSetId={setId}
          onClose={() => setShowAddPromoModal(false)}
          onCreated={(msg) => {
            showToast(msg);
            loadCards();
          }}
        />
      )}
    </div>
  );
}
