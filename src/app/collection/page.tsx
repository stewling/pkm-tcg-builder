"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Award,
  Camera,
  FolderHeart,
  Ghost,
  Grid3X3,
  LayoutList,
  Lock,
  Minus,
  Package,
  PackageOpen,
  Plus,
  Receipt,
  Search,
  Star,
  Trash2,
  TrendingUp,
  Unlock,
} from "lucide-react";
import {
  CardDetailModal,
  type ExplorerCard,
} from "@/components/CardDetailModal";
import { EnergyOrb } from "@/components/EnergyBadge";
import { HoloCard, isCardHolographic } from "@/components/HoloCard";
import { SlabFrame } from "@/components/SlabFrame";
import {
  SealedPortfolioTab,
  type SealedItemRow,
  type SealedSummary,
} from "@/components/SealedPortfolioTab";
import { SoldLedgerTab } from "@/components/SoldLedgerTab";
import {
  PortfolioInsightsPanel,
  type PriceMoverItem,
  type SetBreakdownItem,
} from "@/components/PortfolioInsightsPanel";
import { GhostSetBinderView } from "@/components/GhostSetBinderView";
import type { RealisedLedgerSummary } from "@/lib/collector-utils";
import { formatGbp, type ValuationSummary } from "@/lib/pricing";
import type {
  CardAbility,
  CardAttack,
  CardPriceRange,
  CardPricing,
} from "@/db/schema";

interface CollectionItemRow {
  id: string;
  cardId: string;
  customCollectionId: string | null;
  customCollectionName: string | null;
  customCollectionExcludesDecks: boolean | null;
  cardName: string;
  localId: string;
  setId: string;
  setName: string;
  setSeries: string;
  setReleaseDate?: string;
  ptcgoCode?: string | null;
  supertype?: string;
  subtypes?: string[];
  hp?: number | null;
  types?: string[];
  evolvesFrom?: string | null;
  abilities?: CardAbility[];
  attacks?: CardAttack[];
  retreatCost?: number | null;
  regulationMark?: string | null;
  rarity?: string | null;
  roleTags?: string[];
  rulesText?: string | null;
  updatedAt?: string;
  variant: string;
  condition: string;
  language?: string;
  isGraded: boolean;
  isFavorite: boolean;
  excludeFromDecks: boolean;
  isPackPull?: boolean;
  isDeckExcluded: boolean;
  gradingCompany: string | null;
  gradeValue: string | null;
  certNumber?: string | null;
  slabValueGbp?: number | null;
  quantity: number;
  forTradeQty: number;
  binderTag: string;
  thumbUrl: string;
  highResUrl?: string;
  pricing?: CardPricing | null;
  unitPrice?: CardPriceRange | null;
  totalAvgGbp?: number | null;
  paidUnitGbp?: number | null;
  paidTotalGbp?: number | null;
  gainLossGbp?: number | null;
}

interface ValueSnapshotPoint {
  date: string;
  avgGbp: number;
  paidGbp: number;
  totalCards: number;
}

interface TopValuableItem {
  id: string;
  cardId: string;
  cardName: string;
  setName: string;
  localId: string;
  variant: string;
  isGraded: boolean;
  gradingCompany: string | null;
  gradeValue: string | null;
  quantity: number;
  unitAvgGbp: number;
  totalAvgGbp: number;
  paidUnitGbp: number | null;
  gainLossGbp: number | null;
  thumbUrl: string;
}

interface CustomCollectionRow {
  id: string;
  name: string;
  description: string;
  excludeFromDecks: boolean;
  entryCount: number;
  totalCards: number;
  valuation?: ValuationSummary;
}

interface SetProgressRow {
  id: string;
  name: string;
  series: string;
  releaseDate: string;
  ptcgoCode: string;
  logoSrc: string;
  standardTotal: number;
  masterTotal: number;
  standardOwned: number;
  masterOwned: number;
  totalQty: number;
}

