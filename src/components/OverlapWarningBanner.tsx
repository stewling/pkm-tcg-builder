"use client";

import React from "react";
import { AlertTriangle } from "lucide-react";
import type { CardOverlapAlert } from "@/lib/tcg-rules";

export function OverlapWarningBanner({
  alerts,
}: {
  alerts: CardOverlapAlert[];
}) {
  if (!alerts || alerts.length === 0) return null;

  return (
    <div
      className="rounded-2xl border p-4 space-y-2.5"
      style={{
        backgroundColor: "rgba(245, 158, 11, 0.12)",
        borderColor: "var(--warning)",
      }}
    >
      <div
        className="flex items-center gap-2 font-bold text-sm"
        style={{ color: "var(--warning)" }}
      >
        <AlertTriangle className="w-4 h-4 shrink-0" />
        <span>
          Shared Physical Cards Alert ({alerts.length} card
          {alerts.length === 1 ? "" : "s"} shared across active saved decks)
        </span>
      </div>
      <p className="text-xs leading-relaxed opacity-90">
        You can save these cards in multiple decks, but you don&rsquo;t own enough ungraded physical copies to keep all of these decks sleeved at the same time — you&rsquo;ll need to swap cards between decks before playing.
      </p>
      <ul className="space-y-1.5 text-xs">
        {alerts.slice(0, 8).map((a) => (
          <li
            key={a.cardName}
            className="p-2 rounded-xl"
            style={{ backgroundColor: "var(--surface)" }}
          >
            <span className="font-bold">{a.cardName}</span>: you own{" "}
            <strong>{a.ownedUngradedQty}</strong> ungraded, but{" "}
            <strong>{a.totalUsedAcrossActiveDecks}</strong> are used across:{" "}
            {a.decksUsingCard
              .map((d) => `${d.deckName} (${d.quantity}×)`)
              .join(", ")}
            .
          </li>
        ))}
        {alerts.length > 8 && (
          <li className="text-[11px] opacity-75">
            + {alerts.length - 8} more shared cards...
          </li>
        )}
      </ul>
    </div>
  );
}
