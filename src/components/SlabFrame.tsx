"use client";

import React from "react";

interface SlabFrameProps {
  company: string | null | undefined;
  grade: string | null | undefined;
  cardName: string;
  compact?: boolean;
  children: React.ReactNode;
}

function getSlabTheme(company: string | null | undefined) {
  const c = (company ?? "").trim().toUpperCase();
  if (c === "PSA") {
    return {
      headerBg: "linear-gradient(135deg, #dc2626 0%, #991b1b 100%)",
      border: "rgba(239, 68, 68, 0.7)",
      badgeBg: "#ffffff",
      badgeFg: "#991b1b",
      label: "PSA",
    };
  }
  if (c === "ACE") {
    return {
      headerBg: "linear-gradient(135deg, #0ea5e9 0%, #6366f1 55%, #10b981 100%)",
      border: "rgba(56, 189, 248, 0.7)",
      badgeBg: "#0f172a",
      badgeFg: "#38bdf8",
      label: "ACE",
    };
  }
  if (c === "CGC") {
    return {
      headerBg: "linear-gradient(135deg, #1d4ed8 0%, #1e3a8a 100%)",
      border: "rgba(59, 130, 246, 0.7)",
      badgeBg: "#facc15",
      badgeFg: "#1e293b",
      label: "CGC",
    };
  }
  if (c === "BGS") {
    return {
      headerBg: "linear-gradient(135deg, #ca8a04 0%, #713f12 100%)",
      border: "rgba(234, 179, 8, 0.75)",
      badgeBg: "#1c1917",
      badgeFg: "#fde047",
      label: "BGS",
    };
  }
  return {
    headerBg: "linear-gradient(135deg, #475569 0%, #1e293b 100%)",
    border: "rgba(148, 163, 184, 0.6)",
    badgeBg: "#f8fafc",
    badgeFg: "#0f172a",
    label: c || "SLAB",
  };
}

/**
 * Renders a Collectr-style acrylic graded slab shell with a colour-coded company header
 * above the card artwork (PSA red, ACE UK gradient, CGC blue/gold, BGS gold/black).
 */
export function SlabFrame({
  company,
  grade,
  cardName,
  compact = false,
  children,
}: SlabFrameProps) {
  const theme = getSlabTheme(company);
  return (
    <div
      className="rounded-xl p-1 shadow-lg"
      style={{
        background:
          "linear-gradient(160deg, rgba(255,255,255,0.22), rgba(15,23,42,0.55))",
        border: `1.5px solid ${theme.border}`,
      }}
    >
      <div
        className={`rounded-t-lg flex items-center justify-between gap-1 text-white ${
          compact ? "px-1.5 py-0.5 mb-1" : "px-2 py-1 mb-1"
        }`}
        style={{ background: theme.headerBg }}
      >
        <div className="min-w-0 flex-1">
          <div className="text-[8px] sm:text-[9px] font-black tracking-wider uppercase opacity-90 leading-none">
            {theme.label}
          </div>
          {!compact && (
            <div className="text-[8px] truncate opacity-85 leading-tight">
              {cardName}
            </div>
          )}
        </div>
        <span
          className="px-1.5 py-0.5 rounded font-black text-[9px] sm:text-[10px] leading-none shrink-0 shadow-sm"
          style={{ backgroundColor: theme.badgeBg, color: theme.badgeFg }}
        >
          {grade || "10"}
        </span>
      </div>
      <div className="rounded-b-lg overflow-hidden">{children}</div>
    </div>
  );
}
