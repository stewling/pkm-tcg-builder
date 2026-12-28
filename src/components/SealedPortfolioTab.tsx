"use client";

import React, { useState } from "react";
import { Minus, Package, Plus, Trash2 } from "lucide-react";
import { formatGbp } from "@/lib/pricing";

export interface SealedItemRow {
  id: string;
  name: string;
  productType: string;
  setId: string | null;
  setName: string | null;
  setLogoUrl: string;
  quantity: number;
  paidUnitGbp: number | null;
  estUnitGbp: number | null;
  paidTotalGbp: number | null;
  estTotalGbp: number | null;
  gainLossGbp: number | null;
  notes: string;
}

export interface SealedSummary {
  totalItems: number;
  totalQty: number;
  totalEstGbp: number;
  totalPaidGbp: number;
  gainLossGbp: number | null;
  gainLossPct: number | null;
}

const PRODUCT_TYPE_LABELS: Record<string, string> = {
  booster_box: "Booster Box",
  etb: "Elite Trainer Box (ETB)",
  bundle: "Booster Bundle",
  tin: "Tin",
  collection_box: "Collection Box",
  blister: "Blister Pack",
  pack: "Sleeved Booster Pack",
  other: "Other Sealed",
};

interface SealedPortfolioTabProps {
  items: SealedItemRow[];
  summary: SealedSummary;
  sets: Array<{ id: string; name: string }>;
  onRefresh: () => Promise<void>;
}

