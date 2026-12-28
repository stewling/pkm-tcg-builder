import { and, eq, ilike, inArray, or, sql } from "drizzle-orm";
import sharp from "sharp";
import { db } from "@/db";
import { cardFingerprints, cards, cardSets } from "@/db/schema";
import { toCardThumbUrl } from "@/lib/media-cache";
import { resolveCardPriceRange } from "@/lib/pricing";
import {
  autoCropCardBuffer,
  computeVisualFingerprint,
  scoreVisualMatch,
} from "@/lib/scanner/fingerprint";
import { runLocalCardOcr } from "@/lib/scanner/ocr";

export type LocalOcrHints = Awaited<ReturnType<typeof runLocalCardOcr>>;

export interface ScanCandidateResult {
  cardId: string;
  name: string;
  localId: string;
  setId: string;
  setName: string;
  rarity: string;
  thumbUrl: string;
  avgGbp: number | null;
  confidence: number; // 0..100
  matchReason: string;
}

interface CachedFingerprintRow {
  cardId: string;
  fullPhash: string;
  artPhash: string;
  colorHistogram: number[];
}

const FP_CACHE_TTL_MS = 5 * 60 * 1000;
let fpCache: { loadedAt: number; rows: CachedFingerprintRow[] } | null = null;

export function invalidateFingerprintCache(): void {
  fpCache = null;
}

export async function getCachedFingerprints(): Promise<CachedFingerprintRow[]> {
  const now = Date.now();
  if (fpCache && now - fpCache.loadedAt < FP_CACHE_TTL_MS && fpCache.rows.length > 0) {
    return fpCache.rows;
  }
  const rows = await db
    .select({
      cardId: cardFingerprints.cardId,
      fullPhash: cardFingerprints.fullPhash,
      artPhash: cardFingerprints.artPhash,
      colorHistogram: cardFingerprints.colorHistogram,
    })
    .from(cardFingerprints);

  fpCache = { loadedAt: now, rows };
  return rows;
}

export function hasValidImageMagicBytes(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG: 89 50 4E 47
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return true;
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return true;
  }
  return false;
}

