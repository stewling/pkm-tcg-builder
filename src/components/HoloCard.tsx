"use client";

import React, { useRef } from "react";

export function isCardHolographic(info: {
  variant?: string | null;
  rarity?: string | null;
  name?: string | null;
  subtypes?: string[] | null;
}): boolean {
  const variant = (info.variant ?? "").toLowerCase();
  if (
    variant === "holo" ||
    variant === "reverse" ||
    variant === "promo" ||
    variant === "stamped" ||
    variant === "firstedition"
  ) {
    return true;
  }

  const rarity = (info.rarity ?? "").toLowerCase();
  if (
    rarity.includes("holo") ||
    rarity.includes("illustration") ||
    rarity.includes("hyper") ||
    rarity.includes("ultra") ||
    rarity.includes("double rare") ||
    rarity.includes("secret") ||
    rarity.includes("shiny") ||
    rarity.includes("special") ||
    rarity.includes("ace spec") ||
    rarity.includes("radiant") ||
    rarity.includes("amazing") ||
    rarity.includes("prism") ||
    rarity.includes("full art")
  ) {
    return true;
  }

  const name = info.name ?? "";
  if (/\b(ex|EX|V|VMAX|VSTAR|GX|Radiant|Shining)\b/.test(name)) {
    return true;
  }

  const subtypes = (info.subtypes ?? []).map((s) => s.toLowerCase());
  if (
    subtypes.some((s) =>
      [
        "ex",
        "v",
        "vmax",
        "vstar",
        "gx",
        "mega",
        "radiant",
        "ace spec",
        "tera",
        "break",
        "tag team",
      ].includes(s)
    )
  ) {
    return true;
  }

  return false;
}

export function HoloCard({
  src,
  fallbackSrc = "/card-placeholder.svg",
  alt,
  holo = false,
  tiltMax = 12,
  className = "",
  imgClassName = "",
  loading = "lazy",
  children,
}: {
  src: string;
  fallbackSrc?: string;
  alt: string;
  holo?: boolean;
  tiltMax?: number;
  className?: string;
  imgClassName?: string;
  loading?: "eager" | "lazy";
  children?: React.ReactNode;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const px = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    const rx = (0.5 - py) * 2 * tiltMax;
    const ry = (px - 0.5) * 2 * tiltMax;

    el.style.setProperty("--rx", `${rx.toFixed(2)}deg`);
    el.style.setProperty("--ry", `${ry.toFixed(2)}deg`);
    el.style.setProperty("--mx", `${(px * 100).toFixed(1)}%`);
    el.style.setProperty("--my", `${(py * 100).toFixed(1)}%`);
    el.style.setProperty("--holo-active", "1");
  };

  const handlePointerLeave = () => {
    const el = wrapRef.current;
    if (!el) return;
    el.style.setProperty("--rx", "0deg");
    el.style.setProperty("--ry", "0deg");
    el.style.setProperty("--mx", "50%");
    el.style.setProperty("--my", "50%");
    el.style.setProperty("--holo-active", "0");
  };

  return (
    <div
      ref={wrapRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerCancel={handlePointerLeave}
      className={`holo-card-wrap ${holo ? "holo-enabled" : ""} ${className}`}
    >
      <div className="holo-card-inner">
        <img
          src={src}
          alt={alt}
          loading={loading}
          onError={(e) => {
            const img = e.currentTarget as HTMLImageElement;
            if (!img.dataset.fellBack && fallbackSrc && img.src !== fallbackSrc) {
              img.dataset.fellBack = "1";
              img.src = fallbackSrc;
            } else {
              img.src = "/card-placeholder.svg";
            }
          }}
          className={`w-full h-full object-cover block ${imgClassName}`}
        />
        {holo && <div className="holo-foil-layer" aria-hidden="true" />}
        <div className="holo-glare-layer" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}
