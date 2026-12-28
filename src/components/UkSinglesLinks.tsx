"use client";

import React from "react";
import { ExternalLink } from "lucide-react";
import { getUkRetailerLinks, type UkCardSearchInput } from "@/lib/uk-retailers";

export function UkSinglesLinks({
  card,
  compact = false,
}: {
  card: UkCardSearchInput;
  compact?: boolean;
}) {
  const links = getUkRetailerLinks(card);

  return (
    <div className="flex flex-wrap gap-1.5">
      {links.map((site) => (
        <a
          key={site.id}
          href={site.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium hover:opacity-85 transition-opacity"
          style={{
            backgroundColor: "var(--surface-2)",
            color: "var(--text)",
          }}
        >
          <span>{compact ? site.shortName : site.name}</span>
          <ExternalLink className="w-3 h-3 opacity-70" />
        </a>
      ))}
    </div>
  );
}
