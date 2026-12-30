"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeftRight, Award, Globe, Search } from "lucide-react";
import { formatGbp } from "@/lib/pricing";

interface PublicTradeCard {
  id: string;
  cardId: string;
  cardName: string;
  setId: string;
  setName: string;
  setSeries: string;
  localId: string;
  rarity: string | null;
  types: string[];
  variant: string;
  condition: string;
  language: string;
  isGraded: boolean;
  gradingCompany: string | null;
  gradeValue: string | null;
  forTradeQty: number;
  binderTag: string | null;
  unitAvgGbp: number | null;
  lineValueGbp: number | null;
  thumbUrl: string;
}

interface PublicTradeResponse {
  trainer: string;
  slug: string;
  totalCards: number;
  uniqueEntries: number;
  totalValueGbp: number;
  items: PublicTradeCard[];
}

export default function PublicTradeBinderPage() {
  const params = useParams<{ slug: string }>();
  const slug = params?.slug ?? "";
  const [data, setData] = useState<PublicTradeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [sortBy, setSortBy] = useState<"price_desc" | "price_asc" | "name_asc">(
    "price_desc"
  );

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    fetch(`/api/tradelist/${encodeURIComponent(slug)}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) {
          setError(body.error ?? "This trade binder is private or unavailable.");
          setData(null);
        } else {
          setData(body);
          setError(null);
        }
      })
      .catch(() => setError("Could not load trade binder."))
      .finally(() => setLoading(false));
  }, [slug]);

  const visibleItems = useMemo(() => {
    if (!data) return [];
    const term = q.trim().toLowerCase();
    const filtered = term
      ? data.items.filter((it) =>
          `${it.cardName} ${it.setName} ${it.localId} ${it.variant} ${it.language}`
            .toLowerCase()
            .includes(term)
        )
      : data.items;

    return [...filtered].sort((a, b) => {
      if (sortBy === "price_asc") {
        return (a.unitAvgGbp ?? 99999) - (b.unitAvgGbp ?? 99999);
      }
      if (sortBy === "name_asc") {
        return a.cardName.localeCompare(b.cardName);
      }
      return (b.unitAvgGbp ?? -1) - (a.unitAvgGbp ?? -1);
    });
  }, [data, q, sortBy]);

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto py-16 text-center text-sm opacity-70">
        Loading Trade Binder...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-lg mx-auto py-16 text-center space-y-4">
        <div className="card-surface p-8 space-y-3">
          <ArrowLeftRight
            className="w-10 h-10 mx-auto opacity-60"
            style={{ color: "var(--accent)" }}
          />
          <h1 className="text-xl font-bold">Trade Binder Unavailable</h1>
          <p className="text-xs opacity-75">
            {error ?? "This trainer has not shared a public trade binder."}
          </p>
          <Link href="/" className="btn-primary inline-flex text-xs px-4 py-2">
            Back to PKM TCG Builder
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5 pb-20">
      <div className="card-surface p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider opacity-65 flex items-center gap-1.5">
            <ArrowLeftRight className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
            <span>Public UK Pokémon TCG Trade Binder</span>
          </div>
          <h1 className="text-2xl font-extrabold mt-0.5">
            {data.trainer}&apos;s Cards For Trade
          </h1>
          <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
            {data.totalCards} cards across {data.uniqueEntries} listings · Live UK £ GBP Market Estimate:{" "}
            <strong style={{ color: "var(--success)" }}>
              {formatGbp(data.totalValueGbp)}
            </strong>
          </p>
        </div>
        <Link href="/trades" className="btn-secondary text-xs px-3.5 py-2">
          Open Trade Value Calculator
        </Link>
      </div>

      <div className="card-surface p-3 flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 opacity-60 pointer-events-none" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by Pokémon name, set, number or variant..."
            className="input-field pl-10 text-sm"
          />
        </div>
        <select
          value={sortBy}
          onChange={(e) =>
            setSortBy(e.target.value as "price_desc" | "price_asc" | "name_asc")
          }
          className="input-field text-sm sm:w-52"
          aria-label="Sort trade list"
        >
          <option value="price_desc">Price: High → Low</option>
          <option value="price_asc">Price: Low → High</option>
          <option value="name_asc">Name: A → Z</option>
        </select>
      </div>

      {visibleItems.length === 0 ? (
        <div className="card-surface p-10 text-center text-sm opacity-75">
          No cards currently marked For Trade match your filter.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {visibleItems.map((it) => (
            <div
              key={it.id}
              className="card-surface p-2.5 flex flex-col gap-2"
            >
              <div className="relative">
                <img
                  src={it.thumbUrl || "/card-placeholder.svg"}
                  alt={it.cardName}
                  loading="lazy"
                  className="w-full aspect-[245/342] rounded-lg object-cover bg-black/20"
                />
                <span
                  className="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-full text-[11px] font-extrabold shadow"
                  style={{
                    backgroundColor: "rgba(15,23,42,0.88)",
                    color: "#ffffff",
                  }}
                >
                  ×{it.forTradeQty}
                </span>
                {it.language && it.language !== "EN" && (
                  <span
                    className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-0.5 shadow"
                    style={{
                      backgroundColor: "rgba(15,23,42,0.88)",
                      color: "#38bdf8",
                    }}
                  >
                    <Globe className="w-2.5 h-2.5" />
                    {it.language}
                  </span>
                )}
              </div>

              <div className="space-y-1 flex-1 flex flex-col justify-between">
                <div>
                  <div className="font-bold text-xs sm:text-sm truncate">
                    {it.cardName}
                  </div>
                  <div className="text-[11px] opacity-70 truncate">
                    {it.setName} · #{it.localId}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1 pt-1 border-t">
                  <div className="flex flex-wrap gap-1 text-[10px]">
                    <span
                      className="px-1.5 py-0.5 rounded capitalize font-semibold"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      {it.variant}
                    </span>
                    <span
                      className="px-1.5 py-0.5 rounded font-semibold"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      {it.isGraded ? (
                        <span className="inline-flex items-center gap-0.5 text-amber-400">
                          <Award className="w-2.5 h-2.5" />
                          {it.gradingCompany} {it.gradeValue}
                        </span>
                      ) : (
                        it.condition
                      )}
                    </span>
                  </div>
                  <span
                    className="text-xs font-extrabold"
                    style={{ color: "var(--success)" }}
                  >
                    {it.unitAvgGbp !== null ? formatGbp(it.unitAvgGbp) : "—"}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
