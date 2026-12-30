"use client";

import React, { useEffect, useState } from "react";
import {
  Award,
  Camera,
  ExternalLink,
  FolderHeart,
  Globe,
  Heart,
  Lock,
  PackageOpen,
  Plus,
  Receipt,
  Save,
  ShieldAlert,
  Star,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { UkSinglesLinks } from "./UkSinglesLinks";
import { EnergyBadge, EnergyCost } from "./EnergyBadge";
import { HoloCard, isCardHolographic } from "./HoloCard";
import { PriceRangeBox } from "./PriceTag";
import {
  CARD_LANGUAGES,
  getGradingVerifyUrl,
} from "@/lib/collector-utils";
import { formatGbp } from "@/lib/pricing";
import type { CardAbility, CardAttack, CardPricing } from "@/db/schema";

export interface ExplorerCard {
  id: string;
  setId: string;
  setName: string;
  setSeries?: string;
  setReleaseDate?: string | null;
  setOfficialCount?: number | null;
  setTotalCount?: number | null;
  ptcgoCode?: string | null;
  localId: string;
  name: string;
  supertype: string;
  subtypes: string[];
  hp: number | null;
  types: string[];
  evolvesFrom?: string | null;
  abilities: CardAbility[];
  attacks: CardAttack[];
  retreatCost: number | null;
  regulationMark: string | null;
  rarity: string | null;
  roleTags: string[];
  rulesText?: string | null;
  thumbUrl: string;
  highResUrl: string;
  pricing?: CardPricing | null;
  ownedUngraded?: number;
  ownedGraded?: number;
  inWishlist?: boolean;
}

let cachedIsAdmin: boolean | null = null;

interface ExistingOwnedEntry {
  id: string;
  variant: string;
  condition: string;
  language?: string;
  quantity: number;
  isGraded: boolean;
  isFavorite: boolean;
  excludeFromDecks: boolean;
  isPackPull: boolean;
  customCollectionId: string | null;
  gradingCompany: string | null;
  gradeValue: string | null;
  certNumber?: string | null;
  slabValueGbp?: number | null;
  forTradeQty: number;
  paidUnitGbp: number | null;
  binderTag: string | null;
}

export function CardDetailModal({
  card,
  onClose,
  onUpdated,
}: {
  card: ExplorerCard;
  onClose: () => void;
  onUpdated?: () => void;
}) {
  const [existingEntries, setExistingEntries] = useState<ExistingOwnedEntry[]>([]);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [modalTab, setModalTab] = useState<"collection" | "info" | "prices">(
    "collection"
  );
  const [priceHistory, setPriceHistory] = useState<
    Array<{ date: string; avgGbp: number }>
  >([]);
  const [cardMeta, setCardMeta] = useState<{
    setName?: string;
    setSeries?: string | null;
    setReleaseDate?: string | null;
    setOfficialCount?: number | null;
    setTotalCount?: number | null;
    ptcgoCode?: string | null;
    localId?: string;
    supertype?: string;
    rarity?: string | null;
    regulationMark?: string | null;
    evolvesFrom?: string | null;
    retreatCost?: number | null;
    legalities?: { standard?: boolean; expanded?: boolean };
  } | null>(null);
  const [variant, setVariant] = useState("normal");
  const [condition, setCondition] = useState("NM");
  const [language, setLanguage] = useState("EN");
  const [quantityInput, setQuantityInput] = useState("1");
  const rawParsedQty = Number.parseInt(quantityInput, 10);
  const minAllowedQty = editingEntryId ? 0 : 1;
  const parsedQty = Number.isNaN(rawParsedQty)
    ? minAllowedQty
    : Math.max(minAllowedQty, Math.min(99, rawParsedQty));
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [showSellForm, setShowSellForm] = useState(false);
  const [sellDisposition, setSellDisposition] = useState<"sold" | "traded">("sold");
  const [sellQtyInput, setSellQtyInput] = useState("1");
  const [sellProceedsInput, setSellProceedsInput] = useState("");
  const [sellFeesInput, setSellFeesInput] = useState("");
  const [sellNotes, setSellNotes] = useState("");
  const [paidGbpInput, setPaidGbpInput] = useState("");
  const [isPackPull, setIsPackPull] = useState(false);
  const [isGraded, setIsGraded] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [excludeFromDecks, setExcludeFromDecks] = useState(false);
  const [customCollectionId, setCustomCollectionId] = useState<string>("");
  const [customCollections, setCustomCollections] = useState<
    Array<{ id: string; name: string; excludeFromDecks: boolean }>
  >([]);
  const [gradingCompany, setGradingCompany] = useState("ACE");
  const [gradeValue, setGradeValue] = useState("10");
  const [certNumber, setCertNumber] = useState("");
  const [slabValueInput, setSlabValueInput] = useState("");
  const [forTradeInput, setForTradeInput] = useState("0");
  const parsedForTrade = Math.min(
    parsedQty,
    Math.max(0, Number.parseInt(forTradeInput, 10) || 0)
  );
  const [binderTag, setBinderTag] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [wished, setWished] = useState(Boolean(card.inWishlist));
  const [isAdmin, setIsAdmin] = useState<boolean>(Boolean(cachedIsAdmin));
  const [uploadingArt, setUploadingArt] = useState(false);
  const [artOverrideUrl, setArtOverrideUrl] = useState<string | null>(null);

  const hydrateFromEntry = (entry: ExistingOwnedEntry) => {
    setEditingEntryId(entry.id);
    setConfirmingRemove(false);
    setShowSellForm(false);
    setVariant(entry.variant || "normal");
    setCondition(entry.isGraded ? "Graded" : entry.condition || "NM");
    setLanguage(entry.language || "EN");
    setQuantityInput(String(entry.quantity || 1));
    setSellQtyInput("1");
    setIsPackPull(Boolean(entry.isPackPull));
    setPaidGbpInput(
      !entry.isPackPull && entry.paidUnitGbp !== null && entry.paidUnitGbp !== undefined
        ? String(entry.paidUnitGbp)
        : ""
    );
    setIsGraded(Boolean(entry.isGraded));
    setIsFavorite(Boolean(entry.isFavorite));
    setExcludeFromDecks(Boolean(entry.excludeFromDecks));
    setCustomCollectionId(entry.customCollectionId || "");
    setGradingCompany(entry.gradingCompany || "ACE");
    setGradeValue(entry.gradeValue || "10");
    setCertNumber(entry.certNumber || "");
    setSlabValueInput(
      entry.slabValueGbp !== null && entry.slabValueGbp !== undefined
        ? String(entry.slabValueGbp)
        : ""
    );
    setForTradeInput(String(entry.forTradeQty || 0));
    setBinderTag(entry.binderTag || "");
  };

  const resetToNewCopyForm = () => {
    setEditingEntryId(null);
    setConfirmingRemove(false);
    setShowSellForm(false);
    setVariant("normal");
    setCondition("NM");
    setLanguage("EN");
    setQuantityInput("1");
    setIsPackPull(false);
    setPaidGbpInput("");
    setIsGraded(false);
    setIsFavorite(false);
    setExcludeFromDecks(false);
    setCustomCollectionId("");
    setGradingCompany("ACE");
    setGradeValue("10");
    setCertNumber("");
    setSlabValueInput("");
    setForTradeInput("0");
    setBinderTag("");
    setFeedback(null);
  };

  useEffect(() => {
    // Lock background page scroll (including iOS Safari & Android Chrome) while modal is open
    const scrollY = window.scrollY;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    const prevBodyPosition = document.body.style.position;
    const prevBodyTop = document.body.style.top;
    const prevBodyWidth = document.body.style.width;

    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      document.body.style.position = prevBodyPosition;
      document.body.style.top = prevBodyTop;
      document.body.style.width = prevBodyWidth;
      window.scrollTo(0, scrollY);
    };
  }, [onClose]);

  useEffect(() => {
    fetch("/api/custom-collections")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.collections && setCustomCollections(d.collections))
      .catch(() => {});

    // Load user's saved collection entries for this card so Favourite, Collector Only, Paid £, Pack Pull, etc. stay synced!
    fetch(`/api/collection?cardId=${encodeURIComponent(card.id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list: ExistingOwnedEntry[] = d?.items ?? [];
        setExistingEntries(list);
        if (list.length > 0) {
          hydrateFromEntry(list[0]);
        }
      })
      .catch(() => {});

    fetch(`/api/cards/${encodeURIComponent(card.id)}/price-history`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.points)) {
          setPriceHistory(d.points);
        }
        if (d?.cardMeta) {
          setCardMeta(d.cardMeta);
        }
      })
      .catch(() => {});

    if (cachedIsAdmin === null) {
      fetch("/api/auth/me")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const adminFlag = d?.user?.role === "admin";
          cachedIsAdmin = adminFlag;
          setIsAdmin(adminFlag);
        })
        .catch(() => {});
    }
  }, [card.id]);

  const uploadAdminArtwork = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadingArt(true);
    setFeedback(null);
    try {
      const form = new FormData();
      form.append("image", file);
      const res = await fetch(
        `/api/admin/cards/${encodeURIComponent(card.id)}/artwork`,
        {
          method: "POST",
          body: form,
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data.error ?? "Failed to upload artwork");
      } else {
        setArtOverrideUrl(data.highResUrl || data.thumbUrl);
        setFeedback("Custom card artwork saved & fingerprinted for offline scanning!");
        onUpdated?.();
      }
    } catch {
      setFeedback("Network error while uploading artwork.");
    } finally {
      setUploadingArt(false);
    }
  };

  const displayArtUrl = artOverrideUrl || card.highResUrl || card.thumbUrl;
  const isPlaceholder =
    !artOverrideUrl &&
    (!card.thumbUrl || card.thumbUrl.includes("card-placeholder.svg"));

  const selectedCol = customCollections.find((c) => c.id === customCollectionId);
  const effectiveDeckExcluded =
    isGraded || excludeFromDecks || Boolean(selectedCol?.excludeFromDecks);

  const saveOrAddCollection = async (forceAddNew = false) => {
    setSaving(true);
    setFeedback(null);
    try {
      const parsedPaid =
        !isPackPull && paidGbpInput.trim()
          ? Number.parseFloat(paidGbpInput.trim())
          : null;
      const validPaidGbp =
        parsedPaid !== null && Number.isFinite(parsedPaid) && parsedPaid >= 0
          ? Math.round(parsedPaid * 100) / 100
          : null;

      const parsedSlabVal =
        isGraded && slabValueInput.trim()
          ? Number.parseFloat(slabValueInput.trim())
          : null;
      const validSlabValueGbp =
        parsedSlabVal !== null &&
        Number.isFinite(parsedSlabVal) &&
        parsedSlabVal >= 0
          ? Math.round(parsedSlabVal * 100) / 100
          : null;

      const isUpdating = Boolean(editingEntryId) && !forceAddNew;

      const res = await fetch("/api/collection", {
        method: isUpdating ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isUpdating
            ? {
                id: editingEntryId,
                variant,
                condition,
                language,
                isGraded,
                isFavorite,
                excludeFromDecks,
                isPackPull,
                customCollectionId: customCollectionId || null,
                gradingCompany: isGraded ? gradingCompany : null,
                gradeValue: isGraded ? gradeValue : null,
                certNumber: isGraded ? certNumber.trim() || null : null,
                slabValueGbp: isGraded ? validSlabValueGbp : null,
                quantity: parsedQty,
                forTradeQty: effectiveDeckExcluded ? 0 : parsedForTrade,
                paidGbp: isPackPull ? null : validPaidGbp,
                binderTag,
              }
            : {
                cardId: card.id,
                variant,
                condition,
                language,
                isGraded,
                isFavorite,
                excludeFromDecks,
                isPackPull,
                customCollectionId: customCollectionId || null,
                gradingCompany: isGraded ? gradingCompany : null,
                gradeValue: isGraded ? gradeValue : null,
                certNumber: isGraded ? certNumber.trim() || null : null,
                slabValueGbp: isGraded ? validSlabValueGbp : null,
                quantity: parsedQty,
                forTradeQty: effectiveDeckExcluded ? 0 : parsedForTrade,
                paidGbp: isPackPull ? null : validPaidGbp,
                binderTag,
              }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback(data.error ?? "Failed to save card");
      } else {
        const wasDeleted = Boolean(data.deleted);
        setConfirmingRemove(false);
        setFeedback(
          wasDeleted
            ? `Removed ${card.name} from your collection.`
            : isUpdating
              ? `Saved changes for ${card.name}!`
              : isGraded
                ? `Added graded ${gradingCompany} ${gradeValue} slab to collector binder!`
                : `Added ${parsedQty}× ${card.name}${selectedCol ? ` into ${selectedCol.name}` : ""} to your collection!`
        );
        // Refresh saved entries inside modal so pills & fields stay 100% synced
        const fresh = await fetch(
          `/api/collection?cardId=${encodeURIComponent(card.id)}`
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);
        if (fresh?.items) {
          setExistingEntries(fresh.items);
          if (wasDeleted) {
            if (fresh.items.length > 0) {
              hydrateFromEntry(fresh.items[0]);
            } else {
              resetToNewCopyForm();
              setFeedback(`Removed ${card.name} from your collection.`);
            }
          } else {
            const activeId = data.item?.id ?? editingEntryId;
            const match = fresh.items.find(
              (x: ExistingOwnedEntry) => x.id === activeId
            );
            if (match) hydrateFromEntry(match);
          }
        }
        onUpdated?.();
      }
    } finally {
      setSaving(false);
    }
  };

  const removeCurrentEntry = async () => {
    if (!editingEntryId) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/collection?id=${encodeURIComponent(editingEntryId)}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback(data.error ?? "Failed to remove card");
      } else {
        setConfirmingRemove(false);
        const fresh = await fetch(
          `/api/collection?cardId=${encodeURIComponent(card.id)}`
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);
        const remaining: ExistingOwnedEntry[] = fresh?.items ?? [];
        setExistingEntries(remaining);
        if (remaining.length > 0) {
          hydrateFromEntry(remaining[0]);
        } else {
          resetToNewCopyForm();
        }
        setFeedback(`Removed ${card.name} from your collection.`);
        onUpdated?.();
      }
    } finally {
      setSaving(false);
    }
  };

  const submitSoldOrTraded = async () => {
    if (!editingEntryId) return;
    setSaving(true);
    setFeedback(null);
    try {
      const qty = Math.max(
        1,
        Math.min(parsedQty || 1, Number.parseInt(sellQtyInput, 10) || 1)
      );
      const proceeds = Math.max(0, Number.parseFloat(sellProceedsInput) || 0);
      const fees = Math.max(0, Number.parseFloat(sellFeesInput) || 0);

      const res = await fetch("/api/collection/ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          collectionItemId: editingEntryId,
          disposition: sellDisposition,
          quantity: qty,
          proceedsGbp: Math.round(proceeds * 100) / 100,
          feesGbp: Math.round(fees * 100) / 100,
          notes: sellNotes.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback(data.error ?? "Failed to log sale/trade");
      } else {
        setShowSellForm(false);
        setSellProceedsInput("");
        setSellFeesInput("");
        setSellNotes("");
        const fresh = await fetch(
          `/api/collection?cardId=${encodeURIComponent(card.id)}`
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);
        const remaining: ExistingOwnedEntry[] = fresh?.items ?? [];
        setExistingEntries(remaining);
        if (remaining.length > 0) {
          const match = remaining.find((x) => x.id === editingEntryId);
          hydrateFromEntry(match ?? remaining[0]);
        } else {
          resetToNewCopyForm();
        }
        setFeedback(
          `Logged ${qty}× ${card.name} as ${sellDisposition === "traded" ? "Traded" : "Sold"} (${formatGbp(proceeds)}) in your Sold/Traded Ledger!`
        );
        onUpdated?.();
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleWishlist = async () => {
    if (wished) {
      await fetch(`/api/wishlist?cardId=${encodeURIComponent(card.id)}`, {
        method: "DELETE",
      });
      setWished(false);
      setFeedback("Removed from Wishlist.");
    } else {
      await fetch("/api/wishlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardId: card.id,
          desiredVariant: variant,
          desiredQuantity: 1,
          priority: "normal",
        }),
      });
      setWished(true);
      setFeedback("Added to your Wishlist!");
    }
    onUpdated?.();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/70 p-0 md:p-4 overscroll-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl md:rounded-2xl border p-5 space-y-5"
        style={{ backgroundColor: "var(--surface)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold leading-tight">{card.name}</h2>
            <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
              {card.setName} · #{card.localId}
              {card.rarity ? ` · ${card.rarity}` : ""}
              {card.regulationMark ? ` · Reg ${card.regulationMark}` : ""}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl"
            style={{ backgroundColor: "var(--surface-2)" }}
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col items-center">
            <HoloCard
              src={displayArtUrl}
              fallbackSrc={card.thumbUrl || "/card-placeholder.svg"}
              alt={card.name}
              holo={isCardHolographic({
                variant,
                rarity: card.rarity,
                name: card.name,
                subtypes: card.subtypes,
              })}
              tiltMax={13}
              loading="eager"
              className="w-56 sm:w-full max-w-[260px] aspect-[245/342] rounded-xl shadow-xl"
            />
            {isAdmin && (
              <label
                className={`mt-2.5 inline-flex items-center gap-1.5 text-xs cursor-pointer ${
                  isPlaceholder
                    ? "btn-primary px-3 py-1.5 min-h-[36px]"
                    : "btn-secondary px-3 py-1.5 min-h-[34px] opacity-85 hover:opacity-100"
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>
                  {uploadingArt
                    ? "Saving Artwork..."
                    : isPlaceholder
                      ? "Upload / Snap Missing Artwork (Admin)"
                      : "Replace Artwork (Admin)"}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploadingArt}
                  onChange={uploadAdminArtwork}
                  className="hidden"
                />
              </label>
            )}
            <div className="flex flex-wrap gap-1.5 mt-3 justify-center">
              {card.hp ? (
                <span
                  className="text-xs px-2.5 py-0.5 rounded-full font-bold border"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  HP {card.hp}
                </span>
              ) : null}
              {card.types.map((t) => (
                <EnergyBadge key={t} type={t} />
              ))}
              {card.subtypes.map((s) => (
                <span
                  key={s}
                  className="text-xs px-2 py-0.5 rounded-full"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  {s}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            {/* Clean Collectr-Style Section Tabs (keeps mobile modal compact & scannable) */}
            <div
              className="grid grid-cols-3 rounded-xl p-1 border text-xs font-bold"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              {(
                [
                  { id: "collection", label: editingEntryId ? "My Copy" : "Add Copy" },
                  { id: "prices", label: "Prices & Buy" },
                  { id: "info", label: "Card Info" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setModalTab(t.id)}
                  className="py-1.5 rounded-lg transition-colors"
                  style={
                    modalTab === t.id
                      ? {
                          backgroundColor: "var(--accent)",
                          color: "var(--accent-fg)",
                        }
                      : { color: "var(--text-muted)" }
                  }
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* TAB: CARD INFO (Metadata, Abilities, Attacks, Rules) */}
            {modalTab === "info" && (() => {
              const infoSeries = cardMeta?.setSeries || card.setSeries || null;
              const infoSetName = cardMeta?.setName || card.setName;
              const infoSetCode = cardMeta?.ptcgoCode || card.ptcgoCode || null;
              const infoReleaseRaw =
                cardMeta?.setReleaseDate || card.setReleaseDate || null;
              const infoOfficialCount =
                cardMeta?.setOfficialCount ?? card.setOfficialCount ?? 0;
              const infoTotalCount =
                cardMeta?.setTotalCount ?? card.setTotalCount ?? 0;
              const infoLocalId = cardMeta?.localId || card.localId;
              const infoRarity = cardMeta?.rarity || card.rarity || null;
              const infoRegMark =
                cardMeta?.regulationMark || card.regulationMark || null;
              const infoEvolvesFrom =
                cardMeta?.evolvesFrom || card.evolvesFrom || null;
              const infoRetreat =
                cardMeta?.retreatCost ?? card.retreatCost ?? null;
              const infoSupertype = cardMeta?.supertype || card.supertype;
              const infoLegalities = cardMeta?.legalities;

              // Format release year & UK date nicely (supports YYYY-MM-DD or YYYY/MM/DD or YYYY)
              let releaseDisplay: string | null = null;
              if (infoReleaseRaw) {
                const clean = infoReleaseRaw.replace(/\//g, "-").trim();
                const yearMatch = clean.match(/^(\d{4})/);
                const year = yearMatch ? yearMatch[1] : null;
                const parsedDate = new Date(clean);
                if (year && !Number.isNaN(parsedDate.getTime()) && clean.length >= 8) {
                  const full = parsedDate.toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  });
                  releaseDisplay = `${year} (${full})`;
                } else if (year) {
                  releaseDisplay = year;
                } else {
                  releaseDisplay = infoReleaseRaw;
                }
              }

              const denom = infoOfficialCount > 0 ? infoOfficialCount : infoTotalCount;
              const cardNumDisplay =
                denom > 0 && !infoLocalId.includes("/")
                  ? `#${infoLocalId} / ${denom}`
                  : `#${infoLocalId}`;

              const formatLabels: string[] = [];
              if (infoLegalities?.standard) formatLabels.push("Standard");
              if (infoLegalities?.expanded) formatLabels.push("Expanded");
              const legalityDisplay =
                formatLabels.length > 0
                  ? formatLabels.join(" · ")
                  : infoRegMark
                    ? `Reg ${infoRegMark}`
                    : "Unlimited";

              return (
              <div className="space-y-3">
                {/* Card Details Spec Grid */}
                <div
                  className="p-3 rounded-xl border space-y-2"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  <div className="text-[11px] font-bold uppercase tracking-wide opacity-70">
                    Card Details
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                    {infoSeries && (
                      <div>
                        <div className="text-[10px] uppercase tracking-wide opacity-60">
                          Series
                        </div>
                        <div className="font-semibold">{infoSeries}</div>
                      </div>
                    )}
                    <div>
                      <div className="text-[10px] uppercase tracking-wide opacity-60">
                        Set
                      </div>
                      <div className="font-semibold">
                        {infoSetName}
                        {infoSetCode ? (
                          <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-black/25 font-mono">
                            {infoSetCode}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    {releaseDisplay && (
                      <div>
                        <div className="text-[10px] uppercase tracking-wide opacity-60">
                          Released
                        </div>
                        <div className="font-semibold">{releaseDisplay}</div>
                      </div>
                    )}
                    <div>
                      <div className="text-[10px] uppercase tracking-wide opacity-60">
                        Card Number
                      </div>
                      <div className="font-semibold">{cardNumDisplay}</div>
                    </div>
                    {infoRarity && (
                      <div>
                        <div className="text-[10px] uppercase tracking-wide opacity-60">
                          Rarity
                        </div>
                        <div className="font-semibold">{infoRarity}</div>
                      </div>
                    )}
                    <div>
                      <div className="text-[10px] uppercase tracking-wide opacity-60">
                        Category
                      </div>
                      <div className="font-semibold">
                        {infoSupertype}
                        {card.subtypes.length > 0
                          ? ` · ${card.subtypes.join(", ")}`
                          : ""}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wide opacity-60">
                        Format / Reg
                      </div>
                      <div className="font-semibold">
                        {infoRegMark ? `Reg ${infoRegMark} · ` : ""}
                        {legalityDisplay}
                      </div>
                    </div>
                    {infoEvolvesFrom && (
                      <div>
                        <div className="text-[10px] uppercase tracking-wide opacity-60">
                          Evolves From
                        </div>
                        <div className="font-semibold">{infoEvolvesFrom}</div>
                      </div>
                    )}
                    {infoRetreat !== null && (
                      <div>
                        <div className="text-[10px] uppercase tracking-wide opacity-60">
                          Retreat Cost
                        </div>
                        <div className="font-semibold">{infoRetreat}</div>
                      </div>
                    )}
                  </div>
                </div>

                {card.abilities.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold uppercase tracking-wide opacity-70">
                      Abilities
                    </div>
                    {card.abilities.map((ab, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-xl text-xs"
                        style={{ backgroundColor: "var(--surface-2)" }}
                      >
                        <div className="font-bold">{ab.name}</div>
                        <p className="mt-0.5 opacity-85">{ab.effect}</p>
                      </div>
                    ))}
                  </div>
                )}

                {card.attacks.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold uppercase tracking-wide opacity-70">
                      Attacks
                    </div>
                    {card.attacks.map((atk, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-xl text-xs"
                        style={{ backgroundColor: "var(--surface-2)" }}
                      >
                        <div className="flex items-center justify-between gap-2 font-bold">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <EnergyCost cost={atk.cost} size="xs" />
                            <span>{atk.name}</span>
                          </div>
                          <span className="shrink-0 font-extrabold">
                            {atk.damage}
                          </span>
                        </div>
                        {atk.effect && (
                          <p className="mt-0.5 opacity-85">{atk.effect}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {card.rulesText && (
                  <p
                    className="text-xs p-2.5 rounded-xl"
                    style={{ backgroundColor: "var(--surface-2)" }}
                  >
                    {card.rulesText}
                  </p>
                )}

                {card.abilities.length === 0 &&
                  card.attacks.length === 0 &&
                  !card.rulesText && (
                    <p
                      className="text-xs p-3 rounded-xl opacity-75"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      No additional ability or attack text recorded for this card.
                    </p>
                  )}
              </div>
              );
            })()}

            {/* TAB: MY COPY / ADD TO COLLECTION */}
            {modalTab === "collection" && (
              <div
                className="p-3.5 rounded-2xl border space-y-3"
                style={{ backgroundColor: "var(--surface-2)" }}
              >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold uppercase tracking-wide">
                  {editingEntryId ? "In Your Collection (Edit)" : "Add to Collection"}
                </div>
                {existingEntries.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {existingEntries.map((entry, idx) => (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => {
                          setFeedback(null);
                          hydrateFromEntry(entry);
                        }}
                        className="px-2 py-0.5 rounded-lg text-[10px] font-bold border capitalize"
                        style={
                          editingEntryId === entry.id
                            ? {
                                backgroundColor: "var(--accent)",
                                color: "var(--accent-fg)",
                                borderColor: "var(--accent)",
                              }
                            : { backgroundColor: "var(--surface)" }
                        }
                      >
                        {entry.isGraded
                          ? `${entry.gradingCompany} ${entry.gradeValue}`
                          : `${entry.variant} ×${entry.quantity}`}
                        {existingEntries.length > 1 ? ` #${idx + 1}` : ""}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={resetToNewCopyForm}
                      className="px-2 py-0.5 rounded-lg text-[10px] font-bold border"
                      style={
                        editingEntryId === null
                          ? {
                              backgroundColor: "var(--accent)",
                              color: "var(--accent-fg)",
                              borderColor: "var(--accent)",
                            }
                          : { backgroundColor: "var(--surface)" }
                      }
                    >
                      + New Copy
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] opacity-75">Variant</label>
                  <select
                    value={variant}
                    onChange={(e) => setVariant(e.target.value)}
                    className="input-field text-xs mt-0.5"
                  >
                    <option value="normal">Normal</option>
                    <option value="reverse">Reverse Holo</option>
                    <option value="holo">Holo</option>
                    <option value="promo">Promo</option>
                    <option value="firstEdition">1st Edition</option>
                    <option value="stamped">Stamped</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] opacity-75">Quantity</label>
                  <div className="flex items-center gap-1 mt-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        setQuantityInput(
                          String(Math.max(minAllowedQty, parsedQty - 1))
                        )
                      }
                      aria-label="Decrease quantity"
                      className="btn-secondary px-2.5 py-1.5 min-h-[34px] text-xs font-bold"
                    >
                      −
                    </button>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={quantityInput}
                      onChange={(e) =>
                        setQuantityInput(
                          e.target.value.replace(/[^0-9]/g, "").slice(0, 2)
                        )
                      }
                      onBlur={() => setQuantityInput(String(parsedQty))}
                      className="input-field text-xs text-center font-semibold flex-1 min-w-0"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setQuantityInput(String(Math.min(99, parsedQty + 1)))
                      }
                      aria-label="Increase quantity"
                      className="btn-secondary px-2.5 py-1.5 min-h-[34px] text-xs font-bold"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] opacity-75">Condition</label>
                  <select
                    value={condition}
                    onChange={(e) => {
                      const next = e.target.value;
                      setCondition(next);
                      if (next === "Graded") {
                        setIsGraded(true);
                      } else if (isGraded) {
                        setIsGraded(false);
                      }
                    }}
                    className="input-field text-xs mt-0.5"
                  >
                    <option value="NM">Near Mint (NM)</option>
                    <option value="LP">Lightly Played (LP)</option>
                    <option value="MP">Moderately Played (MP)</option>
                    <option value="HP">Heavily Played (HP)</option>
                    <option value="DMG">Damaged (DMG)</option>
                    <option value="Graded">Graded (Slab)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] opacity-75">Binder Tag</label>
                  <input
                    type="text"
                    placeholder="e.g. Trade Binder"
                    value={binderTag}
                    onChange={(e) => setBinderTag(e.target.value)}
                    className="input-field text-xs mt-0.5"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] opacity-75 flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5" />
                  <span>Card Language</span>
                </label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="input-field text-xs mt-0.5"
                >
                  {CARD_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPackPull}
                    onChange={(e) => {
                      const pulled = e.target.checked;
                      setIsPackPull(pulled);
                      if (pulled) setPaidGbpInput("");
                    }}
                    className="w-4 h-4 accent-current"
                  />
                  <PackageOpen className="w-4 h-4" />
                  <span className="font-medium">
                    Booster Pack Pull (not purchased as a single)
                  </span>
                </label>

                {!isPackPull && (
                  <div>
                    <label className="text-[11px] opacity-75">
                      Optional Purchase Price Paid (£ GBP each — tracks Gain/Loss)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="Optional e.g. 12.50"
                      value={paidGbpInput}
                      onChange={(e) => {
                        const cleaned = e.target.value.replace(/[^0-9.]/g, "");
                        if ((cleaned.match(/\./g) ?? []).length <= 1) {
                          setPaidGbpInput(cleaned);
                        }
                      }}
                      className="input-field text-xs mt-0.5"
                    />
                  </div>
                )}
              </div>

              {/* Optional Custom Collection + Favourite + Collector-Only Lock */}
              {customCollections.length > 0 && (
                <div>
                  <label className="text-[11px] opacity-75 flex items-center gap-1">
                    <FolderHeart className="w-3.5 h-3.5" />
                    <span>Custom Collection (also stays in My Collection)</span>
                  </label>
                  <select
                    value={customCollectionId}
                    onChange={(e) => setCustomCollectionId(e.target.value)}
                    className="input-field text-xs mt-0.5"
                  >
                    <option value="">None (Main Binder Only)</option>
                    {customCollections.map((col) => (
                      <option key={col.id} value={col.id}>
                        {col.name}
                        {col.excludeFromDecks ? " (Not used in decks)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex flex-wrap gap-x-4 gap-y-2 pt-0.5">
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isFavorite}
                    onChange={(e) => setIsFavorite(e.target.checked)}
                    className="w-4 h-4 accent-current"
                  />
                  <Star className="w-4 h-4" />
                  <span className="font-medium">Add to Favourites</span>
                </label>

                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={excludeFromDecks || Boolean(selectedCol?.excludeFromDecks)}
                    disabled={Boolean(selectedCol?.excludeFromDecks)}
                    onChange={(e) => setExcludeFromDecks(e.target.checked)}
                    className="w-4 h-4 accent-current"
                  />
                  <Lock className="w-4 h-4" />
                  <span className="font-medium">
                    Collector Only (Do not use in decks)
                  </span>
                </label>
              </div>

              {/* Optional Graded Slab Toggle */}
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={isGraded}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIsGraded(checked);
                    if (checked) {
                      setCondition("Graded");
                    } else if (condition === "Graded") {
                      setCondition("NM");
                    }
                  }}
                  className="w-4 h-4 accent-current"
                />
                <Award className="w-4 h-4" />
                <span className="font-medium">Graded Slab (ACE / PSA / CGC / BGS)</span>
              </label>

              {isGraded ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={gradingCompany}
                      onChange={(e) => setGradingCompany(e.target.value)}
                      className="input-field text-xs"
                    >
                      <option value="ACE">ACE Grading (UK)</option>
                      <option value="PSA">PSA</option>
                      <option value="CGC">CGC</option>
                      <option value="BGS">Beckett (BGS)</option>
                      <option value="Other">Other</option>
                    </select>
                    <input
                      type="text"
                      value={gradeValue}
                      onChange={(e) => setGradeValue(e.target.value)}
                      placeholder="Grade (e.g. 10)"
                      className="input-field text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] opacity-75">
                        Cert # (Optional)
                      </label>
                      <div className="flex items-center gap-1 mt-0.5">
                        <input
                          type="text"
                          value={certNumber}
                          onChange={(e) => setCertNumber(e.target.value)}
                          placeholder="e.g. 12345678"
                          className="input-field text-xs flex-1 min-w-0"
                        />
                        {(() => {
                          const verifyUrl = getGradingVerifyUrl(
                            gradingCompany,
                            certNumber
                          );
                          return verifyUrl ? (
                            <a
                              href={verifyUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Verify ${gradingCompany} Cert #`}
                              className="btn-secondary px-2 py-1.5 min-h-[34px] text-[11px] inline-flex items-center gap-0.5 shrink-0"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : null;
                        })()}
                      </div>
                    </div>
                    <div>
                      <label className="text-[10px] opacity-75">
                        Slab Est. Value (£ override)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={slabValueInput}
                        onChange={(e) => {
                          const cleaned = e.target.value.replace(/[^0-9.]/g, "");
                          if ((cleaned.match(/\./g) ?? []).length <= 1) {
                            setSlabValueInput(cleaned);
                          }
                        }}
                        placeholder="e.g. 180.00"
                        className="input-field text-xs mt-0.5"
                      />
                    </div>
                  </div>
                  <p
                    className="text-[11px] flex items-start gap-1.5"
                    style={{ color: "var(--warning)" }}
                  >
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      Graded slabs stay in your Collector Binder (excluded from playable decks). Enter Slab Est. Value (£) to reflect true graded value instead of raw price.
                    </span>
                  </p>
                </div>
              ) : !effectiveDeckExcluded ? (
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] opacity-75">
                    Spares marked For Trade
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={forTradeInput}
                    onChange={(e) =>
                      setForTradeInput(
                        e.target.value.replace(/[^0-9]/g, "").slice(0, 2)
                      )
                    }
                    onBlur={() => setForTradeInput(String(parsedForTrade))}
                    className="input-field text-xs w-20 text-center"
                  />
                </div>
              ) : (
                <p
                  className="text-[11px] flex items-start gap-1.5"
                  style={{ color: "var(--warning)" }}
                >
                  <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    Marked Collector Only — stays in your binder &amp; stats, excluded from Deck Builder and Trade auto-offers.
                  </span>
                </p>
              )}

              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => saveOrAddCollection(false)}
                  disabled={saving}
                  className="btn-primary flex-1 flex items-center justify-center gap-1.5 text-sm"
                  style={
                    editingEntryId && parsedQty === 0
                      ? { backgroundColor: "var(--danger)", color: "#ffffff" }
                      : undefined
                  }
                >
                  {editingEntryId && parsedQty === 0 ? (
                    <Trash2 className="w-4 h-4" />
                  ) : editingEntryId ? (
                    <Save className="w-4 h-4" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                  <span>
                    {saving
                      ? "Saving..."
                      : editingEntryId && parsedQty === 0
                        ? "Remove from Collection"
                        : editingEntryId
                          ? "Save Changes"
                          : "Add to Collection"}
                  </span>
                </button>
                <button
                  onClick={toggleWishlist}
                  className="btn-secondary flex items-center justify-center gap-1.5 px-3"
                  title={wished ? "Remove from Wishlist" : "Add to Wishlist"}
                  style={{
                    color: wished ? "var(--danger)" : "var(--text)",
                  }}
                >
                  <Heart
                    className="w-4 h-4"
                    fill={wished ? "currentColor" : "none"}
                  />
                </button>
              </div>

              {editingEntryId && parsedQty > 0 && (
                <div className="pt-1 space-y-2">
                  {showSellForm ? (
                    <div
                      className="p-3 rounded-xl border space-y-2.5"
                      style={{ backgroundColor: "var(--surface)" }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold flex items-center gap-1.5">
                          <Receipt className="w-3.5 h-3.5" />
                          <span>Log Sold / Traded (Realised P&amp;L)</span>
                        </span>
                        <div className="inline-flex rounded-lg border p-0.5 text-[11px] font-bold">
                          <button
                            type="button"
                            onClick={() => setSellDisposition("sold")}
                            className="px-2 py-0.5 rounded-md"
                            style={
                              sellDisposition === "sold"
                                ? {
                                    backgroundColor: "var(--accent)",
                                    color: "var(--accent-fg)",
                                  }
                                : undefined
                            }
                          >
                            Sold
                          </button>
                          <button
                            type="button"
                            onClick={() => setSellDisposition("traded")}
                            className="px-2 py-0.5 rounded-md"
                            style={
                              sellDisposition === "traded"
                                ? {
                                    backgroundColor: "var(--accent)",
                                    color: "var(--accent-fg)",
                                  }
                                : undefined
                            }
                          >
                            Traded
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="text-[10px] opacity-70">Qty</label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={sellQtyInput}
                            onChange={(e) =>
                              setSellQtyInput(
                                e.target.value.replace(/[^0-9]/g, "").slice(0, 2)
                              )
                            }
                            className="input-field text-xs text-center mt-0.5"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] opacity-70">
                            {sellDisposition === "traded"
                              ? "Trade Value £"
                              : "Sold Total £"}
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="e.g. 25.00"
                            value={sellProceedsInput}
                            onChange={(e) => {
                              const cleaned = e.target.value.replace(/[^0-9.]/g, "");
                              if ((cleaned.match(/\./g) ?? []).length <= 1) {
                                setSellProceedsInput(cleaned);
                              }
                            }}
                            className="input-field text-xs mt-0.5"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] opacity-70">
                            Fees/Post £
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="0.00"
                            value={sellFeesInput}
                            onChange={(e) => {
                              const cleaned = e.target.value.replace(/[^0-9.]/g, "");
                              if ((cleaned.match(/\./g) ?? []).length <= 1) {
                                setSellFeesInput(cleaned);
                              }
                            }}
                            className="input-field text-xs mt-0.5"
                          />
                        </div>
                      </div>

                      <input
                        type="text"
                        placeholder="Optional note (e.g. eBay UK / Local League trade)"
                        value={sellNotes}
                        onChange={(e) => setSellNotes(e.target.value)}
                        className="input-field text-xs"
                      />

                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={submitSoldOrTraded}
                          disabled={saving}
                          className="btn-primary flex-1 py-2 text-xs font-bold"
                        >
                          {saving
                            ? "Logging..."
                            : sellDisposition === "traded"
                              ? "Confirm Trade & Update Binder"
                              : "Confirm Sale & Update Binder"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowSellForm(false)}
                          disabled={saving}
                          className="btn-secondary py-2 px-3 text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : confirmingRemove ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={removeCurrentEntry}
                        disabled={saving}
                        className="flex-1 py-2 px-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5"
                        style={{
                          backgroundColor: "var(--danger)",
                          color: "#ffffff",
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{saving ? "Removing..." : "Confirm Delete Entry"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingRemove(false)}
                        disabled={saving}
                        className="btn-secondary py-2 px-3 text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmingRemove(false);
                          setSellQtyInput("1");
                          setShowSellForm(true);
                        }}
                        disabled={saving}
                        className="py-2 px-2.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90"
                        style={{
                          borderColor: "var(--accent)",
                          color: "var(--accent)",
                          backgroundColor: "transparent",
                        }}
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        <span>Mark Sold / Traded</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowSellForm(false);
                          setConfirmingRemove(true);
                        }}
                        disabled={saving}
                        className="py-2 px-2.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90"
                        style={{
                          borderColor: "var(--danger)",
                          color: "var(--danger)",
                          backgroundColor: "transparent",
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove Card</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {feedback && (
                <p
                  className="text-xs font-medium"
                  style={{ color: "var(--success)" }}
                >
                  {feedback}
                </p>
              )}
              </div>
            )}

            {/* TAB: UK PRICES, SPARKLINE & BUY SINGLES */}
            {modalTab === "prices" && (
              <div className="space-y-3">
                <PriceRangeBox pricing={card.pricing} variant={variant} />

                {/* Per-Card UK £ Price Trend Sparkline */}
                {priceHistory.length >= 2 && (() => {
                  const vals = priceHistory.map((p) => p.avgGbp);
                  const minV = Math.min(...vals);
                  const maxV = Math.max(...vals);
                  const span = Math.max(0.01, maxV - minV);
                  const W = 260;
                  const H = 58;
                  const coords = priceHistory.map((p, i) => {
                    const x =
                      (i / (priceHistory.length - 1)) * (W - 12) + 6;
                    const y = H - 8 - ((p.avgGbp - minV) / span) * (H - 18);
                    return `${x.toFixed(1)},${y.toFixed(1)}`;
                  });
                  const first = priceHistory[0];
                  const last = priceHistory[priceHistory.length - 1];
                  const diff =
                    Math.round((last.avgGbp - first.avgGbp) * 100) / 100;
                  const strokeCol =
                    diff >= 0 ? "var(--success)" : "var(--danger)";

                  return (
                    <div
                      className="p-3 rounded-xl border space-y-1.5"
                      style={{ backgroundColor: "var(--surface-2)" }}
                    >
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        <span className="inline-flex items-center gap-1">
                          <TrendingUp
                            className="w-3.5 h-3.5"
                            style={{ color: strokeCol }}
                          />
                          UK Market Trend ({priceHistory.length} pts)
                        </span>
                        <span style={{ color: strokeCol }}>
                          {diff >= 0 ? "+" : ""}
                          {formatGbp(diff)}
                        </span>
                      </div>
                      <svg
                        viewBox={`0 0 ${W} ${H}`}
                        className="w-full h-14 overflow-visible"
                      >
                        <polyline
                          fill="none"
                          stroke={strokeCol}
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={coords.join(" ")}
                        />
                      </svg>
                      <div className="flex justify-between text-[10px] opacity-70">
                        <span>
                          {first.date}: {formatGbp(first.avgGbp)}
                        </span>
                        <span>
                          {last.date}: {formatGbp(last.avgGbp)}
                        </span>
                      </div>
                    </div>
                  );
                })()}

                <div className="space-y-1.5">
                  <div className="text-xs font-semibold uppercase tracking-wide opacity-70">
                    Buy UK Singles
                  </div>
                  <UkSinglesLinks
                    card={{
                      name: card.name,
                      localId: card.localId,
                      setName: card.setName,
                      ptcgoCode: card.ptcgoCode,
                    }}
                    compact
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
