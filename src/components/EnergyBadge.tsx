"use client";

import React from "react";

interface EnergyTheme {
  bg: string;
  border: string;
  fg: string;
  orbBg: string;
  orbFg: string;
  label: string;
}

const ENERGY_THEMES: Record<string, EnergyTheme> = {
  grass: {
    bg: "rgba(34, 197, 94, 0.18)",
    border: "rgba(34, 197, 94, 0.55)",
    fg: "#4ade80",
    orbBg: "linear-gradient(135deg, #22c55e, #15803d)",
    orbFg: "#ffffff",
    label: "Grass",
  },
  fire: {
    bg: "rgba(239, 68, 68, 0.18)",
    border: "rgba(239, 68, 68, 0.55)",
    fg: "#f87171",
    orbBg: "linear-gradient(135deg, #f97316, #dc2626)",
    orbFg: "#ffffff",
    label: "Fire",
  },
  water: {
    bg: "rgba(14, 165, 233, 0.18)",
    border: "rgba(14, 165, 233, 0.55)",
    fg: "#38bdf8",
    orbBg: "linear-gradient(135deg, #38bdf8, #0284c7)",
    orbFg: "#ffffff",
    label: "Water",
  },
  lightning: {
    bg: "rgba(234, 179, 8, 0.2)",
    border: "rgba(250, 204, 21, 0.6)",
    fg: "#facc15",
    orbBg: "linear-gradient(135deg, #fde047, #eab308)",
    orbFg: "#18181b",
    label: "Lightning",
  },
  psychic: {
    bg: "rgba(168, 85, 247, 0.2)",
    border: "rgba(168, 85, 247, 0.58)",
    fg: "#c084fc",
    orbBg: "linear-gradient(135deg, #c084fc, #7e22ce)",
    orbFg: "#ffffff",
    label: "Psychic",
  },
  fighting: {
    bg: "rgba(217, 119, 6, 0.2)",
    border: "rgba(234, 88, 12, 0.6)",
    fg: "#fb923c",
    orbBg: "linear-gradient(135deg, #ea580c, #9a3412)",
    orbFg: "#ffffff",
    label: "Fighting",
  },
  darkness: {
    bg: "rgba(71, 85, 105, 0.35)",
    border: "rgba(148, 163, 184, 0.55)",
    fg: "#cbd5e1",
    orbBg: "linear-gradient(135deg, #334155, #0f172a)",
    orbFg: "#f8fafc",
    label: "Darkness",
  },
  metal: {
    bg: "rgba(148, 163, 184, 0.22)",
    border: "rgba(148, 163, 184, 0.55)",
    fg: "#cbd5e1",
    orbBg: "linear-gradient(135deg, #94a3b8, #475569)",
    orbFg: "#0f172a",
    label: "Metal",
  },
  dragon: {
    bg: "rgba(202, 138, 4, 0.22)",
    border: "rgba(234, 179, 8, 0.6)",
    fg: "#fbbf24",
    orbBg: "linear-gradient(135deg, #f59e0b, #92400e)",
    orbFg: "#ffffff",
    label: "Dragon",
  },
  fairy: {
    bg: "rgba(236, 72, 153, 0.2)",
    border: "rgba(236, 72, 153, 0.55)",
    fg: "#f472b6",
    orbBg: "linear-gradient(135deg, #f472b6, #db2777)",
    orbFg: "#ffffff",
    label: "Fairy",
  },
  colorless: {
    bg: "rgba(148, 163, 184, 0.16)",
    border: "rgba(148, 163, 184, 0.45)",
    fg: "var(--text)",
    orbBg: "linear-gradient(135deg, #f8fafc, #cbd5e1)",
    orbFg: "#1e293b",
    label: "Colorless",
  },
};

function normalizeTypeKey(raw: string): string {
  const k = raw.trim().toLowerCase();
  if (k === "electric") return "lightning";
  if (k === "dark") return "darkness";
  if (k === "steel") return "metal";
  if (k === "normal") return "colorless";
  return ENERGY_THEMES[k] ? k : "colorless";
}

