"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  EyeOff,
  FolderKanban,
  Search,
  Sparkles,
} from "lucide-react";
import { formatGbp } from "@/lib/pricing";

interface SetTrackerRow {
  id: string;
  name: string;
  series: string;
  releaseDate: string;
  ptcgoCode: string;
  logoSrc: string;
  symbolSrc: string;
  standardTotal: number;
  masterTotal: number;
  reverseTotal?: number;
  reverseOwned?: number;
  missingReverseCount?: number;
  standardOwned: number;
  masterOwned: number;
  totalQty: number;
  setValueGbp: number | null;
  ownedValueGbp: number | null;
  missingCostGbp: number | null;
}

export default function SetTrackerPage() {
  const [sets, setSets] = useState<SetTrackerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"standard" | "master">("standard");
  const [progressFilter, setProgressFilter] = useState<
    "all" | "in_progress" | "completed" | "not_started"
  >("all");
  const [seriesFilter, setSeriesFilter] = useState("");
  const [sortBy, setSortBy] = useState<
    "newest" | "pct_desc" | "cheapest_finish" | "value_desc" | "name_asc"
  >("newest");
  const [q, setQ] = useState("");

  useEffect(() => {
    fetch("/api/cards/sets")
      .then((r) => (r.ok ? r.json() : { sets: [] }))
      .then((d) => setSets(d.sets ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const seriesList = useMemo(() => {
    const unique = new Set<string>();
    for (const s of sets) {
      if (s.series) unique.add(s.series);
    }
    return Array.from(unique);
  }, [sets]);

  const stats = useMemo(() => {
    let started = 0;
    let completed = 0;
    let totalOwnedSlots = 0;
    let totalCatalogSlots = 0;
    let startedMissingCost = 0;

    for (const s of sets) {
      const owned = mode === "standard" ? s.standardOwned : s.masterOwned;
      const total = mode === "standard" ? s.standardTotal : s.masterTotal;
      totalOwnedSlots += owned;
      totalCatalogSlots += total;
      if (owned > 0) {
        started += 1;
        if (owned >= total && total > 0) completed += 1;
        else if (s.missingCostGbp !== null) {
          startedMissingCost += s.missingCostGbp;
        }
      }
    }

    return {
      totalSets: sets.length,
      started,
      completed,
      overallPct:
        totalCatalogSlots > 0
          ? Math.round((totalOwnedSlots / totalCatalogSlots) * 1000) / 10
          : 0,
      totalOwnedSlots,
      totalCatalogSlots,
      startedMissingCost: Math.round(startedMissingCost * 100) / 100,
    };
  }, [sets, mode]);

  const visibleSets = useMemo(() => {
    const term = q.trim().toLowerCase();
    const filtered = sets.filter((s) => {
      const owned = mode === "standard" ? s.standardOwned : s.masterOwned;
      const total = mode === "standard" ? s.standardTotal : s.masterTotal;
      const isComplete = total > 0 && owned >= total;

      if (progressFilter === "in_progress" && !(owned > 0 && !isComplete)) {
        return false;
      }
      if (progressFilter === "completed" && !isComplete) return false;
      if (progressFilter === "not_started" && owned > 0) return false;
      if (seriesFilter && s.series !== seriesFilter) return false;
      if (term) {
        const hay =
          `${s.name} ${s.series} ${s.ptcgoCode ?? ""} ${s.id}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const ownedA = mode === "standard" ? a.standardOwned : a.masterOwned;
      const totalA = mode === "standard" ? a.standardTotal : a.masterTotal;
      const pctA = totalA > 0 ? ownedA / totalA : 0;

      const ownedB = mode === "standard" ? b.standardOwned : b.masterOwned;
      const totalB = mode === "standard" ? b.standardTotal : b.masterTotal;
      const pctB = totalB > 0 ? ownedB / totalB : 0;

      switch (sortBy) {
        case "pct_desc":
          if (pctB !== pctA) return pctB - pctA;
          return (b.releaseDate || "").localeCompare(a.releaseDate || "");
        case "cheapest_finish": {
          const cA = a.missingCostGbp ?? 999999;
          const cB = b.missingCostGbp ?? 999999;
          return cA - cB;
        }
        case "value_desc": {
          const vA = a.setValueGbp ?? -1;
          const vB = b.setValueGbp ?? -1;
          return vB - vA;
        }
        case "name_asc":
          return a.name.localeCompare(b.name);
        case "newest":
        default:
          return (b.releaseDate || "").localeCompare(a.releaseDate || "");
      }
    });
  }, [sets, mode, progressFilter, seriesFilter, sortBy, q]);

  return (
    <div className="space-y-5 pb-20">
      {/* Hero Header */}
      <div className="card-surface p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <FolderKanban
                className="w-6 h-6"
                style={{ color: "var(--accent)" }}
              />
              <span>UK Set Master Tracker</span>
            </h1>
            <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
              Track Standard &amp; Master Set completion across every UK expansion with cached set logos, UK £ GBP completion estimates, and 1-tap missing card hunting.
            </p>
          </div>

          <div
            className="inline-flex rounded-xl p-1 border"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <button
              type="button"
              onClick={() => setMode("standard")}
              className="px-3 py-1.5 rounded-lg text-xs font-bold"
              style={{
                backgroundColor:
                  mode === "standard" ? "var(--accent)" : "transparent",
                color:
                  mode === "standard" ? "var(--accent-fg)" : "var(--text)",
              }}
            >
              Standard Set
            </button>
            <button
              type="button"
              onClick={() => setMode("master")}
              className="px-3 py-1.5 rounded-lg text-xs font-bold"
              style={{
                backgroundColor:
                  mode === "master" ? "var(--accent)" : "transparent",
                color: mode === "master" ? "var(--accent-fg)" : "var(--text)",
              }}
            >
              Master Set
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div
            className="p-3 rounded-xl"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <div className="opacity-70">Sets Started</div>
            <div className="font-bold text-base mt-0.5">
              {stats.started} / {stats.totalSets}
            </div>
          </div>
          <div
            className="p-3 rounded-xl"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <div className="opacity-70">100% Completed</div>
            <div
              className="font-bold text-base mt-0.5"
              style={{ color: "var(--success)" }}
            >
              {stats.completed} sets
            </div>
          </div>
          <div
            className="p-3 rounded-xl"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <div className="opacity-70">
              {mode === "master" ? "Master Variants" : "Unique UK Cards"}
            </div>
            <div
              className="font-bold text-base mt-0.5"
              style={{ color: "var(--accent)" }}
            >
              {stats.totalOwnedSlots.toLocaleString()} ({stats.overallPct}%)
            </div>
          </div>
          <div
            className="p-3 rounded-xl"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <div className="opacity-70">Started Sets To Finish</div>
            <div className="font-bold text-base mt-0.5">
              {stats.startedMissingCost > 0
                ? formatGbp(stats.startedMissingCost)
                : "—"}
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="card-surface p-3.5 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 opacity-60 pointer-events-none" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search sets (e.g. 151, Crown Zenith, Prismatic Evolutions, Base Set)..."
            className="input-field pl-10 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-xl p-1 border flex-wrap"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            {(
              [
                { id: "all", label: "All Sets" },
                { id: "in_progress", label: "In Progress" },
                { id: "completed", label: "Completed" },
                { id: "not_started", label: "Not Started" },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setProgressFilter(pill.id)}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold"
                style={{
                  backgroundColor:
                    progressFilter === pill.id
                      ? "var(--accent)"
                      : "transparent",
                  color:
                    progressFilter === pill.id
                      ? "var(--accent-fg)"
                      : "var(--text)",
                }}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <select
            value={seriesFilter}
            onChange={(e) => setSeriesFilter(e.target.value)}
            className="input-field text-xs sm:w-48"
            aria-label="Filter by Series"
          >
            <option value="">All Eras / Series</option>
            {seriesList.map((ser) => (
              <option key={ser} value={ser}>
                {ser}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) =>
              setSortBy(
                e.target.value as
                  | "newest"
                  | "pct_desc"
                  | "cheapest_finish"
                  | "value_desc"
                  | "name_asc"
              )
            }
            className="input-field text-xs sm:w-48"
            aria-label="Sort sets"
          >
            <option value="newest">Sort: Newest Release</option>
            <option value="pct_desc">Sort: Most Complete %</option>
            <option value="cheapest_finish">Sort: Cheapest to Finish (£)</option>
            <option value="value_desc">Sort: Highest Set Value (£)</option>
            <option value="name_asc">Sort: Set Name (A–Z)</option>
          </select>
        </div>
      </div>

      {/* Sets Grid */}
      {loading ? (
        <div className="py-12 text-center text-sm opacity-70">
          Loading UK sets &amp; progress...
        </div>
      ) : visibleSets.length === 0 ? (
        <div className="card-surface p-8 text-center text-sm opacity-75">
          No UK sets match your current filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {visibleSets.map((s) => {
            const owned = mode === "standard" ? s.standardOwned : s.masterOwned;
            const total = mode === "standard" ? s.standardTotal : s.masterTotal;
            const missingCount = Math.max(0, total - owned);
            const pct =
              total > 0 ? Math.min(100, Math.round((owned / total) * 100)) : 0;
            const isComplete = total > 0 && owned >= total;

            return (
              <div
                key={s.id}
                className="card-surface p-4 flex flex-col justify-between gap-3"
                style={{
                  borderColor: isComplete ? "var(--success)" : undefined,
                }}
              >
                <div className="space-y-3">
                  {s.logoSrc && (
                    <div className="h-12 flex items-center justify-center rounded-xl px-3 py-1.5 bg-black/15">
                      <img
                        src={s.logoSrc}
                        alt={`${s.name} logo`}
                        loading="lazy"
                        onError={(e) => {
                          const parent = e.currentTarget.parentElement;
                          if (parent) parent.style.display = "none";
                        }}
                        className="max-h-10 max-w-full object-contain drop-shadow"
                      />
                    </div>
                  )}

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-sm truncate flex items-center gap-1.5">
                        {isComplete && (
                          <CheckCircle2
                            className="w-4 h-4 shrink-0"
                            style={{ color: "var(--success)" }}
                          />
                        )}
                        <span className="truncate">{s.name}</span>
                      </div>
                      <div
                        className="text-[11px] truncate"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {s.series}
                        {s.releaseDate ? ` · ${s.releaseDate}` : ""}
                        {s.ptcgoCode ? ` · ${s.ptcgoCode}` : ""}
                      </div>
                    </div>
                    <span
                      className="text-xs font-extrabold px-2 py-0.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: isComplete
                          ? "rgba(16,185,129,0.2)"
                          : "var(--accent-soft)",
                        color: isComplete ? "var(--success)" : "var(--accent)",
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
                        backgroundColor: isComplete
                          ? "var(--success)"
                          : undefined,
                      }}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <div
                      className="px-2.5 py-1.5 rounded-lg"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <div className="opacity-65">Standard / Master</div>
                      <div className="font-bold">
                        {s.standardOwned}/{s.standardTotal} ·{" "}
                        <span style={{ color: "var(--accent)" }}>
                          {s.masterTotal > 0
                            ? Math.min(
                                100,
                                Math.round((s.masterOwned / s.masterTotal) * 100)
                              )
                            : 0}
                          %
                        </span>
                      </div>
                    </div>
                    <div
                      className="px-2.5 py-1.5 rounded-lg"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <div className="opacity-65">
                        {isComplete ? "Set Value" : "Est. To Finish"}
                      </div>
                      <div
                        className="font-bold"
                        style={{
                          color: isComplete
                            ? "var(--success)"
                            : "var(--text)",
                        }}
                      >
                        {isComplete
                          ? s.setValueGbp !== null
                            ? formatGbp(s.setValueGbp)
                            : "Complete!"
                          : s.missingCostGbp !== null
                            ? formatGbp(s.missingCostGbp)
                            : "—"}
                      </div>
                    </div>
                  </div>
                  {(s.reverseTotal ?? 0) > 0 && (
                    <div className="flex items-center justify-between gap-2 text-[11px] px-2.5 py-1.5 rounded-lg" style={{ backgroundColor: "var(--surface-2)" }}>
                      <span className="opacity-75">
                        Reverse Holos:{" "}
                        <strong>
                          {s.reverseOwned ?? 0} / {s.reverseTotal}
                        </strong>
                      </span>
                      {(s.missingReverseCount ?? 0) > 0 ? (
                        <Link
                          href={`/cards?setId=${encodeURIComponent(s.id)}&missingReverse=true`}
                          className="font-bold underline"
                          style={{ color: "var(--accent)" }}
                        >
                          Hunt {s.missingReverseCount} Missing →
                        </Link>
                      ) : (
                        <span
                          className="font-bold"
                          style={{ color: "var(--success)" }}
                        >
                          All Reverse Owned!
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex gap-2 pt-1">
                  {missingCount > 0 && (
                    <Link
                      href={`/cards?setId=${encodeURIComponent(s.id)}&hideOwned=true`}
                      className="btn-primary flex-1 text-center text-xs py-2 inline-flex items-center justify-center gap-1"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>Missing ({missingCount})</span>
                    </Link>
                  )}
                  <Link
                    href={`/cards?setId=${encodeURIComponent(s.id)}`}
                    className="btn-secondary flex-1 text-center text-xs py-2 inline-flex items-center justify-center gap-1"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Browse Set</span>
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