export async function queryCandidatesFromTextHints(hints: {
  name?: string | null;
  number?: string | null;
  setTotal?: string | null;
  hp?: number | null;
  setHint?: string | null;
}): Promise<Map<string, number>> {
  const textScores = new Map<string, number>();
  const priorityConditions = [];
  const broadConditions = [];

  if (hints.number) {
    const cleanNum = hints.number.replace(/^0+(?=\d)/, "");
    priorityConditions.push(eq(cards.localId, cleanNum));
    priorityConditions.push(eq(cards.localId, hints.number));
    broadConditions.push(eq(cards.localId, cleanNum));
    broadConditions.push(eq(cards.localId, hints.number));
  }

  const nameTokens = (hints.name ?? "")
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z']/g, ""))
    .filter((w) => w.length >= 4);

  if (hints.name && hints.name.length >= 3) {
    priorityConditions.push(ilike(cards.name, `%${hints.name}%`));
    broadConditions.push(ilike(cards.name, `%${hints.name}%`));
    broadConditions.push(sql`similarity(${cards.name}, ${hints.name}) > 0.25`);

    if (nameTokens.length >= 2) {
      const stems = nameTokens
        .slice(0, 3)
        .map((tok) => (tok.length >= 5 ? tok.slice(0, -1) : tok));
      priorityConditions.push(
        and(...stems.map((s) => ilike(cards.name, `%${s}%`)))
      );
      if (stems.length >= 2) {
        priorityConditions.push(
          and(
            ilike(cards.name, `%${stems[stems.length - 2]}%`),
            ilike(cards.name, `%${stems[stems.length - 1]}%`)
          )
        );
      }
    }

    if (hints.hp && nameTokens.length >= 1) {
      const tokenOrs = nameTokens.slice(0, 4).map((tok) => {
        const stem = tok.length >= 5 ? tok.slice(0, -1) : tok;
        return ilike(cards.name, `%${stem}%`);
      });
      priorityConditions.push(and(eq(cards.hp, hints.hp), or(...tokenOrs)));
    }

    for (const tok of nameTokens.slice(0, 3)) {
      const stem = tok.length >= 5 ? tok.slice(0, -1) : tok;
      broadConditions.push(ilike(cards.name, `%${stem}%`));
    }
  }

  if (broadConditions.length === 0) return textScores;

  const selectFields = {
    id: cards.id,
    name: cards.name,
    localId: cards.localId,
    hp: cards.hp,
    setId: cards.setId,
    setName: cardSets.name,
    officialCount: cardSets.officialCount,
    ptcgoCode: cardSets.ptcgoCode,
  };

  const priorityRows =
    priorityConditions.length > 0
      ? await db
          .select(selectFields)
          .from(cards)
          .innerJoin(cardSets, eq(cards.setId, cardSets.id))
          .where(or(...priorityConditions))
          .limit(250)
      : [];

  const broadRows = await db
    .select(selectFields)
    .from(cards)
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(or(...broadConditions))
    .limit(180);

  const deduped = new Map<string, (typeof priorityRows)[number]>();
  for (const r of [...priorityRows, ...broadRows]) {
    deduped.set(r.id, r);
  }

  for (const row of deduped.values()) {
    let score = 0;
    if (hints.number) {
      const cleanNum = hints.number.replace(/^0+(?=\d)/, "");
      if (row.localId === cleanNum || row.localId === hints.number) {
        score += 0.45;
      }
    }
    if (
      hints.setTotal &&
      row.officialCount === Number.parseInt(hints.setTotal, 10)
    ) {
      score += 0.15;
    }
    if (hints.name) {
      const a = row.name.toLowerCase();
      const b = hints.name.toLowerCase();
      if (a === b) {
        score += 0.5;
      } else if (a.includes(b) || b.includes(a)) {
        score += 0.38;
      } else if (nameTokens.length > 0) {
        let tokenHits = 0;
        for (const tok of nameTokens) {
          const stem = (tok.length >= 5 ? tok.slice(0, -1) : tok).toLowerCase();
          if (a.includes(stem)) tokenHits++;
        }
        if (tokenHits > 0) {
          score += Math.min(0.4, (tokenHits / nameTokens.length) * 0.36);
        }
      }
    }
    if (hints.hp && row.hp === hints.hp) {
      score += 0.22;
    }
    if (hints.setHint) {
      const sh = hints.setHint.toLowerCase();
      if (
        row.setId.toLowerCase().includes(sh) ||
        row.setName.toLowerCase().includes(sh) ||
        (row.ptcgoCode ?? "").toLowerCase() === sh
      ) {
        score += 0.15;
      }
    }
    if (score > 0) {
      textScores.set(row.id, Math.min(1, score));
    }
  }

  return textScores;
}

export async function hydrateCandidateCards(
  finalIds: Array<[string, { score: number; reason: string }]>
): Promise<ScanCandidateResult[]> {
  if (finalIds.length === 0) return [];

  const rows = await db
    .select({
      id: cards.id,
      name: cards.name,
      localId: cards.localId,
      setId: cards.setId,
      setName: cardSets.name,
      rarity: cards.rarity,
      imageSmall: cards.imageSmall,
      localThumbPath: cards.localThumbPath,
      pricing: cards.pricing,
    })
    .from(cards)
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(
      inArray(
        cards.id,
        finalIds.map(([id]) => id)
      )
    );

  const rowMap = new Map(rows.map((r) => [r.id, r]));
  return finalIds
    .map(([cid, meta]) => {
      const row = rowMap.get(cid);
      if (!row) return null;
      const unitPrice = resolveCardPriceRange(row.pricing, "normal");
      return {
        cardId: row.id,
        name: row.name,
        localId: row.localId,
        setId: row.setId,
        setName: row.setName,
        rarity: row.rarity ?? "",
        thumbUrl: toCardThumbUrl({
          setId: row.setId,
          cardId: row.id,
          localThumbPath: row.localThumbPath,
          imageSmall: row.imageSmall,
        }),
        avgGbp: unitPrice?.avgGbp ?? null,
        confidence: Math.round(meta.score * 100),
        matchReason: meta.reason,
      };
    })
    .filter((x): x is ScanCandidateResult => x !== null);
}

export interface LocalCardMatchOutput {
  combinedScores: Map<string, { score: number; reason: string }>;
  localOcr: LocalOcrHints;
  topLocalScore: number;
  candidates: ScanCandidateResult[];
}

/**
 * Matches a single card buffer locally using in-memory cached visual fingerprints + local OCR.
 * In `fastMode` (used by Live Auto-Scan), skips OCR when a visual fingerprint hits >= 0.80
 * for ultra-fast barcode-like latency (~100-250ms).
 */
