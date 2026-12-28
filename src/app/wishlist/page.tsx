"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Heart, Printer, Search, Trash2 } from "lucide-react";
import { UkSinglesLinks } from "@/components/UkSinglesLinks";
import {
  CardDetailModal,
  type ExplorerCard,
} from "@/components/CardDetailModal";
import { EnergyOrb } from "@/components/EnergyBadge";
import { ValuationCard } from "@/components/PriceTag";
import { formatGbp, type ValuationSummary } from "@/lib/pricing";
import type {
  CardAbility,
  CardAttack,
  CardPriceRange,
  CardPricing,
} from "@/db/schema";

interface WishlistRow {
  id: string;
  cardId: string;
  cardName: string;
  localId: string;
  setId: string;
  setName: string;
  setSeries: string;
  ptcgoCode: string | null;
  rarity: string | null;
  supertype?: string;
  subtypes?: string[];
  hp?: number | null;
  types?: string[];
  evolvesFrom?: string | null;
  abilities?: CardAbility[];
  attacks?: CardAttack[];
  retreatCost?: number | null;
  regulationMark?: string | null;
  roleTags?: string[];
  rulesText?: string | null;
  desiredVariant: string;
  desiredQuantity: number;
  priority: "high" | "normal" | "low";
  targetPriceGbp?: number | null;
  isUnderTarget?: boolean;
  notes: string;
  thumbUrl: string;
  highResUrl?: string;
  pricing?: CardPricing | null;
  unitPrice?: CardPriceRange | null;
  totalAvgGbp?: number | null;
}

