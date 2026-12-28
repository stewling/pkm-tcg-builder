"use client";

import React, { useEffect, useState } from "react";
import { Camera, Plus, X } from "lucide-react";

interface SetOption {
  id: string;
  name: string;
  series: string;
  ptcgoCode: string;
}

interface AddPromoCardModalProps {
  sets: SetOption[];
  defaultSetId?: string;
  onClose: () => void;
  onCreated: (summary: string) => void;
}

const POKEMON_TYPES = [
  "",
  "Grass",
  "Fire",
  "Water",
  "Lightning",
  "Psychic",
  "Fighting",
  "Darkness",
  "Metal",
  "Dragon",
  "Colorless",
  "Fairy",
];

export function AddPromoCardModal({
  sets,
  defaultSetId,
  onClose,
  onCreated,
}: AddPromoCardModalProps) {
  // Default to current set filter, or auto-pick MEP / SVP Black Star Promos if available
  const preferredDefault =
    defaultSetId ||
    sets.find((s) => /\bmep\b|mega evolution.*promo/i.test(s.name) || s.id === "mep")?.id ||
    sets.find((s) => /\bsvp\b|scarlet.*promo/i.test(s.name) || s.id === "svp")?.id ||
    sets[0]?.id ||
    "";

  const [setId, setSetId] = useState(preferredDefault);
  const [name, setName] = useState("");
  const [localId, setLocalId] = useState("");
  const [supertype, setSupertype] = useState<"Pokemon" | "Trainer" | "Energy">(
    "Pokemon"
  );
  const [type, setType] = useState("");
  const [hp, setHp] = useState("");
  const [rarity, setRarity] = useState("Promo");
  const [regulationMark, setRegulationMark] = useState("I");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setId || !name.trim() || !localId.trim()) {
      setError("Please select a set and enter the card name and promo number.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("setId", setId);
      form.append("name", name.trim());
      form.append("localId", localId.trim());
      form.append("supertype", supertype);
      if (type) form.append("type", type);
      if (hp.trim()) form.append("hp", hp.trim());
      form.append("rarity", rarity.trim() || "Promo");
      if (regulationMark.trim()) form.append("regulationMark", regulationMark.trim());
      if (imageFile) form.append("image", imageFile);

      const res = await fetch("/api/admin/cards", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to add promo card.");
        return;
      }

      const artNote =
        data.artworkSource === "uploaded"
          ? "with uploaded photo + visual fingerprint"
          : data.artworkSource === "limitless_auto"
            ? "with auto-fetched official promo artwork + visual fingerprint"
            : "(no photo yet — you can upload one anytime via Replace Artwork)";

      onCreated(`Added ${name.trim()} #${localId.trim()} (${data.setName}) ${artNote}!`);
      onClose();
    } catch {
      setError("Network error while saving card.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="card-surface w-full max-w-md max-h-[90dvh] overflow-y-auto p-5 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold">Add Missing / Promo Card</h2>
            <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
              Add brand-new UK promos (e.g. MEP / SVP Black Star Promos) before upstream catalogs update.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg opacity-75 hover:opacity-100"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div
            className="p-2.5 rounded-lg text-xs font-semibold border"
            style={{
              backgroundColor: "rgba(239,68,68,0.14)",
              borderColor: "var(--danger)",
              color: "var(--danger)",
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold mb-1">UK Set / Promo Series</label>
            <select
              value={setId}
              onChange={(e) => setSetId(e.target.value)}
              className="input-field text-xs"
              required
            >
              {sets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} {s.ptcgoCode ? `(${s.ptcgoCode})` : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="block font-semibold mb-1">Card Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Mega Lucario ex"
                className="input-field text-xs"
                required
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Promo #</label>
              <input
                type="text"
                value={localId}
                onChange={(e) => setLocalId(e.target.value)}
                placeholder="e.g. 053"
                className="input-field text-xs"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block font-semibold mb-1">Category</label>
              <select
                value={supertype}
                onChange={(e) =>
                  setSupertype(e.target.value as "Pokemon" | "Trainer" | "Energy")
                }
                className="input-field text-xs"
              >
                <option value="Pokemon">Pokémon</option>
                <option value="Trainer">Trainer</option>
                <option value="Energy">Energy</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value)}
                disabled={supertype !== "Pokemon"}
                className="input-field text-xs disabled:opacity-50"
              >
                <option value="">Any / None</option>
                {POKEMON_TYPES.filter(Boolean).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">HP</label>
              <input
                type="text"
                inputMode="numeric"
                value={hp}
                disabled={supertype !== "Pokemon"}
                onChange={(e) => setHp(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
                placeholder="e.g. 260"
                className="input-field text-xs disabled:opacity-50"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold mb-1">Rarity</label>
              <input
                type="text"
                value={rarity}
                onChange={(e) => setRarity(e.target.value)}
                placeholder="Promo"
                className="input-field text-xs"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Regulation Mark</label>
              <input
                type="text"
                value={regulationMark}
                onChange={(e) => setRegulationMark(e.target.value.toUpperCase().slice(0, 2))}
                placeholder="e.g. I or J"
                className="input-field text-xs"
              />
            </div>
          </div>

          <div
            className="p-3 rounded-xl border space-y-1.5"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <label className="font-semibold flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5" />
              <span>Card Photo (Optional)</span>
            </label>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => setImageFile(e.target.files?.[0] ?? null)}
              className="block w-full text-[11px]"
            />
            <p className="text-[10px]" style={{ color: "var(--text-muted)" }}>
              For MEP / SVP / SWSH Black Star Promos, leave blank to auto-fetch the official scan if available — or upload/snap your own card photo and it will be fingerprinted for scanning right away!
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary text-xs px-3.5 py-2"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn-primary text-xs px-4 py-2 inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{saving ? "Saving & Indexing..." : "Add Promo Card"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