export async function matchSingleCardLocally(
  buffer: Buffer,
  options?: {
    skipAutoCrop?: boolean;
    fastMode?: boolean;
    limit?: number;
  }
): Promise<LocalCardMatchOutput> {
  const rawCropped = options?.skipAutoCrop
    ? buffer
    : await autoCropCardBuffer(buffer);

  // Lightly sharpen camera captures to improve OCR text & perceptual edge gradients
  const cropped = await sharp(rawCropped)
    .rotate()
    .sharpen({ sigma: 1.0 })
    .jpeg({ quality: 90 })
    .toBuffer()
    .catch(() => rawCropped);

  const [probeFingerprint, allFingerprints] = await Promise.all([
    computeVisualFingerprint(cropped),
    getCachedFingerprints(),
  ]);

  const visualScores = new Map<string, number>();
  const fpByCardId = new Map<string, CachedFingerprintRow>();
  let bestVisual = 0;

  for (const fp of allFingerprints) {
    fpByCardId.set(fp.cardId, fp);
    const sim = scoreVisualMatch(probeFingerprint, {
      fullPhash: fp.fullPhash,
      artPhash: fp.artPhash,
      colorHistogram: fp.colorHistogram,
    });
    // With chance-adjusted scoring, >= 0.42 filters out random false positives cleanly
    if (sim >= 0.42) {
      visualScores.set(fp.cardId, sim);
      if (sim > bestVisual) bestVisual = sim;
    }
  }

  let localOcr: LocalOcrHints = {
    guessedName: null,
    guessedNumber: null,
    guessedSetTotal: null,
    guessedHp: null,
    guessedSetCode: null,
    rawHeaderText: "",
    rawFooterText: "",
  };
  let ocrScores = new Map<string, number>();

  // Only skip OCR in fastMode when visual fingerprint is a near-exact lock (>= 0.84)
  if (!options?.fastMode || bestVisual < 0.84) {
    localOcr = await runLocalCardOcr(cropped);
    ocrScores = await queryCandidatesFromTextHints({
      name: localOcr.guessedName,
      number: localOcr.guessedNumber,
      setTotal: localOcr.guessedSetTotal,
      hp: localOcr.guessedHp,
      setHint: localOcr.guessedSetCode,
    });
  }

  // Visual x OCR Cross-Scoring: for EVERY card returned by OCR (even when binder glare
  // pushed visual similarity below 0.42), score its visual fingerprint so the EXACT printing
  // rises to #1 among 100+ printings of the same Pokemon (e.g. 5 different Pikachus)!
  for (const cardId of ocrScores.keys()) {
    if (!visualScores.has(cardId)) {
      const fp = fpByCardId.get(cardId);
      if (fp) {
        const crossSim = scoreVisualMatch(probeFingerprint, {
          fullPhash: fp.fullPhash,
          artPhash: fp.artPhash,
          colorHistogram: fp.colorHistogram,
        });
        if (crossSim >= 0.16) {
          visualScores.set(cardId, crossSim);
        }
      }
    }
  }

  const combinedScores = new Map<string, { score: number; reason: string }>();
  const allCandidateIds = new Set([
    ...visualScores.keys(),
    ...ocrScores.keys(),
  ]);

  for (const cardId of allCandidateIds) {
    const v = visualScores.get(cardId) ?? 0;
    const t = ocrScores.get(cardId) ?? 0;
    let combined = 0;
    let reason = "Local Visual Match";

    if (v > 0 && t > 0) {
      combined = Math.min(0.99, v * 0.52 + t * 0.48 + 0.14);
      reason = "Local Visual + OCR Match";
    } else if (v >= 0.42) {
      combined = v * 0.92;
      reason = "Local Visual Fingerprint";
    } else if (t >= 0.35) {
      combined = t * 0.85;
      reason = "Local OCR Match";
    } else {
      continue;
    }

    combinedScores.set(cardId, { score: combined, reason });
  }

  const limit = options?.limit ?? 5;
  const sorted = Array.from(combinedScores.entries())
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, limit);

  const candidates = await hydrateCandidateCards(sorted);
  return {
    combinedScores,
    localOcr,
    topLocalScore: sorted[0]?.[1].score ?? 0,
    candidates,
  };
}