export default function WishlistPage() {
  const [items, setItems] = useState<WishlistRow[]>([]);
  const [valuation, setValuation] = useState<ValuationSummary | null>(null);
  const [underTargetCount, setUnderTargetCount] = useState(0);
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [inspectCard, setInspectCard] = useState<ExplorerCard | null>(null);

  const openInspectModal = (item: WishlistRow) => {
    setInspectCard({
      id: item.cardId,
      setId: item.setId,
      setName: item.setName,
      setSeries: item.setSeries,
      ptcgoCode: item.ptcgoCode,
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
      inWishlist: true,
    });
  };

  const loadWishlist = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/wishlist");
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.items ?? []);
      setValuation(data.valuation ?? null);
      setUnderTargetCount(data.underTargetCount ?? 0);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWishlist();
  }, [loadWishlist]);

  const removeItem = async (id: string) => {
    await fetch(`/api/wishlist?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    loadWishlist();
  };

  const updatePriority = async (id: string, priority: "high" | "normal" | "low") => {
    await fetch("/api/wishlist", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, priority }),
    });
    loadWishlist();
  };

  const editTargetPrice = async (item: WishlistRow) => {
    const raw = window.prompt(
      `Set target UK buy price alert (£ GBP) for ${item.cardName} (leave blank to clear):`,
      item.targetPriceGbp !== null && item.targetPriceGbp !== undefined
        ? String(item.targetPriceGbp)
        : ""
    );
    if (raw === null) return;
    const trimmed = raw.trim();
    const targetPriceGbp = trimmed ? Number.parseFloat(trimmed) : null;
    if (
      targetPriceGbp !== null &&
      (!Number.isFinite(targetPriceGbp) || targetPriceGbp < 0)
    ) {
      return;
    }
    await fetch("/api/wishlist", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: item.id,
        targetPriceGbp:
          targetPriceGbp !== null
            ? Math.round(targetPriceGbp * 100) / 100
            : null,
      }),
    });
    loadWishlist();
  };

  const markAcquired = async (item: WishlistRow) => {
    const res = await fetch("/api/wishlist/acquire", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wishlistId: item.id }),
    });
    if (res.ok) {
      setToast(`Moved ${item.desiredQuantity}× ${item.cardName} to your collection!`);
      setTimeout(() => setToast(null), 3500);
      loadWishlist();
    }
  };

  const visible =
    priorityFilter === "all"
      ? items
      : priorityFilter === "under_target"
        ? items.filter((i) => i.isUnderTarget)
        : items.filter((i) => i.priority === priorityFilter);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Heart className="w-6 h-6" style={{ color: "var(--danger)" }} />
            <span>Card Wishlist</span>
          </h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Track cards you need, shop UK singles, or print an A4 checklist for card shows &amp; local shops.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href="/wishlist/print"
            className="btn-primary inline-flex items-center gap-1.5 text-sm"
          >
            <Printer className="w-4 h-4" />
            <span>Print Wishlist (A4)</span>
          </Link>
          <Link
            href="/cards"
            className="btn-secondary inline-flex items-center gap-1.5 text-sm"
          >
            <Search className="w-4 h-4" />
            <span>Add Cards</span>
          </Link>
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

      <ValuationCard
        title="Estimated Wishlist Cost (UK GBP)"
        valuation={valuation}
        compact
      />

      <div className="flex gap-2 overflow-x-auto pb-1">
        {(["all", "under_target", "high", "normal", "low"] as const).map((p) => (
          <button
            key={p}
            onClick={() => setPriorityFilter(p)}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold capitalize border shrink-0"
            style={{
              backgroundColor:
                priorityFilter === p
                  ? p === "under_target"
                    ? "var(--success)"
                    : "var(--accent)"
                  : "var(--surface)",
              color:
                priorityFilter === p
                  ? p === "under_target"
                    ? "#052e16"
                    : "var(--accent-fg)"
                  : "var(--text)",
            }}
          >
            {p === "all"
              ? `All (${items.length})`
              : p === "under_target"
                ? `Target Hit (${underTargetCount})`
                : `${p} Priority`}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-10 text-center text-sm opacity-70">
          Loading wishlist...
        </div>
      ) : visible.length === 0 ? (
        <div className="card-surface p-8 text-center space-y-2">
          <p className="font-semibold">No cards on your wishlist yet</p>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Tap the heart icon on any card in the UK Card Explorer, or click &ldquo;Add Missing Cards to Wishlist&rdquo; on any Meta or Near-Complete deck.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((item) => (
            <div
              key={item.id}
              className="card-surface p-4 flex flex-col sm:flex-row gap-4"
            >
              <div className="flex gap-3 flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => openInspectModal(item)}
                  className="shrink-0 rounded-lg overflow-hidden focus:outline-none focus:ring-2"
                  title="Tap to inspect card details"
                >
                  <img
                    src={item.thumbUrl}
                    alt={item.cardName}
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src =
                        "/card-placeholder.svg";
                    }}
                    className="w-16 aspect-[245/342] rounded-lg object-cover bg-black/20 hover:scale-[1.03] transition-transform"
                  />
                </button>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openInspectModal(item)}
                      className="font-bold text-base truncate inline-flex items-center gap-1.5 hover:opacity-80 transition-opacity"
                    >
                      {item.types && item.types.length > 0 && (
                        <EnergyOrb type={item.types[0]} size="xs" />
                      )}
                      <span className="truncate">
                        {item.desiredQuantity}× {item.cardName}
                      </span>
                    </button>
                    <select
                      value={item.priority}
                      onChange={(e) =>
                        updatePriority(
                          item.id,
                          e.target.value as "high" | "normal" | "low"
                        )
                      }
                      className="text-[11px] font-semibold rounded-lg px-2 py-0.5 border"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <option value="high">High Priority</option>
                      <option value="normal">Normal</option>
                      <option value="low">Low</option>
                    </select>
                  </div>
                  <div
                    className="text-xs"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {item.setName} ({item.setSeries}) · #{item.localId} · Variant:{" "}
                    <span className="capitalize">{item.desiredVariant}</span>
                  </div>
                  {item.unitPrice?.avgGbp !== null &&
                    item.unitPrice?.avgGbp !== undefined && (
                      <div className="text-xs flex flex-wrap items-center gap-2">
                        <span
                          className="font-bold"
                          style={{ color: "var(--success)" }}
                        >
                          Est. {formatGbp(item.unitPrice.avgGbp)} ea
                          {item.desiredQuantity > 1 && item.totalAvgGbp !== null
                            ? ` (${formatGbp(item.totalAvgGbp)} for ${item.desiredQuantity}×)`
                            : ""}
                        </span>
                        <span
                          className="text-[11px]"
                          style={{ color: "var(--text-muted)" }}
                        >
                          Min {formatGbp(item.unitPrice.lowGbp)} · Max{" "}
                          {formatGbp(item.unitPrice.highGbp)}
                        </span>
                      </div>
                    )}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {item.isUnderTarget && (
                      <span
                        className="px-2 py-0.5 rounded-full font-extrabold"
                        style={{
                          backgroundColor: "rgba(16,185,129,0.18)",
                          color: "var(--success)",
                        }}
                      >
                        Target Hit! (≤ {formatGbp(item.targetPriceGbp)})
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => editTargetPrice(item)}
                      className="px-2 py-0.5 rounded-full border font-semibold opacity-80 hover:opacity-100"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      {item.targetPriceGbp !== null &&
                      item.targetPriceGbp !== undefined
                        ? `Target: ${formatGbp(item.targetPriceGbp)} (Edit)`
                        : "+ Set Target Buy £"}
                    </button>
                  </div>
                  {item.notes && (
                    <div className="text-xs italic opacity-80">{item.notes}</div>
                  )}
                  <div className="pt-1">
                    <UkSinglesLinks
                      card={{
                        name: item.cardName,
                        localId: item.localId,
                        setName: item.setName,
                        ptcgoCode: item.ptcgoCode,
                      }}
                      compact
                    />
                  </div>
                </div>
              </div>

              <div className="flex sm:flex-col gap-2 justify-end shrink-0">
                <button
                  onClick={() => markAcquired(item)}
                  className="btn-primary text-xs flex items-center justify-center gap-1.5 px-3"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Got It → Binder</span>
                </button>
                <button
                  onClick={() => removeItem(item.id)}
                  className="btn-secondary text-xs flex items-center justify-center gap-1.5 px-3"
                  style={{ color: "var(--danger)" }}
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Remove</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {inspectCard && (
        <CardDetailModal
          card={inspectCard}
          onClose={() => setInspectCard(null)}
          onUpdated={loadWishlist}
        />
      )}
    </div>
  );
}
