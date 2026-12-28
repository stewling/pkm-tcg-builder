"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";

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
  desiredVariant: string;
  desiredQuantity: number;
  priority: "high" | "normal" | "low";
  notes: string;
  thumbUrl: string;
}

export default function PrintWishlistPage() {
  const [items, setItems] = useState<WishlistRow[]>([]);
  const [includePhotos, setIncludePhotos] = useState(false);
  const [groupBy, setGroupBy] = useState<"set" | "priority" | "none">("set");
  const [priorityFilter, setPriorityFilter] = useState<"all" | "high">("all");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/wishlist")
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d) => setItems(d.items ?? []))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const base =
      priorityFilter === "high"
        ? items.filter((i) => i.priority === "high")
        : items;

    return [...base].sort((a, b) => {
      if (groupBy === "priority") {
        const rank = { high: 0, normal: 1, low: 2 };
        if (rank[a.priority] !== rank[b.priority]) {
          return rank[a.priority] - rank[b.priority];
        }
      }
      if (a.setSeries !== b.setSeries) return a.setSeries.localeCompare(b.setSeries);
      if (a.setName !== b.setName) return a.setName.localeCompare(b.setName);
      return a.localId.localeCompare(b.localId, undefined, { numeric: true });
    });
  }, [items, groupBy, priorityFilter]);

  const grouped = useMemo(() => {
    if (groupBy === "none") {
      return [{ heading: "All Wishlist Cards", rows: filtered }];
    }
    const map = new Map<string, WishlistRow[]>();
    for (const row of filtered) {
      const key =
        groupBy === "set"
          ? `${row.setSeries ? `${row.setSeries} — ` : ""}${row.setName}${row.ptcgoCode ? ` (${row.ptcgoCode})` : ""}`
          : `${row.priority.toUpperCase()} Priority`;
      const bucket = map.get(key) ?? [];
      bucket.push(row);
      map.set(key, bucket);
    }
    return Array.from(map.entries()).map(([heading, rows]) => ({
      heading,
      rows,
    }));
  }, [filtered, groupBy]);

  const totalQty = filtered.reduce((sum, i) => sum + i.desiredQuantity, 0);

  return (
    <div className="min-h-dvh bg-white text-slate-900 p-4 sm:p-8">
      {/* Screen-only Print Controls */}
      <div className="no-print max-w-4xl mx-auto mb-6 p-4 rounded-2xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/wishlist"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </Link>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={includePhotos}
              onChange={(e) => setIncludePhotos(e.target.checked)}
              className="w-4 h-4"
            />
            <span>Include Card Photos</span>
          </label>

          <select
            value={groupBy}
            onChange={(e) =>
              setGroupBy(e.target.value as "set" | "priority" | "none")
            }
            className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-800"
          >
            <option value="set">Group by Series &amp; Set</option>
            <option value="priority">Group by Priority</option>
            <option value="none">Flat List</option>
          </select>

          <select
            value={priorityFilter}
            onChange={(e) =>
              setPriorityFilter(e.target.value as "all" | "high")
            }
            className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-medium text-slate-800"
          >
            <option value="all">All Priorities</option>
            <option value="high">High Priority Only</option>
          </select>
        </div>

        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-600 text-white text-xs font-bold shadow"
        >
          <Printer className="w-4 h-4" />
          <span>Print / Save A4 PDF</span>
        </button>
      </div>

      {/* Printable UK A4 Document */}
      <div className="max-w-4xl mx-auto space-y-5">
        <header className="border-b-2 border-slate-900 pb-3 flex items-end justify-between">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight">
              PKM TCG Builder — Card Wishlist Checklist
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              UK Collection · {filtered.length} unique cards ({totalQty} total copies needed)
            </p>
          </div>
          <div className="text-xs text-slate-600">
            Printed: {new Date().toLocaleDateString("en-GB")}
          </div>
        </header>

        {loading ? (
          <p className="text-sm text-slate-500">Preparing printable checklist...</p>
        ) : filtered.length === 0 ? (
          <p className="text-sm text-slate-500">
            Your wishlist is empty. Add cards first, then return here to print.
          </p>
        ) : (
          grouped.map((group) => (
            <section key={group.heading} className="space-y-2 break-inside-avoid">
              <h2 className="text-sm font-bold uppercase tracking-wide bg-slate-100 px-2.5 py-1.5 border border-slate-300">
                {group.heading}
              </h2>

              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-400 text-left text-[11px] uppercase text-slate-600">
                    <th className="py-1.5 px-1.5 w-8">Got</th>
                    {includePhotos && <th className="py-1.5 px-1.5 w-14">Photo</th>}
                    <th className="py-1.5 px-1.5">Card Name</th>
                    <th className="py-1.5 px-1.5">No.</th>
                    <th className="py-1.5 px-1.5">Set / Series</th>
                    <th className="py-1.5 px-1.5">Variant</th>
                    <th className="py-1.5 px-1.5 text-center">Qty</th>
                    <th className="py-1.5 px-1.5">Priority</th>
                    <th className="py-1.5 px-1.5">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {group.rows.map((row) => (
                    <tr
                      key={row.id}
                      className="border-b border-slate-200 align-middle"
                    >
                      <td className="py-2 px-1.5">
                        <span className="inline-block w-4 h-4 border-2 border-slate-700 rounded-sm" />
                      </td>
                      {includePhotos && (
                        <td className="py-1.5 px-1.5">
                          <img
                            src={row.thumbUrl}
                            alt={row.cardName}
                            className="w-10 rounded border border-slate-300"
                          />
                        </td>
                      )}
                      <td className="py-2 px-1.5 font-bold">{row.cardName}</td>
                      <td className="py-2 px-1.5 font-mono">#{row.localId}</td>
                      <td className="py-2 px-1.5">
                        <div>{row.setName}</div>
                        {row.setSeries && (
                          <div className="text-[10px] text-slate-500">
                            {row.setSeries}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-1.5 capitalize">
                        {row.desiredVariant}
                      </td>
                      <td className="py-2 px-1.5 text-center font-bold">
                        {row.desiredQuantity}
                      </td>
                      <td className="py-2 px-1.5 uppercase text-[10px] font-semibold">
                        {row.priority}
                      </td>
                      <td className="py-2 px-1.5 text-slate-600">
                        {row.notes || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