export default function CollectionPage() {
  const [tab, setTab] = useState<
    "cards" | "favorites" | "custom" | "sealed" | "ledger" | "sets"
  >("cards");
  const [binderSetFilter, setBinderSetFilter] = useState<string>("");
  const [showGhostSlots, setShowGhostSlots] = useState(false);
  const [chartRange, setChartRange] = useState<"1W" | "1M" | "3M" | "ALL">("ALL");
  const [sealedItems, setSealedItems] = useState<SealedItemRow[]>([]);
  const [sealedSummary, setSealedSummary] = useState<SealedSummary>({
    totalItems: 0,
    totalQty: 0,
    totalEstGbp: 0,
    totalPaidGbp: 0,
    gainLossGbp: null,
    gainLossPct: null,
  });
  const [items, setItems] = useState<CollectionItemRow[]>([]);
  const [summary, setSummary] = useState<{
    totalCards: number;
    playableCards: number;
    gradedSlabs: number;
    collectorOnlyCards: number;
    favoritesCount: number;
    uniqueCards: number;
    valuation?: ValuationSummary;
    paidSummary?: {
      totalPaidGbp: number;
      trackedMarketGbp: number;
      paidTrackedItems: number;
      packPullCount?: number;
      gainLossGbp: number | null;
      gainLossPct: number | null;
    };
    valueHistory?: ValueSnapshotPoint[];
    topValuableCards?: TopValuableItem[];
    setValueBreakdown?: SetBreakdownItem[];
    biggestMovers?: { gainers: PriceMoverItem[]; losers: PriceMoverItem[] };
    realisedSummary?: RealisedLedgerSummary;
  }>({
    totalCards: 0,
    playableCards: 0,
    gradedSlabs: 0,
    collectorOnlyCards: 0,
    favoritesCount: 0,
    uniqueCards: 0,
  });
  const [customCols, setCustomCols] = useState<CustomCollectionRow[]>([]);
  const [activeCustomColId, setActiveCustomColId] = useState<string>("");
  const [newColName, setNewColName] = useState("");
  const [newColDesc, setNewColDesc] = useState("");
  const [newColExcludeDecks, setNewColExcludeDecks] = useState(true);

  const [sets, setSets] = useState<SetProgressRow[]>([]);
  const [setMode, setSetMode] = useState<"standard" | "master">("standard");
  const [q, setQ] = useState("");
  const [playFilter, setPlayFilter] = useState<
    "all" | "playable" | "collector_only" | "graded" | "pack_pull" | "purchased"
  >("all");
  const [sortBy, setSortBy] = useState<
    | "added_desc"
    | "set_order"
    | "name_asc"
    | "type"
    | "qty_desc"
    | "value_desc"
    | "rarity"
  >("added_desc");
  const [groupBy, setGroupBy] = useState<
    "none" | "set" | "custom" | "type" | "supertype" | "binder"
  >("none");
  const [viewMode, setViewMode] = useState<"list" | "binder">("binder");
  const [inspectCard, setInspectCard] = useState<ExplorerCard | null>(null);
  const [showTopValuable, setShowTopValuable] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadCollection = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());

      const res = await fetch(`/api/collection?${params.toString()}`);
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.items ?? []);
      setSummary(
        data.summary ?? {
          totalCards: 0,
          playableCards: 0,
          gradedSlabs: 0,
          collectorOnlyCards: 0,
          favoritesCount: 0,
          uniqueCards: 0,
        }
      );
    } finally {
      setLoading(false);
    }
  }, [q]);

  const loadCustomCollections = useCallback(async () => {
    const res = await fetch("/api/custom-collections");
    if (res.ok) {
      const data = await res.json();
      setCustomCols(data.collections ?? []);
    }
  }, []);

  const loadSets = useCallback(async () => {
    const res = await fetch("/api/cards/sets");
    if (res.ok) {
      const data = await res.json();
      setSets(data.sets ?? []);
    }
  }, []);

  const loadSealed = useCallback(async () => {
    const res = await fetch("/api/sealed");
    if (res.ok) {
      const data = await res.json();
      setSealedItems(data.items ?? []);
      if (data.summary) setSealedSummary(data.summary);
    }
  }, []);

  useEffect(() => {
    loadCollection();
    loadCustomCollections();
    loadSets();
    loadSealed();
  }, [loadCollection, loadCustomCollections, loadSets, loadSealed]);

  const patchItem = async (payload: Record<string, unknown>) => {
    await fetch("/api/collection", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    loadCollection();
    loadCustomCollections();
    loadSets();
  };

  const adjustQty = async (item: CollectionItemRow, delta: number) => {
    const next = Math.max(0, item.quantity + delta);
    await patchItem({ id: item.id, quantity: next });
  };

  const removeItem = async (id: string) => {
    await fetch(`/api/collection?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    loadCollection();
    loadCustomCollections();
    loadSets();
  };

  const createCustomCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newColName.trim()) return;
    const res = await fetch("/api/custom-collections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newColName.trim(),
        description: newColDesc.trim(),
        excludeFromDecks: newColExcludeDecks,
      }),
    });
    if (res.ok) {
      setNewColName("");
      setNewColDesc("");
      setNewColExcludeDecks(true);
      await loadCustomCollections();
    }
  };

  const toggleCustomColDeckRule = async (col: CustomCollectionRow) => {
    await fetch("/api/custom-collections", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: col.id,
        excludeFromDecks: !col.excludeFromDecks,
      }),
    });
    await loadCustomCollections();
    await loadCollection();
  };

  const deleteCustomCollection = async (id: string) => {
    await fetch(`/api/custom-collections?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (activeCustomColId === id) setActiveCustomColId("");
    await loadCustomCollections();
    await loadCollection();
  };

  const filteredItems = useMemo(() => {
    return items.filter((it) => {
      if (tab === "favorites" && !it.isFavorite) return false;
      if (binderSetFilter && it.setId !== binderSetFilter) return false;
      if (activeCustomColId && it.customCollectionId !== activeCustomColId) {
        return false;
      }
      if (playFilter === "playable" && it.isDeckExcluded) return false;
      if (playFilter === "collector_only" && !it.isDeckExcluded) return false;
      if (playFilter === "graded" && !it.isGraded) return false;
      if (playFilter === "pack_pull" && !it.isPackPull) return false;
      if (
        playFilter === "purchased" &&
        (it.isPackPull ||
          it.paidUnitGbp === null ||
          it.paidUnitGbp === undefined)
      ) {
        return false;
      }
      return true;
    });
  }, [items, tab, activeCustomColId, playFilter, binderSetFilter]);

  const sortedItems = useMemo(() => {
    const numVal = (localId: string) => {
      const n = Number.parseInt(localId.replace(/[^0-9]/g, ""), 10);
      return Number.isFinite(n) ? n : 999999;
    };
    const primaryType = (it: CollectionItemRow) =>
      it.types && it.types.length > 0 ? it.types[0] : it.supertype || "Other";

    return [...filteredItems].sort((a, b) => {
      switch (sortBy) {
        case "set_order": {
          const dA = a.setReleaseDate ?? "";
          const dB = b.setReleaseDate ?? "";
          if (dA !== dB) return dB.localeCompare(dA);
          if (a.setName !== b.setName) return a.setName.localeCompare(b.setName);
          const nDiff = numVal(a.localId) - numVal(b.localId);
          if (nDiff !== 0) return nDiff;
          return a.localId.localeCompare(b.localId);
        }
        case "name_asc":
          return a.cardName.localeCompare(b.cardName);
        case "type": {
          const tDiff = primaryType(a).localeCompare(primaryType(b));
          if (tDiff !== 0) return tDiff;
          return a.cardName.localeCompare(b.cardName);
        }
        case "qty_desc":
          if (b.quantity !== a.quantity) return b.quantity - a.quantity;
          return a.cardName.localeCompare(b.cardName);
        case "value_desc": {
          const vA = a.totalAvgGbp ?? a.unitPrice?.avgGbp ?? -1;
          const vB = b.totalAvgGbp ?? b.unitPrice?.avgGbp ?? -1;
          if (vB !== vA) return vB - vA;
          return a.cardName.localeCompare(b.cardName);
        }
        case "rarity": {
          const rA = a.rarity || "zzz";
          const rB = b.rarity || "zzz";
          if (rA !== rB) return rA.localeCompare(rB);
          return a.cardName.localeCompare(b.cardName);
        }
        case "added_desc":
        default: {
          const tA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
          const tB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
          return tB - tA;
        }
      }
    });
  }, [filteredItems, sortBy]);

  const groupedItems = useMemo(() => {
    if (groupBy === "none") {
      return [{ heading: null as string | null, rows: sortedItems }];
    }
    const map = new Map<string, CollectionItemRow[]>();
    for (const item of sortedItems) {
      let key = "Other";
      if (groupBy === "set") {
        key = `${item.setName}${item.setSeries ? ` (${item.setSeries})` : ""}`;
      } else if (groupBy === "custom") {
        key = item.customCollectionName || "General Binder (No Custom Collection)";
      } else if (groupBy === "type") {
        key =
          item.types && item.types.length > 0
            ? item.types[0]
            : item.supertype || "Trainer / Energy";
      } else if (groupBy === "supertype") {
        key = item.supertype || "Other";
      } else if (groupBy === "binder") {
        key = item.binderTag?.trim() || "Untagged Binder";
      }
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return Array.from(map.entries()).map(([heading, rows]) => ({
      heading,
      rows,
    }));
  }, [sortedItems, groupBy]);

  const openInspectModal = (item: CollectionItemRow) => {
    setInspectCard({
      id: item.cardId,
      setId: item.setId,
      setName: item.setName,
      setSeries: item.setSeries,
      setReleaseDate: item.setReleaseDate ?? null,
      ptcgoCode: item.ptcgoCode ?? null,
      localId: item.localId,
      name: item.cardName,
      supertype: item.supertype ?? "Pokemon",
      subtypes: item.subtypes ?? [],
      hp: item.hp ?? null,
      types: item.types ?? [],
      evolvesFrom: item.evolvesFrom ?? null,
      abilities: item.abilities ?? [],
      attacks: item.attacks ?? [],
      retreatCost: item.retreatCost ?? null,
      regulationMark: item.regulationMark ?? null,
      rarity: item.rarity ?? null,
      roleTags: item.roleTags ?? [],
      rulesText: item.rulesText ?? null,
      thumbUrl: item.thumbUrl,
      highResUrl: item.highResUrl || item.thumbUrl,
      pricing: item.pricing ?? null,
      ownedUngraded: item.isGraded ? 0 : item.quantity,
      ownedGraded: item.isGraded ? item.quantity : 0,
    });
  };

  const renderCardTile = (item: CollectionItemRow) => (
    <div key={item.id} className="card-surface p-3 flex gap-3 items-start">
      <button
        type="button"
        onClick={() => openInspectModal(item)}
        className="shrink-0 rounded-lg overflow-hidden focus:outline-none focus:ring-2"
        title="Tap to inspect card details"
      >
        <img
          src={item.thumbUrl}
          alt={item.cardName}
          loading="lazy"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = "/card-placeholder.svg";
          }}
          className="w-16 aspect-[245/342] rounded-lg object-cover bg-black/20 hover:scale-[1.03] transition-transform"
        />
      </button>
      <div className="flex-1 min-w-0 space-y-1.5">
        <div className="flex items-start justify-between gap-1.5">
          <button
            type="button"
            onClick={() => openInspectModal(item)}
            className="min-w-0 text-left hover:opacity-85 transition-opacity"
          >
            <div className="font-bold text-sm truncate flex items-center gap-1.5">
              {item.types && item.types.length > 0 && (
                <EnergyOrb type={item.types[0]} size="xs" />
              )}
              <span className="truncate">{item.cardName}</span>
            </div>
            <div
              className="text-xs truncate"
              style={{ color: "var(--text-muted)" }}
            >
              {item.setName} · #{item.localId}
            </div>
          </button>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              onClick={() =>
                patchItem({ id: item.id, isFavorite: !item.isFavorite })
              }
              aria-label={
                item.isFavorite ? "Remove from Favourites" : "Add to Favourites"
              }
              title={
                item.isFavorite ? "Favourited" : "Mark as Favourite"
              }
              className="p-1.5 rounded-lg"
              style={{
                color: item.isFavorite ? "#eab308" : "var(--text-muted)",
              }}
            >
              <Star
                className="w-4 h-4"
                fill={item.isFavorite ? "currentColor" : "none"}
              />
            </button>

            {!item.isGraded && !item.customCollectionExcludesDecks && (
              <button
                onClick={() =>
                  patchItem({
                    id: item.id,
                    excludeFromDecks: !item.excludeFromDecks,
                  })
                }
                aria-label="Toggle deck builder lock"
                title={
                  item.excludeFromDecks
                    ? "Collector Only (excluded from Deck Builder) — tap to allow in decks"
                    : "Playable in Deck Builder — tap to lock as Collector Only"
                }
                className="p-1.5 rounded-lg"
                style={{
                  color: item.excludeFromDecks
                    ? "var(--warning)"
                    : "var(--text-muted)",
                }}
              >
                {item.excludeFromDecks ? (
                  <Lock className="w-4 h-4" />
                ) : (
                  <Unlock className="w-4 h-4 opacity-50" />
                )}
              </button>
            )}

            <button
              onClick={() => removeItem(item.id)}
              aria-label="Remove"
              className="p-1.5 rounded-lg opacity-70 hover:opacity-100"
              style={{ color: "var(--danger)" }}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1 text-[11px]">
          <span
            className="px-2 py-0.5 rounded-full capitalize"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            {item.variant}
          </span>
          <span
            className="px-2 py-0.5 rounded-full"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            {item.condition}
          </span>
          {item.language && item.language !== "EN" && (
            <span
              className="px-2 py-0.5 rounded-full font-bold"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              {item.language}
            </span>
          )}
          {item.customCollectionName && (
            <span
              className="px-2 py-0.5 rounded-full font-semibold inline-flex items-center gap-1"
              style={{
                backgroundColor: "var(--accent-soft)",
                color: "var(--accent)",
              }}
            >
              <FolderHeart className="w-3 h-3" />
              {item.customCollectionName}
            </span>
          )}
          {item.isGraded ? (
            <span
              className="px-2 py-0.5 rounded-full font-bold inline-flex items-center gap-0.5"
              style={{
                backgroundColor: "var(--warning)",
                color: "#1c1917",
              }}
              title="Graded cards are collector-only and excluded from the Deck Builder"
            >
              <Award className="w-3 h-3" />
              {item.gradingCompany} {item.gradeValue} · No Decks
            </span>
          ) : item.isDeckExcluded ? (
            <span
              className="px-2 py-0.5 rounded-full font-bold inline-flex items-center gap-0.5"
              style={{
                backgroundColor: "rgba(245, 158, 11, 0.22)",
                color: "var(--warning)",
              }}
              title="Excluded from Deck Builder"
            >
              <Lock className="w-3 h-3" />
              Collector Only
            </span>
          ) : null}
          {item.forTradeQty > 0 && !item.isDeckExcluded && (
            <span
              className="px-2 py-0.5 rounded-full font-semibold"
              style={{
                backgroundColor: "var(--accent-soft)",
                color: "var(--accent)",
              }}
            >
              {item.forTradeQty} For Trade
            </span>
          )}
          {item.isPackPull ? (
            <span
              className="px-2 py-0.5 rounded-full font-semibold inline-flex items-center gap-1"
              style={{
                backgroundColor: "rgba(16,185,129,0.16)",
                color: "var(--success)",
              }}
              title="Pulled from a Booster Pack"
            >
              <PackageOpen className="w-3 h-3" />
              Pack Pull
            </span>
          ) : item.paidUnitGbp !== null && item.paidUnitGbp !== undefined ? (
            <button
              type="button"
              onClick={() => {
                const raw = window.prompt(
                  `Update purchase price paid (£ GBP each) for ${item.cardName} (leave blank to clear):`,
                  String(item.paidUnitGbp)
                );
                if (raw === null) return;
                const trimmed = raw.trim();
                if (!trimmed) {
                  patchItem({ id: item.id, paidGbp: null });
                  return;
                }
                const n = Number.parseFloat(trimmed);
                if (Number.isFinite(n) && n >= 0) {
                  patchItem({ id: item.id, paidGbp: Math.round(n * 100) / 100 });
                }
              }}
              className="px-2 py-0.5 rounded-full font-semibold"
              style={{
                backgroundColor: "var(--surface-2)",
                color:
                  item.gainLossGbp !== null && item.gainLossGbp !== undefined
                    ? item.gainLossGbp >= 0
                      ? "var(--success)"
                      : "var(--danger)"
                    : "var(--text-muted)",
              }}
              title="Tap to edit purchase price paid"
            >
              Paid {formatGbp(item.paidUnitGbp)}
              {item.gainLossGbp !== null && item.gainLossGbp !== undefined
                ? ` (${item.gainLossGbp >= 0 ? "+" : ""}${formatGbp(item.gainLossGbp)})`
                : ""}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                const raw = window.prompt(
                  `Optional purchase price paid (£ GBP each) for ${item.cardName}:`,
                  ""
                );
                if (raw === null || !raw.trim()) return;
                const n = Number.parseFloat(raw.trim());
                if (Number.isFinite(n) && n >= 0) {
                  patchItem({ id: item.id, paidGbp: Math.round(n * 100) / 100 });
                }
              }}
              className="px-2 py-0.5 rounded-full opacity-65 hover:opacity-100"
              style={{ backgroundColor: "var(--surface-2)" }}
              title="Log what you paid for this card or slab to track gain/loss"
            >
              + Paid £
            </button>
          )}
          {item.unitPrice?.avgGbp !== null &&
            item.unitPrice?.avgGbp !== undefined && (
              <span
                className="px-2 py-0.5 rounded-full font-bold"
                style={{
                  backgroundColor: "rgba(16, 185, 129, 0.14)",
                  color: "var(--success)",
                }}
                title={`Min ${formatGbp(item.unitPrice.lowGbp)} · Avg ${formatGbp(item.unitPrice.avgGbp)} · Max ${formatGbp(item.unitPrice.highGbp)}`}
              >
                {formatGbp(item.unitPrice.avgGbp)}
                {item.quantity > 1 && item.totalAvgGbp !== null
                  ? ` (${formatGbp(item.totalAvgGbp)} total)`
                  : ""}
              </span>
            )}
        </div>

        {/* Inline Custom Collection selector + Qty stepper */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => adjustQty(item, -1)}
              className="w-8 h-8 rounded-lg border flex items-center justify-center"
              style={{ backgroundColor: "var(--surface-2)" }}
              aria-label="Decrease quantity"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="w-7 text-center font-bold text-sm">
              {item.quantity}
            </span>
            <button
              onClick={() => adjustQty(item, 1)}
              className="w-8 h-8 rounded-lg border flex items-center justify-center"
              style={{ backgroundColor: "var(--surface-2)" }}
              aria-label="Increase quantity"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {customCols.length > 0 && (
            <select
              value={item.customCollectionId ?? ""}
              onChange={(e) =>
                patchItem({
                  id: item.id,
                  customCollectionId: e.target.value || null,
                })
              }
              className="text-[11px] rounded-lg border px-2 py-1 max-w-[140px]"
              style={{ backgroundColor: "var(--surface-2)" }}
              aria-label="Assign custom collection"
            >
              <option value="">No Custom Col.</option>
              {customCols.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>
    </div>
  );

  const renderBinderPages = (rows: CollectionItemRow[]) => {
    const pages: CollectionItemRow[][] = [];
    for (let i = 0; i < rows.length; i += 9) {
      pages.push(rows.slice(i, i + 9));
    }

    return (
      <div className="space-y-4">
        {pages.map((pageRows, pageIdx) => (
          <div key={pageIdx} className="binder-sheet p-2.5 sm:p-4 space-y-2.5">
            {pages.length > 1 && (
              <div
                className="flex items-center justify-between text-[11px] font-semibold px-1"
                style={{ color: "var(--text-muted)" }}
              >
                <span>Binder Page {pageIdx + 1}</span>
                <span>
                  Pockets {pageIdx * 9 + 1}–{pageIdx * 9 + pageRows.length}
                </span>
              </div>
            )}
            <div className="grid grid-cols-3 gap-2 sm:gap-3.5 max-w-3xl mx-auto">
              {pageRows.map((item) => {
                const holo = isCardHolographic({
                  variant: item.variant,
                  rarity: item.rarity,
                  name: item.cardName,
                  subtypes: item.subtypes,
                });
                return (
                  <div
                    key={item.id}
                    className="binder-pocket p-1.5 sm:p-2 flex flex-col gap-1.5 relative group"
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => openInspectModal(item)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openInspectModal(item);
                        }
                      }}
                      className="relative cursor-pointer focus:outline-none"
                    >
                      {item.isGraded ? (
                        <SlabFrame
                          company={item.gradingCompany}
                          grade={item.gradeValue}
                          cardName={item.cardName}
                          compact
                        >
                          <HoloCard
                            src={item.thumbUrl}
                            alt={item.cardName}
                            holo={holo}
                            tiltMax={8}
                            className="w-full aspect-[245/342] rounded-b-md"
                          >
                            <span
                              className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full text-[10px] sm:text-xs font-extrabold shadow-md ring-1 ring-white/40"
                              style={{
                                backgroundColor: "rgba(15, 23, 42, 0.86)",
                                color: "#ffffff",
                              }}
                            >
                              ×{item.quantity}
                            </span>
                          </HoloCard>
                        </SlabFrame>
                      ) : (
                        <HoloCard
                          src={item.thumbUrl}
                          alt={item.cardName}
                          holo={holo}
                          tiltMax={8}
                          className="w-full aspect-[245/342] rounded-lg"
                        >
                          <span
                            className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full text-[10px] sm:text-xs font-extrabold shadow-md ring-1 ring-white/40"
                            style={{
                              backgroundColor: "rgba(15, 23, 42, 0.86)",
                              color: "#ffffff",
                            }}
                          >
                            ×{item.quantity}
                          </span>

                          {item.isDeckExcluded ? (
                            <span
                              className="absolute bottom-1.5 left-1.5 p-1 rounded-full shadow-md"
                              style={{
                                backgroundColor: "rgba(15, 23, 42, 0.85)",
                                color: "#fbbf24",
                              }}
                              title="Collector Only (not used in decks)"
                            >
                              <Lock className="w-3 h-3" />
                            </span>
                          ) : null}
                        </HoloCard>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          patchItem({ id: item.id, isFavorite: !item.isFavorite });
                        }}
                        aria-label={
                          item.isFavorite
                            ? "Remove from Favourites"
                            : "Add to Favourites"
                        }
                        className="absolute bottom-1.5 right-1.5 z-10 p-1 rounded-full bg-black/70 backdrop-blur-sm shadow-md transition-transform hover:scale-110"
                        style={{
                          color: item.isFavorite ? "#facc15" : "#e2e8f0",
                        }}
                      >
                        <Star
                          className="w-3.5 h-3.5"
                          fill={item.isFavorite ? "currentColor" : "none"}
                        />
                      </button>
                    </div>

                    <div className="px-0.5 flex items-center justify-between gap-1">
                      <div className="min-w-0">
                        <div className="text-[11px] sm:text-xs font-bold truncate">
                          {item.cardName}
                        </div>
                        <div
                          className="text-[10px] truncate flex items-center gap-1"
                          style={{ color: "var(--text-muted)" }}
                        >
                          <span>#{item.localId}</span>
                          {item.unitPrice?.avgGbp !== null &&
                            item.unitPrice?.avgGbp !== undefined && (
                              <span
                                className="font-bold"
                                style={{ color: "var(--success)" }}
                              >
                                · {formatGbp(item.unitPrice.avgGbp)}
                              </span>
                            )}
                        </div>
                      </div>
                      {item.types && item.types.length > 0 && (
                        <EnergyOrb type={item.types[0]} size="xs" />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">My Collection</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Track playable cards, Favourites, Custom Collections (like a Ditto Binder), and graded UK slabs.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/scan"
            className="btn-primary inline-flex items-center gap-1.5 text-sm"
          >
            <Camera className="w-4 h-4" />
            <span>Scan Card</span>
          </Link>
          <Link
            href="/cards"
            className="btn-secondary inline-flex items-center gap-1.5 text-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Add Manually</span>
          </Link>
        </div>
      </div>

      {/* Collectr-Style Portfolio Hero Card (Combined UK Singles + Sealed Value, Trend Chart & Top Cards) */}
      {(() => {
        const singlesAvg = summary.valuation?.avgGbp ?? 0;
        const sealedEst = sealedSummary.totalEstGbp ?? 0;
        const combinedPortfolioGbp = Math.round((singlesAvg + sealedEst) * 100) / 100;

        const totalPaidCombined =
          (summary.paidSummary?.totalPaidGbp ?? 0) +
          (sealedSummary.totalPaidGbp ?? 0);
        const combinedGainLoss =
          totalPaidCombined > 0
            ? Math.round(
                ((summary.paidSummary?.gainLossGbp ?? 0) +
                  (sealedSummary.gainLossGbp ?? 0)) *
                  100
              ) / 100
            : null;
        const combinedGainPct =
          totalPaidCombined > 0 && combinedGainLoss !== null
            ? Math.round((combinedGainLoss / totalPaidCombined) * 1000) / 10
            : null;

        const rawHistory = summary.valueHistory ?? [];
        const cutoffDays =
          chartRange === "1W"
            ? 7
            : chartRange === "1M"
              ? 30
              : chartRange === "3M"
                ? 90
                : 9999;
        const cutoffTime = Date.now() - cutoffDays * 86400_000;
        const filteredHistory =
          chartRange === "ALL"
            ? rawHistory
            : rawHistory.filter(
                (p) => new Date(p.date).getTime() >= cutoffTime
              );
        const chartPts =
          filteredHistory.length >= 2 ? filteredHistory : rawHistory;

        return (
          <div className="card-surface p-4 sm:p-5 space-y-4 overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider opacity-70 flex items-center gap-1.5">
                  <TrendingUp
                    className="w-3.5 h-3.5"
                    style={{ color: "var(--accent)" }}
                  />
                  <span>UK Portfolio Value</span>
                </div>
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <div className="text-3xl sm:text-4xl font-black tracking-tight">
                    {formatGbp(combinedPortfolioGbp)}
                  </div>
                  {combinedGainLoss !== null && (
                    <span
                      className="text-xs font-extrabold px-2.5 py-0.5 rounded-full"
                      style={{
                        backgroundColor:
                          combinedGainLoss >= 0
                            ? "rgba(16,185,129,0.16)"
                            : "rgba(239,68,68,0.16)",
                        color:
                          combinedGainLoss >= 0
                            ? "var(--success)"
                            : "var(--danger)",
                      }}
                    >
                      {combinedGainLoss >= 0 ? "+" : ""}
                      {formatGbp(combinedGainLoss)}
                      {combinedGainPct !== null
                        ? ` (${combinedGainPct >= 0 ? "+" : ""}${combinedGainPct}%)`
                        : ""}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] opacity-80">
                  <span>
                    Singles: <strong>{formatGbp(singlesAvg)}</strong>
                    {summary.valuation?.lowGbp !== null &&
                    summary.valuation?.highGbp !== null &&
                    summary.valuation
                      ? ` (${formatGbp(summary.valuation.lowGbp)}–${formatGbp(summary.valuation.highGbp)})`
                      : ""}
                  </span>
                  {sealedSummary.totalQty > 0 && (
                    <span>
                      · Sealed ({sealedSummary.totalQty}):{" "}
                      <strong>{formatGbp(sealedEst)}</strong>
                    </span>
                  )}
                  {(summary.paidSummary?.packPullCount ?? 0) > 0 && (
                    <span
                      className="font-semibold"
                      style={{ color: "var(--success)" }}
                    >
                      · {summary.paidSummary?.packPullCount} Pack Pulls
                    </span>
                  )}
                  {(summary.realisedSummary?.totalEntries ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => setTab("ledger")}
                      className="font-semibold underline"
                      style={{
                        color:
                          (summary.realisedSummary?.realisedProfitGbp ?? 0) >= 0
                            ? "var(--success)"
                            : "var(--danger)",
                      }}
                    >
                      · Realised:{" "}
                      {summary.realisedSummary?.realisedProfitGbp !== null &&
                      summary.realisedSummary?.realisedProfitGbp !== undefined
                        ? `${summary.realisedSummary.realisedProfitGbp >= 0 ? "+" : ""}${formatGbp(summary.realisedSummary.realisedProfitGbp)}`
                        : formatGbp(summary.realisedSummary?.totalNetProceedsGbp ?? 0)}
                    </button>
                  )}
                </div>
              </div>

              {/* Chart Timeframe Selector */}
              {rawHistory.length >= 2 && (
                <div
                  className="inline-flex rounded-xl p-0.5 border text-[11px] font-bold"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  {(["1W", "1M", "3M", "ALL"] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setChartRange(r)}
                      className="px-2.5 py-1 rounded-lg transition-colors"
                      style={
                        chartRange === r
                          ? {
                              backgroundColor: "var(--accent)",
                              color: "var(--accent-fg)",
                            }
                          : { color: "var(--text-muted)" }
                      }
                    >
                      {r}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Smooth Gradient Portfolio Area Chart */}
            {chartPts.length >= 2 && (() => {
              const vals = chartPts.map((p) => p.avgGbp);
              const minV = Math.min(...vals);
              const maxV = Math.max(...vals);
              const span = Math.max(0.01, maxV - minV);
              const W = 420;
              const H = 82;
              const coords = chartPts.map((p, i) => {
                const x = (i / (chartPts.length - 1)) * (W - 12) + 6;
                const y = H - 10 - ((p.avgGbp - minV) / span) * (H - 22);
                return { x, y };
              });
              const linePts = coords
                .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
                .join(" ");
              const areaPts = `${coords[0].x.toFixed(1)},${H} ${linePts} ${coords[coords.length - 1].x.toFixed(1)},${H}`;
              const first = chartPts[0];
              const last = chartPts[chartPts.length - 1];
              const delta =
                Math.round((last.avgGbp - first.avgGbp) * 100) / 100;
              const lineColor =
                delta >= 0 ? "var(--success)" : "var(--danger)";

              return (
                <div
                  className="p-3 rounded-xl space-y-1.5"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  <svg
                    viewBox={`0 0 ${W} ${H}`}
                    className="w-full h-20 overflow-visible"
                    aria-label="Collection value over time"
                  >
                    <defs>
                      <linearGradient
                        id="portfolioAreaGrad"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor={lineColor}
                          stopOpacity="0.28"
                        />
                        <stop
                          offset="100%"
                          stopColor={lineColor}
                          stopOpacity="0.02"
                        />
                      </linearGradient>
                    </defs>
                    <polygon points={areaPts} fill="url(#portfolioAreaGrad)" />
                    <polyline
                      fill="none"
                      stroke={lineColor}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={linePts}
                    />
                    <circle
                      cx={coords[coords.length - 1].x}
                      cy={coords[coords.length - 1].y}
                      r="3.5"
                      fill={lineColor}
                    />
                  </svg>
                  <div className="flex items-center justify-between text-[10px] opacity-75">
                    <span>
                      {first.date}: {formatGbp(first.avgGbp)}
                    </span>
                    <span className="font-bold" style={{ color: lineColor }}>
                      {delta >= 0 ? "+" : ""}
                      {formatGbp(delta)} ({chartRange})
                    </span>
                    <span>
                      {last.date}: {formatGbp(last.avgGbp)}
                    </span>
                  </div>
                </div>
              );
            })()}

            {/* Compact Portfolio Sub-Stats Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div
                className="p-2.5 rounded-xl"
                style={{ backgroundColor: "var(--surface-2)" }}
              >
                <div className="text-[10px] opacity-70">Total Cards</div>
                <div className="text-base font-extrabold mt-0.5">
                  {summary.totalCards.toLocaleString()}
                </div>
              </div>
              <div
                className="p-2.5 rounded-xl"
                style={{ backgroundColor: "var(--surface-2)" }}
              >
                <div className="text-[10px] opacity-70">Playable in Decks</div>
                <div
                  className="text-base font-extrabold mt-0.5"
                  style={{ color: "var(--success)" }}
                >
                  {summary.playableCards.toLocaleString()}
                </div>
              </div>
              <div
                className="p-2.5 rounded-xl"
                style={{ backgroundColor: "var(--surface-2)" }}
              >
                <div className="text-[10px] opacity-70">
                  Collector / Graded
                </div>
                <div
                  className="text-base font-extrabold mt-0.5"
                  style={{ color: "var(--warning)" }}
                >
                  {summary.collectorOnlyCards.toLocaleString()}
                </div>
              </div>
              <div
                className="p-2.5 rounded-xl"
                style={{ backgroundColor: "var(--surface-2)" }}
              >
                <div className="text-[10px] opacity-70">Favourites</div>
                <div
                  className="text-base font-extrabold mt-0.5"
                  style={{ color: "#eab308" }}
                >
                  {summary.favoritesCount.toLocaleString()}
                </div>
              </div>
            </div>

            {/* Swipeable Top Valuable Cards Carousel (Collectr Style) */}
            {summary.topValuableCards && summary.topValuableCards.length > 0 && (
              <div className="space-y-2 pt-1 border-t">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold flex items-center gap-1.5">
                    <Award className="w-4 h-4" style={{ color: "#eab308" }} />
                    <span>Top Valuable Cards &amp; Slabs</span>
                  </div>
                  {summary.topValuableCards.length > 4 && (
                    <button
                      type="button"
                      onClick={() => setShowTopValuable((v) => !v)}
                      className="text-[11px] font-semibold underline"
                      style={{ color: "var(--accent)" }}
                    >
                      {showTopValuable
                        ? "Compact Carousel"
                        : `Expand Top ${summary.topValuableCards.length}`}
                    </button>
                  )}
                </div>

                {showTopValuable ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {summary.topValuableCards.map((tc, idx) => {
                      const fullItem = items.find((i) => i.id === tc.id);
                      return (
                        <button
                          key={tc.id}
                          type="button"
                          onClick={() => fullItem && openInspectModal(fullItem)}
                          className="w-full p-2 rounded-xl flex items-center gap-2.5 text-left hover:opacity-85 transition-opacity"
                          style={{ backgroundColor: "var(--surface-2)" }}
                        >
                          <span className="text-[11px] font-extrabold opacity-60 w-4 text-center">
                            {idx + 1}
                          </span>
                          <img
                            src={tc.thumbUrl}
                            alt={tc.cardName}
                            className="w-8 aspect-[245/342] rounded object-cover shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold truncate">
                              {tc.cardName}
                              {tc.isGraded
                                ? ` (${tc.gradingCompany} ${tc.gradeValue})`
                                : ""}
                            </div>
                            <div className="text-[10px] opacity-70 truncate">
                              {tc.setName} · #{tc.localId} · ×{tc.quantity}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div
                              className="text-xs font-extrabold"
                              style={{ color: "var(--success)" }}
                            >
                              {formatGbp(tc.unitAvgGbp)}
                            </div>
                            {tc.paidUnitGbp !== null && (
                              <div className="text-[10px] opacity-70">
                                Paid {formatGbp(tc.paidUnitGbp)}
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex gap-2.5 overflow-x-auto pb-1 snap-x">
                    {summary.topValuableCards.slice(0, 8).map((tc, idx) => {
                      const fullItem = items.find((i) => i.id === tc.id);
                      return (
                        <button
                          key={tc.id}
                          type="button"
                          onClick={() => fullItem && openInspectModal(fullItem)}
                          className="snap-start shrink-0 w-36 p-2 rounded-xl border text-left hover:opacity-90 transition-opacity space-y-1.5"
                          style={{ backgroundColor: "var(--surface-2)" }}
                        >
                          <div className="flex items-center gap-2">
                            <img
                              src={tc.thumbUrl}
                              alt={tc.cardName}
                              className="w-9 aspect-[245/342] rounded object-cover shrink-0 shadow"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-[10px] font-bold opacity-60">
                                #{idx + 1}
                              </div>
                              <div
                                className="text-xs font-extrabold"
                                style={{ color: "var(--success)" }}
                              >
                                {formatGbp(tc.unitAvgGbp)}
                              </div>
                              {tc.isGraded && (
                                <div className="text-[9px] font-bold text-amber-400">
                                  {tc.gradingCompany} {tc.gradeValue}
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="text-[11px] font-bold truncate">
                            {tc.cardName}
                          </div>
                          <div className="text-[10px] opacity-70 truncate">
                            {tc.setName}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Portfolio Insights: Set Value Breakdown, 30-Day Movers & Public Trade Link */}
      <PortfolioInsightsPanel
        setBreakdown={summary.setValueBreakdown ?? []}
        movers={summary.biggestMovers ?? { gainers: [], losers: [] }}
        onSelectSet={(sid) => {
          setTab("cards");
          setBinderSetFilter(sid);
          setViewMode("binder");
        }}
      />

      {/* Mode Switcher + Backup Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex flex-wrap rounded-xl p-1 border gap-1"
          style={{ backgroundColor: "var(--surface)" }}
        >
          <button
            onClick={() => {
              setTab("cards");
              setActiveCustomColId("");
            }}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold"
            style={{
              backgroundColor:
                tab === "cards" ? "var(--accent)" : "transparent",
              color: tab === "cards" ? "var(--accent-fg)" : "var(--text)",
            }}
          >
            My Binder ({items.length})
          </button>
          <button
            onClick={() => {
              setTab("favorites");
              setActiveCustomColId("");
            }}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1"
            style={{
              backgroundColor:
                tab === "favorites" ? "var(--accent)" : "transparent",
              color: tab === "favorites" ? "var(--accent-fg)" : "var(--text)",
            }}
          >
            <Star className="w-3.5 h-3.5" />
            <span>Favourites ({summary.favoritesCount})</span>
          </button>
          <button
            onClick={() => setTab("custom")}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1"
            style={{
              backgroundColor:
                tab === "custom" ? "var(--accent)" : "transparent",
              color: tab === "custom" ? "var(--accent-fg)" : "var(--text)",
            }}
          >
            <FolderHeart className="w-3.5 h-3.5" />
            <span>Custom ({customCols.length})</span>
          </button>
          <button
            onClick={() => setTab("sealed")}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1"
            style={{
              backgroundColor:
                tab === "sealed" ? "var(--accent)" : "transparent",
              color: tab === "sealed" ? "var(--accent-fg)" : "var(--text)",
            }}
          >
            <Package className="w-3.5 h-3.5" />
            <span>Sealed ({sealedSummary.totalQty})</span>
          </button>
          <button
            onClick={() => setTab("ledger")}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1"
            style={{
              backgroundColor:
                tab === "ledger" ? "var(--accent)" : "transparent",
              color: tab === "ledger" ? "var(--accent-fg)" : "var(--text)",
            }}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>
              Sold / Traded ({summary.realisedSummary?.totalEntries ?? 0})
            </span>
          </button>
          <button
            onClick={() => setTab("sets")}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold"
            style={{
              backgroundColor: tab === "sets" ? "var(--accent)" : "transparent",
              color: tab === "sets" ? "var(--accent-fg)" : "var(--text)",
            }}
          >
            Set Progress ({sets.length})
          </button>
        </div>
      </div>

      {/* TAB: SEALED PRODUCTS */}
      {tab === "sealed" && (
        <SealedPortfolioTab
          items={sealedItems}
          summary={sealedSummary}
          sets={sets.map((s) => ({ id: s.id, name: s.name }))}
          onRefresh={loadSealed}
        />
      )}

      {/* TAB: SOLD / TRADED LEDGER */}
      {tab === "ledger" && (
        <SoldLedgerTab onChanged={loadCollection} />
      )}

      {/* TAB: CUSTOM COLLECTIONS */}
      {tab === "custom" && (
        <div className="space-y-4">
          <form
            onSubmit={createCustomCollection}
            className="card-surface p-4 space-y-3"
          >
            <div className="font-bold text-sm flex items-center gap-2">
              <FolderHeart
                className="w-4 h-4"
                style={{ color: "var(--accent)" }}
              />
              <span>Create a Custom Collection / Binder</span>
            </div>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              Organise themed binders (e.g. &ldquo;Ditto Collection&rdquo;, &ldquo;Eeveelutions&rdquo;, &ldquo;Display Frame&rdquo;). Cards inside still appear in your main My Collection binder!
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                maxLength={60}
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                placeholder="Collection name (e.g. Ditto Collection)"
                className="input-field text-sm"
              />
              <input
                type="text"
                maxLength={240}
                value={newColDesc}
                onChange={(e) => setNewColDesc(e.target.value)}
                placeholder="Optional note (e.g. Every UK Ditto printing)"
                className="input-field text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={newColExcludeDecks}
                  onChange={(e) => setNewColExcludeDecks(e.target.checked)}
                  className="w-4 h-4"
                />
                <Lock className="w-3.5 h-3.5" />
                <span className="font-medium">
                  Collector Only — Do not use cards in this collection for Deck Building
                </span>
              </label>

              <button type="submit" className="btn-primary text-xs px-4">
                Create Collection
              </button>
            </div>
          </form>

          {customCols.length === 0 ? (
            <div className="card-surface p-8 text-center text-xs opacity-75">
              No custom collections yet — create one above (like a Ditto Collection), then assign cards from your Binder or UK Card Explorer!
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {customCols.map((col) => {
                const isSelected = activeCustomColId === col.id;
                return (
                  <div
                    key={col.id}
                    className="card-surface p-4 space-y-3"
                    style={
                      isSelected
                        ? {
                            borderColor: "var(--accent)",
                            boxShadow: "0 0 0 2px var(--accent)",
                          }
                        : undefined
                    }
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        onClick={() =>
                          setActiveCustomColId(isSelected ? "" : col.id)
                        }
                        className="text-left min-w-0 flex-1"
                      >
                        <div className="font-bold text-base truncate">
                          {col.name}
                        </div>
                        {col.description && (
                          <div
                            className="text-xs mt-0.5 line-clamp-2"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {col.description}
                          </div>
                        )}
                      </button>
                      <button
                        onClick={() => deleteCustomCollection(col.id)}
                        className="p-1.5 rounded-lg opacity-70 hover:opacity-100"
                        style={{ color: "var(--danger)" }}
                        title="Delete collection (keeps cards in your main binder)"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="space-y-0.5">
                        <div style={{ color: "var(--text-muted)" }}>
                          {col.entryCount} cards ({col.totalCards} total copies)
                        </div>
                        {col.valuation && col.valuation.pricedCopies > 0 && (
                          <div
                            className="font-bold text-xs"
                            style={{ color: "var(--success)" }}
                            title={`Min ${formatGbp(col.valuation.lowGbp)} – Max ${formatGbp(col.valuation.highGbp)}`}
                          >
                            Est. {formatGbp(col.valuation.avgGbp)}{" "}
                            <span className="font-normal opacity-75">
                              ({formatGbp(col.valuation.lowGbp)}–
                              {formatGbp(col.valuation.highGbp)})
                            </span>
                          </div>
                        )}
                      </div>
                      <button
                        onClick={() => toggleCustomColDeckRule(col)}
                        className="px-2.5 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1 border"
                        style={{
                          backgroundColor: col.excludeFromDecks
                            ? "rgba(245, 158, 11, 0.18)"
                            : "rgba(16, 185, 129, 0.14)",
                          color: col.excludeFromDecks
                            ? "var(--warning)"
                            : "var(--success)",
                        }}
                      >
                        {col.excludeFromDecks ? (
                          <>
                            <Lock className="w-3 h-3" /> Not Used in Decks
                          </>
                        ) : (
                          <>
                            <Unlock className="w-3 h-3" /> Usable in Decks
                          </>
                        )}
                      </button>
                    </div>

                    <button
                      onClick={() =>
                        setActiveCustomColId(isSelected ? "" : col.id)
                      }
                      className="btn-secondary w-full text-xs py-2"
                    >
                      {isSelected ? "Showing Cards Below" : "View Cards in Collection"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {activeCustomColId && (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold">
                  {customCols.find((c) => c.id === activeCustomColId)?.name} (
                  {sortedItems.length})
                </h2>
                <div className="flex items-center gap-2">
                  <div
                    className="inline-flex rounded-xl p-0.5 border"
                    style={{ backgroundColor: "var(--surface-2)" }}
                  >
                    <button
                      onClick={() => setViewMode("list")}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1"
                      style={{
                        backgroundColor:
                          viewMode === "list" ? "var(--accent)" : "transparent",
                        color:
                          viewMode === "list"
                            ? "var(--accent-fg)"
                            : "var(--text)",
                      }}
                    >
                      <LayoutList className="w-3.5 h-3.5" />
                      <span>List</span>
                    </button>
                    <button
                      onClick={() => setViewMode("binder")}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1"
                      style={{
                        backgroundColor:
                          viewMode === "binder"
                            ? "var(--accent)"
                            : "transparent",
                        color:
                          viewMode === "binder"
                            ? "var(--accent-fg)"
                            : "var(--text)",
                      }}
                    >
                      <Grid3X3 className="w-3.5 h-3.5" />
                      <span>9-Pocket</span>
                    </button>
                  </div>
                  <button
                    onClick={() => setActiveCustomColId("")}
                    className="text-xs underline opacity-75"
                  >
                    Close view
                  </button>
                </div>
              </div>
              {sortedItems.length === 0 ? (
                <div className="card-surface p-6 text-center text-xs opacity-75">
                  No cards assigned to this collection yet. Assign cards from My Binder or add them straight from UK Card Explorer!
                </div>
              ) : viewMode === "binder" ? (
                renderBinderPages(sortedItems)
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {sortedItems.map(renderCardTile)}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB: MY BINDER & FAVOURITES */}
      {(tab === "cards" || tab === "favorites") && (
        <div className="space-y-4">
          <div className="card-surface p-3.5 space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 opacity-60 pointer-events-none" />
                <input
                  type="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Filter by card name, set, number, binder tag or custom collection..."
                  className="input-field pl-10 text-sm"
                />
              </div>

              <div
                className="inline-flex rounded-xl p-1 border self-start shrink-0"
                style={{ backgroundColor: "var(--surface-2)" }}
                role="group"
                aria-label="Binder layout"
              >
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
                  style={{
                    backgroundColor:
                      viewMode === "list" ? "var(--accent)" : "transparent",
                    color:
                      viewMode === "list" ? "var(--accent-fg)" : "var(--text)",
                  }}
                >
                  <LayoutList className="w-3.5 h-3.5" />
                  <span>List</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("binder")}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
                  style={{
                    backgroundColor:
                      viewMode === "binder" ? "var(--accent)" : "transparent",
                    color:
                      viewMode === "binder"
                        ? "var(--accent-fg)"
                        : "var(--text)",
                  }}
                >
                  <Grid3X3 className="w-3.5 h-3.5" />
                  <span>9-Pocket Binder</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(
                    e.target.value as
                      | "added_desc"
                      | "set_order"
                      | "name_asc"
                      | "type"
                      | "qty_desc"
                      | "value_desc"
                      | "rarity"
                  )
                }
                className="input-field text-sm"
                aria-label="Sort collection"
              >
                <option value="added_desc">Sort: Recently Added</option>
                <option value="value_desc">Sort: Value (High → Low)</option>
                <option value="set_order">Sort: Set &amp; Number (Binder Order)</option>
                <option value="name_asc">Sort: Card Name (A → Z)</option>
                <option value="type">Sort: Energy Type</option>
                <option value="qty_desc">Sort: Quantity (Most Owned)</option>
                <option value="rarity">Sort: Rarity</option>
              </select>

              <select
                value={groupBy}
                onChange={(e) =>
                  setGroupBy(
                    e.target.value as
                      | "none"
                      | "set"
                      | "custom"
                      | "type"
                      | "supertype"
                      | "binder"
                  )
                }
                className="input-field text-sm"
                aria-label="Group collection"
              >
                <option value="none">Group: Flat List</option>
                <option value="set">Group: By UK Set</option>
                <option value="custom">Group: By Custom Collection</option>
                <option value="type">Group: By Type</option>
                <option value="supertype">Group: By Pokémon / Trainer / Energy</option>
                <option value="binder">Group: By Binder Tag</option>
              </select>

              <select
                value={playFilter}
                onChange={(e) =>
                  setPlayFilter(
                    e.target.value as
                      | "all"
                      | "playable"
                      | "collector_only"
                      | "graded"
                      | "pack_pull"
                      | "purchased"
                  )
                }
                className="input-field text-sm"
                aria-label="Filter deck usability"
              >
                <option value="all">Show: All Owned Cards</option>
                <option value="playable">Show: Playable in Decks Only</option>
                <option value="collector_only">
                  Show: Collector Only / Locked
                </option>
                <option value="graded">Show: Graded Slabs Only</option>
                <option value="pack_pull">Show: Booster Pack Pulls Only</option>
                <option value="purchased">Show: Purchased Singles Only</option>
              </select>
            </div>

            {/* UK Set Filter + 9-Pocket Ghost Missing Slots Toggle */}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <select
                value={binderSetFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setBinderSetFilter(val);
                  if (!val) setShowGhostSlots(false);
                }}
                className="input-field text-xs flex-1 min-w-[200px]"
                aria-label="Filter binder by UK set"
              >
                <option value="">All UK Sets in My Collection</option>
                {sets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.standardOwned}/{s.standardTotal})
                  </option>
                ))}
              </select>

              {viewMode === "binder" && binderSetFilter && (
                <button
                  type="button"
                  onClick={() => setShowGhostSlots((v) => !v)}
                  className={
                    showGhostSlots
                      ? "btn-primary px-3 py-2 text-xs inline-flex items-center gap-1.5"
                      : "btn-secondary px-3 py-2 text-xs inline-flex items-center gap-1.5"
                  }
                >
                  <Ghost className="w-3.5 h-3.5" />
                  <span>
                    {showGhostSlots ? "Showing Missing Slots" : "Show Missing Slots"}
                  </span>
                </button>
              )}
            </div>
          </div>

          {viewMode === "binder" && showGhostSlots && binderSetFilter ? (
            <GhostSetBinderView
              setId={binderSetFilter}
              setName={
                sets.find((s) => s.id === binderSetFilter)?.name ?? "UK Set"
              }
              ownedCardIds={new Set(items.map((i) => i.cardId))}
              ownedQtyMap={(() => {
                const map = new Map<string, number>();
                for (const it of items) {
                  map.set(it.cardId, (map.get(it.cardId) ?? 0) + it.quantity);
                }
                return map;
              })()}
              onInspectCard={(card) => setInspectCard(card)}
            />
          ) : loading ? (
            <div className="text-sm opacity-70 py-8 text-center">
              Loading collection...
            </div>
          ) : sortedItems.length === 0 ? (
            <div className="card-surface p-8 text-center space-y-3">
              <p className="font-semibold">
                {tab === "favorites"
                  ? "No favourite cards starred yet"
                  : "No matching cards in your collection"}
              </p>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                {tab === "favorites"
                  ? "Tap the star icon on any card in My Binder (or when adding a card) to pin your favourites here."
                  : "Scan your physical cards with your phone camera or browse the UK Card Explorer to build your binder."}
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {groupedItems.map((group, gIdx) => (
                <div
                  key={group.heading ?? `flat-${gIdx}`}
                  className="space-y-2.5"
                >
                  {group.heading && (
                    <div className="flex items-center justify-between border-b pb-1.5">
                      <h2 className="text-sm font-bold">{group.heading}</h2>
                      <span
                        className="text-xs font-semibold"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {group.rows.length} entries ·{" "}
                        {group.rows.reduce((s, r) => s + r.quantity, 0)} cards
                      </span>
                    </div>
                  )}

                  {viewMode === "binder" ? (
                    renderBinderPages(group.rows)
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {group.rows.map(renderCardTile)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: SET PROGRESS */}
      {tab === "sets" && (
        <div className="space-y-4">
          <div className="card-surface p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-bold">Set Completion Mode</div>
              <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                {setMode === "standard"
                  ? "Standard Set: counts 1 of every numbered card in each UK set."
                  : "Master Set: counts Normal, Reverse Holo, Holo & Promo variants separately."}
              </div>
            </div>
            <div
              className="inline-flex rounded-xl p-1 border"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              <button
                onClick={() => setSetMode("standard")}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold"
                style={{
                  backgroundColor:
                    setMode === "standard" ? "var(--accent)" : "transparent",
                  color:
                    setMode === "standard" ? "var(--accent-fg)" : "var(--text)",
                }}
              >
                Standard Set
              </button>
              <button
                onClick={() => setSetMode("master")}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold"
                style={{
                  backgroundColor:
                    setMode === "master" ? "var(--accent)" : "transparent",
                  color:
                    setMode === "master" ? "var(--accent-fg)" : "var(--text)",
                }}
              >
                Master Set
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {sets.map((s) => {
              const owned =
                setMode === "standard" ? s.standardOwned : s.masterOwned;
              const total =
                setMode === "standard" ? s.standardTotal : s.masterTotal;
              const pct =
                total > 0 ? Math.min(100, Math.round((owned / total) * 100)) : 0;

              return (
                <Link
                  key={s.id}
                  href={`/cards?setId=${encodeURIComponent(s.id)}`}
                  className="card-surface card-interactive p-4 space-y-3 flex flex-col justify-between"
                >
                  {s.logoSrc && (
                    <div className="h-11 flex items-center justify-center rounded-xl px-3 py-1.5 bg-black/15">
                      <img
                        src={s.logoSrc}
                        alt={`${s.name} logo`}
                        loading="lazy"
                        onError={(e) => {
                          const parent = e.currentTarget.parentElement;
                          if (parent) parent.style.display = "none";
                        }}
                        className="max-h-9 max-w-full object-contain drop-shadow"
                      />
                    </div>
                  )}

                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-sm truncate">
                          {s.name}
                        </div>
                        <div
                          className="text-xs truncate"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {s.series} {s.releaseDate ? `· ${s.releaseDate}` : ""}
                        </div>
                      </div>
                      <span
                        className="text-xs font-bold px-2 py-0.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: "var(--accent-soft)",
                          color: "var(--accent)",
                        }}
                      >
                        {pct}%
                      </span>
                    </div>

                    <div
                      className="h-2 rounded-full overflow-hidden"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <div
                        className="h-full rounded-full transition-all progress-glow"
                        style={{
                          width: `${pct}%`,
                        }}
                      />
                    </div>

                    <div
                      className="flex justify-between text-[11px]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      <span>
                        {owned} / {total}{" "}
                        {setMode === "master" ? "variants" : "cards"}
                      </span>
                      <span>{s.totalQty} total owned</span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}
      {inspectCard && (
        <CardDetailModal
          card={inspectCard}
          onClose={() => setInspectCard(null)}
          onUpdated={() => {
            loadCollection();
            loadCustomCollections();
            loadSets();
          }}
        />
      )}
    </div>
  );
}