function EnergyGlyph({ typeKey, className }: { typeKey: string; className?: string }) {
  switch (typeKey) {
    case "fire":
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
          <path d="M8.4 1.3c.2 2.4-1.6 3.5-2.1 5.1-.4 1.2.1 2.2.8 2.6-.2-.9.4-1.9 1.2-2.4-.1 1.4 1.1 2 1.1 3.5 0 1.4-1 2.5-2.4 2.6 2.7.5 5.2-1.4 5.2-4.3 0-2.7-1.9-4.5-3.8-7.1zM5.6 13.7c-1.4-.6-2.3-2-2.3-3.6 0-1.5.7-2.8 1.7-3.8-.2 1.1.3 2.1.9 2.7-.2.6-.2 1.3.1 1.9.3.7.9 1.1 1.6 1.3-.5.7-1.2 1.2-2 1.5z" />
        </svg>
      );
    case "water":
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
          <path d="M8 1.5C6.2 4.3 3.5 7 3.5 9.8a4.5 4.5 0 1 0 9 0C12.5 7 9.8 4.3 8 1.5zm-.8 10.6c-1.1-.2-1.9-1.1-2-2.2 0-.3.3-.5.6-.4.2.1.3.3.3.5.1.7.6 1.2 1.3 1.3.3.1.4.3.3.6-.1.2-.3.3-.5.2z" />
        </svg>
      );
    case "grass":
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
          <path d="M13.5 2.5C8.2 2.4 4.1 5.1 3.3 9.7c-.2 1.1 0 2.1.5 2.9l2.4-2.4c.3-.3.8-.3 1.1 0s.3.8 0 1.1l-2.4 2.4c.8.5 1.8.7 2.9.5 4.6-.8 7.3-4.9 7.2-10.2 0-.8-.7-1.5-1.5-1.5z" />
        </svg>
      );
    case "lightning":
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
          <path d="M9.4 1.3 3.3 8.9h4.1l-1 5.8 6.3-7.7H8.5l.9-5.7z" />
        </svg>
      );
    case "psychic":
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
          <path d="M8 3.2C4.5 3.2 1.9 6.1 1.4 8c.5 1.9 3.1 4.8 6.6 4.8s6.1-2.9 6.6-4.8c-.5-1.9-3.1-4.8-6.6-4.8zm0 7.4A2.6 2.6 0 1 1 8 5.4a2.6 2.6 0 0 1 0 5.2zm0-3.9a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z" />
        </svg>
      );
    case "fighting":
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
          <path d="M3.2 6.8a1.4 1.4 0 0 1 2.8 0v1h.5V5.2a1.3 1.3 0 0 1 2.6 0v2.4h.5V5.8a1.3 1.3 0 0 1 2.6 0v3.9c0 2.6-1.8 4.6-4.4 4.6h-.6c-2.2 0-4-1.7-4-3.9V6.8z" />
        </svg>
      );
    case "darkness":
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
          <path d="M10.7 2.2a5.8 5.8 0 1 0 3.1 10.6 4.7 4.7 0 0 1-3.1-10.6z" />
        </svg>
      );
    case "metal":
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
          <path d="M8 1.6 13.4 4.8v6.4L8 14.4 2.6 11.2V4.8L8 1.6zm0 2.6L5 6v4l3 1.8L11 10V6L8 4.2z" />
        </svg>
      );
    case "dragon":
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
          <path d="M2.2 11.6C3.5 7 6.8 3.6 13.5 2.7c-1.7 2.4-1.8 4.5-.8 6.4-1.8-.3-3.1.2-4.2 1.2 1 .4 1.7 1.2 2 2.2-2.8.8-5.7.6-8.3-.9z" />
        </svg>
      );
    case "fairy":
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
          <path d="M8 1.4 9.7 6l4.9 2-4.9 2L8 14.6 6.3 10l-4.9-2 4.9-2L8 1.4z" />
        </svg>
      );
    case "colorless":
    default:
      return (
        <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden="true">
          <path d="M8 1.6 9.8 5.6l4.4.5-3.3 3 .9 4.3L8 11.2 4.2 13.4l.9-4.3-3.3-3 4.4-.5L8 1.6z" />
        </svg>
      );
  }
}

export function EnergyOrb({
  type,
  size = "sm",
  title,
}: {
  type: string;
  size?: "xs" | "sm" | "md";
  title?: string;
}) {
  const key = normalizeTypeKey(type);
  const theme = ENERGY_THEMES[key];
  const dims =
    size === "xs"
      ? "w-4 h-4"
      : size === "md"
        ? "w-6 h-6"
        : "w-5 h-5";
  const iconDims =
    size === "xs"
      ? "w-2.5 h-2.5"
      : size === "md"
        ? "w-3.5 h-3.5"
        : "w-3 h-3";

  return (
    <span
      title={title ?? theme.label}
      className={`${dims} rounded-full inline-flex items-center justify-center shrink-0 shadow-sm ring-1 ring-black/25`}
      style={{
        background: theme.orbBg,
        color: theme.orbFg,
      }}
    >
      <EnergyGlyph typeKey={key} className={iconDims} />
    </span>
  );
}

export function EnergyBadge({
  type,
  compact = false,
}: {
  type: string;
  compact?: boolean;
}) {
  const key = normalizeTypeKey(type);
  const theme = ENERGY_THEMES[key];

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-semibold ${
        compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-xs"
      }`}
      style={{
        backgroundColor: theme.bg,
        borderColor: theme.border,
        color: theme.fg,
      }}
    >
      <EnergyOrb type={type} size="xs" />
      <span>{theme.label}</span>
    </span>
  );
}

export function EnergyCost({
  cost,
  size = "xs",
}: {
  cost: string[];
  size?: "xs" | "sm";
}) {
  if (!cost || cost.length === 0) {
    return (
      <span
        className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full border opacity-75"
        style={{ backgroundColor: "var(--surface)" }}
      >
        Free
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 flex-wrap">
      {cost.map((c, idx) => (
        <EnergyOrb key={`${c}-${idx}`} type={c} size={size} />
      ))}
    </span>
  );
}