export function SealedPortfolioTab({
  items,
  summary,
  sets,
  onRefresh,
}: SealedPortfolioTabProps) {
  const [name, setName] = useState("");
  const [productType, setProductType] = useState("etb");
  const [setId, setSetId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [paidGbp, setPaidGbp] = useState("");
  const [estGbp, setEstGbp] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const paidNum = paidGbp.trim() ? Number.parseFloat(paidGbp.trim()) : null;
      const estNum = estGbp.trim() ? Number.parseFloat(estGbp.trim()) : null;
      const res = await fetch("/api/sealed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          productType,
          setId: setId || null,
          quantity: Math.max(1, Number.parseInt(quantity, 10) || 1),
          paidUnitGbp:
            paidNum !== null && Number.isFinite(paidNum) ? paidNum : null,
          estUnitGbp:
            estNum !== null && Number.isFinite(estNum) ? estNum : null,
          notes: notes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to add sealed product.");
        return;
      }
      setName("");
      setQuantity("1");
      setPaidGbp("");
      setEstGbp("");
      setNotes("");
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const patchSealed = async (payload: Record<string, unknown>) => {
    await fetch("/api/sealed", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    await onRefresh();
  };

  const deleteSealed = async (id: string) => {
    await fetch(`/api/sealed?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await onRefresh();
  };

  return (
    <div className="space-y-4">
      {/* Add Sealed Product Form */}
      <form onSubmit={handleAdd} className="card-surface p-4 space-y-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="font-bold text-sm flex items-center gap-1.5">
            <Package className="w-4 h-4" style={{ color: "var(--accent)" }} />
            <span>Add UK Sealed Product</span>
          </div>
          <span className="text-[11px] opacity-75">
            {summary.totalQty} sealed item{summary.totalQty === 1 ? "" : "s"} ·{" "}
            <strong>{formatGbp(summary.totalEstGbp)}</strong>
          </span>
        </div>

        {error && (
          <div className="text-xs font-semibold" style={{ color: "var(--danger)" }}>
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Prismatic Evolutions PC ETB"
            className="input-field text-xs sm:col-span-2"
            required
          />
          <select
            value={productType}
            onChange={(e) => setProductType(e.target.value)}
            className="input-field text-xs"
          >
            {Object.entries(PRODUCT_TYPE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <select
            value={setId}
            onChange={(e) => setSetId(e.target.value)}
            className="input-field text-xs col-span-2 sm:col-span-1"
          >
            <option value="">Linked Set (Optional)</option>
            {sets.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <input
            type="text"
            inputMode="numeric"
            value={quantity}
            onChange={(e) =>
              setQuantity(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))
            }
            placeholder="Qty (1)"
            className="input-field text-xs"
          />

          <input
            type="text"
            inputMode="decimal"
            value={paidGbp}
            onChange={(e) =>
              setPaidGbp(e.target.value.replace(/[^0-9.]/g, "").slice(0, 8))
            }
            placeholder="Paid £ each (e.g. 49.99)"
            className="input-field text-xs"
          />

          <input
            type="text"
            inputMode="decimal"
            value={estGbp}
            onChange={(e) =>
              setEstGbp(e.target.value.replace(/[^0-9.]/g, "").slice(0, 8))
            }
            placeholder="Est. Value £ each"
            className="input-field text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional notes (e.g. Pokémon Center UK Exclusive, acrylic case)"
            className="input-field text-xs flex-1 min-w-[200px]"
          />
          <button
            type="submit"
            disabled={saving}
            className="btn-primary text-xs px-4 py-2 inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{saving ? "Adding..." : "Add Sealed"}</span>
          </button>
        </div>
      </form>

      {/* Sealed Inventory List */}
      {items.length === 0 ? (
        <div className="card-surface p-8 text-center space-y-1.5">
          <Package className="w-8 h-8 mx-auto opacity-45" />
          <p className="text-sm font-semibold">No sealed products tracked yet</p>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Track UK Booster Boxes, ETBs, Booster Bundles, and Tins alongside your singles — their total value automatically rolls into your Portfolio Hero!
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="card-surface p-3.5 flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="text-[10px] font-bold px-2 py-0.5 rounded-full uppercase"
                      style={{
                        backgroundColor: "var(--accent-soft)",
                        color: "var(--accent)",
                      }}
                    >
                      {PRODUCT_TYPE_LABELS[item.productType] ?? item.productType}
                    </span>
                    {item.setName && (
                      <span className="text-[10px] opacity-70 truncate">
                        {item.setName}
                      </span>
                    )}
                  </div>
                  <div className="font-bold text-sm truncate">{item.name}</div>
                  {item.notes && (
                    <div
                      className="text-[11px] truncate"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {item.notes}
                    </div>
                  )}
                </div>

                {item.setLogoUrl && (
                  <img
                    src={item.setLogoUrl}
                    alt={item.setName ?? ""}
                    className="h-7 max-w-[78px] object-contain shrink-0"
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      patchSealed({ id: item.id, quantity: item.quantity - 1 })
                    }
                    className="w-7 h-7 rounded-lg border flex items-center justify-center"
                    style={{ backgroundColor: "var(--surface-2)" }}
                    aria-label="Decrease quantity"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-6 text-center font-bold">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      patchSealed({ id: item.id, quantity: item.quantity + 1 })
                    }
                    className="w-7 h-7 rounded-lg border flex items-center justify-center"
                    style={{ backgroundColor: "var(--surface-2)" }}
                    aria-label="Increase quantity"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const raw = window.prompt(
                        `Update estimated UK market value (£ each) for ${item.name}:`,
                        item.estUnitGbp !== null ? String(item.estUnitGbp) : ""
                      );
                      if (raw === null) return;
                      const n = Number.parseFloat(raw.trim());
                      if (Number.isFinite(n) && n >= 0) {
                        patchSealed({
                          id: item.id,
                          estUnitGbp: Math.round(n * 100) / 100,
                        });
                      }
                    }}
                    className="text-right hover:opacity-80"
                    title="Tap to update current UK market value"
                  >
                    <div
                      className="font-extrabold text-sm"
                      style={{ color: "var(--success)" }}
                    >
                      {item.estTotalGbp !== null
                        ? formatGbp(item.estTotalGbp)
                        : "Set £"}
                    </div>
                    {item.paidTotalGbp !== null && (
                      <div className="text-[10px] opacity-75">
                        Paid {formatGbp(item.paidTotalGbp)}
                        {item.gainLossGbp !== null && (
                          <span
                            className="font-bold ml-1"
                            style={{
                              color:
                                item.gainLossGbp >= 0
                                  ? "var(--success)"
                                  : "var(--danger)",
                            }}
                          >
                            ({item.gainLossGbp >= 0 ? "+" : ""}
                            {formatGbp(item.gainLossGbp)})
                          </span>
                        )}
                      </div>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => deleteSealed(item.id)}
                    className="p-1.5 rounded-lg opacity-65 hover:opacity-100"
                    aria-label="Delete sealed product"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
