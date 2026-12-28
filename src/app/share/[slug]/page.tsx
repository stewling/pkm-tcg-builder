"use client";

import React, { use, useEffect, useState } from "react";
import Link from "next/link";
import { UkSinglesLinks } from "@/components/UkSinglesLinks";
import { PlayGuidePanel } from "@/components/PlayGuidePanel";
import type { DeckPlayGuide } from "@/db/schema";

interface SharedDeckData {
  deck: {
    name: string;
    format: string;
    authorUsername: string;
    playGuide: DeckPlayGuide | null;
  };
  cards: Array<{
    cardId: string;
    quantity: number;
    name: string;
    setName: string;
    localId: string;
    ptcgoCode: string | null;
    supertype: string;
    thumbUrl: string;
    viewerOwnedQty: number | null;
  }>;
}

export default function SharedDeckPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);
  const [data, setData] = useState<SharedDeckData | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    fetch(`/api/decks/share/${encodeURIComponent(slug)}`)
      .then((r) => {
        if (!r.ok) {
          setNotFound(true);
          return null;
        }
        return r.json();
      })
      .then((d) => d && setData(d));
  }, [slug]);

  if (notFound) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-6 text-center">
        <div className="card-surface p-6 max-w-md space-y-2">
          <h1 className="text-xl font-bold">Shared Deck Not Found</h1>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            This deck link is private or no longer exists.
          </p>
          <Link href="/login" className="btn-primary inline-block text-xs mt-2">
            Go to PKM TCG Builder
          </Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-6 text-sm opacity-70">
        Loading shared deck...
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-8 space-y-6">
      <div className="card-surface p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span
            className="text-xs font-bold uppercase px-2 py-0.5 rounded-full"
            style={{
              backgroundColor: "var(--accent-soft)",
              color: "var(--accent)",
            }}
          >
            {data.deck.format} · Shared by {data.deck.authorUsername}
          </span>
          <h1 className="text-2xl font-bold mt-2">{data.deck.name}</h1>
        </div>
        <Link href="/decks" className="btn-primary text-xs">
          Open My Decks
        </Link>
      </div>

      {data.deck.playGuide && <PlayGuidePanel guide={data.deck.playGuide} />}

      <div className="card-surface p-5 space-y-3">
        <h2 className="text-base font-bold">Decklist ({data.cards.reduce((a, b) => a + b.quantity, 0)} cards)</h2>
        <div className="space-y-2">
          {data.cards.map((c) => {
            const missing =
              c.viewerOwnedQty !== null
                ? Math.max(0, c.quantity - c.viewerOwnedQty)
                : 0;
            return (
              <div
                key={c.cardId}
                className="p-2.5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                style={{ backgroundColor: "var(--surface-2)" }}
              >
                <div className="flex items-center gap-3">
                  <img
                    src={c.thumbUrl}
                    alt={c.name}
                    className="w-10 rounded"
                  />
                  <div>
                    <div className="font-bold">
                      {c.quantity}× {c.name}
                    </div>
                    <div className="opacity-75">
                      {c.setName} #{c.localId} · {c.supertype}
                    </div>
                  </div>
                </div>
                {c.viewerOwnedQty !== null && (
                  <div className="space-y-1">
                    <span
                      className="text-[11px] font-bold px-2 py-0.5 rounded-full"
                      style={{
                        backgroundColor:
                          missing === 0
                            ? "rgba(16,185,129,0.2)"
                            : "rgba(245,158,11,0.2)",
                        color: missing === 0 ? "var(--success)" : "var(--warning)",
                      }}
                    >
                      {missing === 0
                        ? "You own all copies"
                        : `You need ${missing} more`}
                    </span>
                    {missing > 0 && (
                      <UkSinglesLinks
                        card={{
                          name: c.name,
                          localId: c.localId,
                          setName: c.setName,
                          ptcgoCode: c.ptcgoCode,
                        }}
                        compact
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
