"use client";

import React from "react";
import { Compass, Lightbulb, ShieldAlert, Sparkles, Target } from "lucide-react";
import type { DeckPlayGuide } from "@/db/schema";

export function PlayGuidePanel({
  guide,
  onGenerate,
  generating = false,
}: {
  guide: DeckPlayGuide | null | undefined;
  onGenerate?: () => void;
  generating?: boolean;
}) {
  if (!guide) {
    return (
      <div className="card-surface p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Lightbulb className="w-5 h-5" style={{ color: "var(--accent)" }} />
            <span>How to Play &amp; Setup Guide</span>
          </h2>
          {onGenerate && (
            <button
              onClick={onGenerate}
              disabled={generating}
              className="btn-primary text-xs inline-flex items-center gap-1.5 px-3"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{generating ? "Generating..." : "Generate Tips"}</span>
            </button>
          )}
        </div>
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
          Generate a tailored setup plan, key combos, sequencing tips, and matchup watch-outs for this 60-card list.
        </p>
      </div>
    );
  }

  return (
    <div className="card-surface p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold flex items-center gap-2">
          <Lightbulb className="w-5 h-5" style={{ color: "var(--accent)" }} />
          <span>How to Play &amp; Best Setup</span>
        </h2>
        {onGenerate && (
          <button
            onClick={onGenerate}
            disabled={generating}
            className="btn-secondary text-xs px-3 py-1.5"
          >
            {generating ? "Refreshing..." : "Refresh Tips"}
          </button>
        )}
      </div>

      <div
        className="p-3.5 rounded-xl space-y-1"
        style={{ backgroundColor: "var(--accent-soft)" }}
      >
        <div
          className="text-xs font-bold uppercase tracking-wide flex items-center gap-1.5"
          style={{ color: "var(--accent)" }}
        >
          <Target className="w-3.5 h-3.5" />
          <span>Win Condition &amp; Game Plan</span>
        </div>
        <p className="text-sm leading-relaxed">{guide.winCondition}</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        {guide.setupTurns.length > 0 && (
          <div
            className="p-3.5 rounded-xl space-y-1.5"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <div className="font-bold uppercase tracking-wide flex items-center gap-1.5 opacity-80">
              <Compass className="w-3.5 h-3.5" />
              <span>Best Setup (Turns 1–2)</span>
            </div>
            <ul className="list-disc pl-4 space-y-1 leading-relaxed">
              {guide.setupTurns.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>
        )}

        {guide.keyCombos.length > 0 && (
          <div
            className="p-3.5 rounded-xl space-y-1.5"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <div className="font-bold uppercase tracking-wide flex items-center gap-1.5 opacity-80">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Key Combos &amp; Synergies</span>
            </div>
            <ul className="list-disc pl-4 space-y-1 leading-relaxed">
              {guide.keyCombos.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>
        )}

        {guide.proTips.length > 0 && (
          <div
            className="p-3.5 rounded-xl space-y-1.5"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <div className="font-bold uppercase tracking-wide flex items-center gap-1.5 opacity-80">
              <Lightbulb className="w-3.5 h-3.5" />
              <span>Sequencing &amp; Play Tips</span>
            </div>
            <ul className="list-disc pl-4 space-y-1 leading-relaxed">
              {guide.proTips.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>
        )}

        {guide.watchOuts.length > 0 && (
          <div
            className="p-3.5 rounded-xl space-y-1.5"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <div className="font-bold uppercase tracking-wide flex items-center gap-1.5 opacity-80">
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Watch-Outs &amp; Matchups</span>
            </div>
            <ul className="list-disc pl-4 space-y-1 leading-relaxed">
              {guide.watchOuts.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
