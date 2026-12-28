"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Award,
  Camera,
  Download,
  Minus,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";

interface CollectionItemRow {
  id: string;
  cardId: string;
  cardName: string;
  localId: string;
  setId: string;
  setName: string;
  setSeries: string;
  setReleaseDate?: string;
  supertype?: string;
  types?: string[];
  rarity?: string | null;
  updatedAt?: string;
  variant: string;
  condition: string;
  isGraded: boolean;
  gradingCompany: string | null;
  gradeValue: string | null;
  quantity: number;
  forTradeQty: number;
  binderTag: string;
  thumbUrl: string;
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
  const [tab, setTab] = useState<"cards" | "sets">("cards");
  const [items, setItems] = useState<CollectionItemRow[]>([]);
  const [summary, setSummary] = useState({
    totalCards: 0,
    playableCards: 0,
    gradedSlabs: 0,
    uniqueCards: 0,
  });
  const [sets, setSets] = useState<SetProgressRow[]>([]);
  const [setMode, setSetMode] = useState<"standard" | "master">("standard");
  const [q, setQ] = useState("");
  const [gradedFilter, setGradedFilter] = useState<"" | "false" | "true">("");
  const [sortBy, setSortBy] = useState<
    "added_desc" | "set_order" | "name_asc" | "type" | "qty_desc" | "rarity"
  >("added_desc");
  const [groupBy, setGroupBy] = useState<
    "none" | "set" | "type" | "supertype" | "binder"
  >("none");
  const [loading, setLoading] = useState(true);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  const loadCollection = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (gradedFilter) params.set("graded", gradedFilter);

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
          uniqueCards: 0,
        }
      );
    } finally {
      setLoading(false);
    }
  }, [q, gradedFilter]);

  const loadSets = useCallback(async () => {
    const res = await fetch("/api/cards/sets");
    if (res.ok) {
      const data = await res.json();
      setSets(data.sets ?? []);
    }
  }, []);

  useEffect(() => {
    loadCollection();
    loadSets();
  }, [loadCollection, loadSets]);

  const adjustQty = async (item: CollectionItemRow, delta: number) => {
    const next = Math.max(0, item.quantity + delta);
    await fetch("/api/collection", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, quantity: next }),
    });
    loadCollection();
    loadSets();
  };

  const removeItem = async (id: string) => {
    await fetch(`/api/collection?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    loadCollection();
    loadSets();
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : parsed.items;
      if (!Array.isArray(list) || list.length === 0) {
        setImportMsg("No valid items array found in JSON file.");
        return;
      }
      const res = await fetch("/api/collection/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: list.slice(0, 500) }),
      });
      const data = await res.json();
      if (res.ok) {
        setImportMsg(
          `Imported ${data.imported} entries (${data.skipped} skipped).`
        );
        loadCollection();
        loadSets();
      } else {
        setImportMsg(data.error ?? "Import failed");
      }
    } catch {
      setImportMsg("Invalid JSON file.");
    }
    e.target.value = "";
  };

  const sortedItems = useMemo(() => {
    const numVal = (localId: string) => {
      const n = Number.parseInt(localId.replace(/[^0-9]/g, ""), 10);
      return Number.isFinite(n) ? n : 999999;
    };
    const primaryType = (it: CollectionItemRow) =>
      it.types && it.types.length > 0
        ? it.types[0]
        : it.supertype || "Other";

    return [...items].sort((a, b) => {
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
  }, [items, sortBy]);

  const groupedItems = useMemo(() => {
    if (groupBy === "none") {
      return [{ heading: null as string | null, rows: sortedItems }];
    }
    const map = new Map<string, CollectionItemRow[]>();
    for (const item of sortedItems) {
      let key = "Other";
      if (groupBy === "set") {
        key = `${item.setName}${item.setSeries ? ` (${item.setSeries})` : ""}`;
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">My Collection</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Track raw playable cards, reverse holos, and graded UK slabs.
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

      {/* Stats Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="card-surface p-3.5">
          <div className="text-xs" style={{ color: "var(--text-muted)" }}>
            Total Cards
          </div>
          <div className="text-xl font-bold mt-0.5">
            {summary.totalCards.toLocaleString()}
          </div>
        </div>
        <div className="card-surface p-3.5">
          <div className="text-xs" style={{ color: "var(--text-muted)" }}>
            Playable (Ungraded)
          </div>
          <div
            className="text-xl font-bold mt-0.5"
            style={{ color: "var(--success)" }}
          >
            {summary.playableCards.toLocaleString()}
          </div>
        </div>
        <div className="card-surface p-3.5">
          <div className="text-xs" style={{ color: "var(--text-muted)" }}>
            Graded Slabs
          </div>
          <div
            className="text-xl font-bold mt-0.5"
            style={{ color: "var(--warning)" }}
          >
            {summary.gradedSlabs.toLocaleString()}
          </div>
        </div>
        <div className="card-surface p-3.5">
          <div className="text-xs" style={{ color: "var(--text-muted)" }}>
            Unique Printings
          </div>
          <div className="text-xl font-bold mt-0.5">
            {summary.uniqueCards.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Mode Switcher + Backup Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex rounded-xl p-1 border"
          style={{ backgroundColor: "var(--surface)" }}
        >
          <button
            onClick={() => setTab("cards")}
            className="px-4 py-2 rounded-lg text-xs font-semibold"
            style={{
              backgroundColor:
                tab === "cards" ? "var(--accent)" : "transparent",
              color: tab === "cards" ? "var(--accent-fg)" : "var(--text)",
            }}
          >
            My Binder ({items.length})
          </button>
          <button
            onClick={() => setTab("sets")}
            className="px-4 py-2 rounded-lg text-xs font-semibold"
            style={{
              backgroundColor: tab === "sets" ? "var(--accent)" : "transparent",
              color: tab === "sets" ? "var(--accent-fg)" : "var(--text)",
            }}
          >
            Set Progress ({sets.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <a
            href="/api/collection/export?format=csv"
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </a>
          <a
            href="/api/collection/export?format=json"
            className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3"
          >
            <Download className="w-3.5 h-3.5" />
            <span>JSON</span>
          </a>
          <label className="btn-secondary inline-flex items-center gap-1.5 text-xs px-3 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>Import</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleImportJson}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {importMsg && (
        <div
          className="card-surface p-3 text-xs font-medium"
          style={{ color: "var(--success)" }}
        >
          {importMsg}
        </div>
      )}

      {tab === "cards" ? (
        <div className="space-y-4">
          <div className="card-surface p-3.5 space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 opacity-60" />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Filter your cards by name, set, number or binder tag..."
                className="input-field pl-10 text-sm"
              />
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
                      | "rarity"
                  )
                }
                className="input-field text-sm"
                aria-label="Sort collection"
              >
                <option value="added_desc">Sort: Recently Added</option>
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
                <option value="type">Group: By Type</option>
                <option value="supertype">Group: By Pokémon / Trainer / Energy</option>
                <option value="binder">Group: By Binder Tag</option>
              </select>

              <select
                value={gradedFilter}
                onChange={(e) =>
                  setGradedFilter(e.target.value as "" | "false" | "true")
                }
                className="input-field text-sm"
                aria-label="Filter raw or graded"
              >
                <option value="">Show: Raw &amp; Graded</option>
                <option value="false">Show: Playable Ungraded Only</option>
                <option value="true">Show: Graded Slabs Only</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="text-sm opacity-70 py-8 text-center">
              Loading collection...
            </div>
          ) : items.length === 0 ? (
            <div className="card-surface p-8 text-center space-y-3">
              <p className="font-semibold">Your collection is empty</p>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Scan your physical cards with your phone camera or browse the UK Card Explorer to start building your binder.
              </p>
              <div className="flex justify-center gap-2">
                <Link href="/scan" className="btn-primary text-sm inline-flex items-center gap-1.5">
                  <Camera className="w-4 h-4" />
                  <span>Open Scanner</span>
                </Link>
                <Link href="/cards" className="btn-secondary text-sm inline-flex items-center gap-1.5">
                  <Search className="w-4 h-4" />
                  <span>Browse UK Cards</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {groupedItems.map((group, gIdx) => (
                <div key={group.heading ?? `flat-${gIdx}`} className="space-y-2.5">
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

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {group.rows.map((item) => (
                      <div
                        key={item.id}
                        className="card-surface p-3 flex gap-3 items-start"
                      >
                        <img
                          src={item.thumbUrl}
                          alt={item.cardName}
                          loading="lazy"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).src =
                              "/card-placeholder.svg";
                          }}
                          className="w-16 aspect-[245/342] rounded-lg object-cover shrink-0 bg-black/20"
                        />
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-sm truncate">
                                {item.cardName}
                              </div>
                              <div
                                className="text-xs truncate"
                                style={{ color: "var(--text-muted)" }}
                              >
                                {item.setName} · #{item.localId}
                              </div>
                            </div>
                            <button
                              onClick={() => removeItem(item.id)}
                              aria-label="Remove"
                              className="p-1.5 rounded-lg opacity-70 hover:opacity-100"
                              style={{ color: "var(--danger)" }}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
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
                            {item.isGraded && (
                              <span
                                className="px-2 py-0.5 rounded-full font-bold inline-flex items-center gap-0.5"
                                style={{
                                  backgroundColor: "var(--warning)",
                                  color: "#1c1917",
                                }}
                                title="Graded cards are collector-only and excluded from the Deck Builder"
                              >
                                <Award className="w-3 h-3" />
                                {item.gradingCompany} {item.gradeValue} · Collector Only
                              </span>
                            )}
                            {item.forTradeQty > 0 && !item.isGraded && (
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
                          </div>

                          <div className="flex items-center justify-between pt-1">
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
                            {item.binderTag && (
                              <span
                                className="text-[11px] truncate max-w-[110px]"
                                style={{ color: "var(--text-muted)" }}
                              >
                                {item.binderTag}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Standard Set vs Master Set Toggle */}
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
                  className="card-surface p-4 space-y-2.5 hover:opacity-95 transition-opacity"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-sm truncate">{s.name}</div>
                      <div
                        className="text-xs truncate"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {s.series} {s.releaseDate ? `· ${s.releaseDate}` : ""}
                      </div>
                    </div>
                    <span
                      className="text-xs font-bold px-2 py-0.5 rounded-full"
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
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: "var(--accent)",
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
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
