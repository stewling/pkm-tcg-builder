import fs from "fs/promises";
import { and, eq, ilike, inArray, or, sql } from "drizzle-orm";
import sharp from "sharp";
import { db } from "@/db";
import {
  cardFingerprints,
  cards,
  cardSets,
  type CardAbility,
  type CardAttack,
} from "@/db/schema";
import {
  getCardThumbRelativePath,
  resolveSafeMediaPath,
  toCardThumbUrl,
} from "@/lib/media-cache";
import { resolveCardPriceRange } from "@/lib/pricing";
import { trimBinderPocketToCard } from "@/lib/scanner/binder-slicer";
import {
  autoCropCardBuffer,
  computeThumbPatch,
  computeVisualFingerprint,
  scoreThumbTemplateMatch,
  scoreVisualMatch,
} from "@/lib/scanner/fingerprint";
import { parseOcrFields, runLocalCardOcr } from "@/lib/scanner/ocr";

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

/**
 * Normalizes a Pokemon collector number by stripping leading zeros before digits
 * (e.g. "026" -> "26", "SVP001" -> "svp1", "GG04" -> "gg4").
 */
export function normalizeCardNumber(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/^([A-Za-z]*)0+(?=\d)/, "$1")
    .toLowerCase();
}

/**
 * Generates exact + zero-padded localId lookup variants so Postgres index queries
 * match both classic unpadded IDs ("26") and modern TCGdex padded IDs ("026", "0026").
 */
export function buildLocalIdVariants(
  raw: string | null | undefined,
  setHint?: string | null
): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const set = new Set<string>([trimmed]);

  const m = trimmed.match(/^([A-Za-z]*)(\d+)([A-Za-z]?)$/);
  if (m) {
    const prefix = m[1];
    const numStr = m[2].replace(/^0+(?=\d)/, "");
    const suffix = m[3];
    const prefixes = new Set<string>([prefix]);
    if (prefix) prefixes.add(prefix.toUpperCase());
    if (!prefix && setHint) {
      const cleanHint = setHint.trim().toUpperCase();
      if (/^(MEP|SVP|SWSH|SM|XY|BW)$/.test(cleanHint)) {
        prefixes.add(cleanHint);
      }
    }

    for (const p of prefixes) {
      set.add(`${p}${numStr}${suffix}`);
      if (numStr.length < 2) set.add(`${p}${numStr.padStart(2, "0")}${suffix}`);
      if (numStr.length < 3) set.add(`${p}${numStr.padStart(3, "0")}${suffix}`);
    }
  }
  return Array.from(set);
}

export async function queryCandidatesFromTextHints(hints: {
  name?: string | null;
  number?: string | null;
  setTotal?: string | null;
  hp?: number | null;
  setHint?: string | null;
  bodyText?: string | null;
}): Promise<Map<string, number>> {
  const textScores = new Map<string, number>();
  const exactConditions = [];
  const priorityConditions = [];
  const broadConditions = [];

  const numVariants = buildLocalIdVariants(hints.number, hints.setHint);
  const cleanHintNum = normalizeCardNumber(hints.number);
  const cleanSetHint = (hints.setHint ?? "").trim();
  const setTotalInt = hints.setTotal
    ? Number.parseInt(hints.setTotal.replace(/\D/g, ""), 10)
    : Number.NaN;
  const hasSetTotal = Number.isFinite(setTotalInt) && setTotalInt > 0;

  if (numVariants.length > 0) {
    priorityConditions.push(inArray(cards.localId, numVariants));
    broadConditions.push(inArray(cards.localId, numVariants));
    if (cleanSetHint.length >= 2) {
      exactConditions.push(
        and(
          inArray(cards.localId, numVariants),
          or(
            ilike(cardSets.id, `%${cleanSetHint}%`),
            ilike(cardSets.ptcgoCode, cleanSetHint),
            ilike(cardSets.name, `%${cleanSetHint}%`)
          )
        )
      );
    }
    if (hasSetTotal) {
      exactConditions.push(
        and(
          inArray(cards.localId, numVariants),
          or(
            eq(cardSets.officialCount, setTotalInt),
            eq(cardSets.totalCount, setTotalInt)
          )
        )
      );
    }
  }

  const nameTokens = (hints.name ?? "")
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z']/g, ""))
    .filter((w) => w.length >= 4);

  if (hints.name && hints.name.length >= 3) {
    // Tier-0 exact intersections guarantee e.g. Pikachu + 026 + 70 HP is NEVER truncated
    if (numVariants.length > 0) {
      exactConditions.push(
        and(
          inArray(cards.localId, numVariants),
          ilike(cards.name, `%${hints.name}%`)
        )
      );
    }
    if (hints.hp) {
      exactConditions.push(
        and(eq(cards.hp, hints.hp), ilike(cards.name, `%${hints.name}%`))
      );
    }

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
      exactConditions.push(and(eq(cards.hp, hints.hp), or(...tokenOrs)));
    }

    for (const tok of nameTokens.slice(0, 3)) {
      const stem = tok.length >= 5 ? tok.slice(0, -1) : tok;
      broadConditions.push(ilike(cards.name, `%${stem}%`));
    }
  }

  if (broadConditions.length === 0 && exactConditions.length === 0) {
    return textScores;
  }

  const selectFields = {
    id: cards.id,
    name: cards.name,
    localId: cards.localId,
    hp: cards.hp,
    abilities: cards.abilities,
    attacks: cards.attacks,
    setId: cards.setId,
    setName: cardSets.name,
    officialCount: cardSets.officialCount,
    totalCount: cardSets.totalCount,
    ptcgoCode: cardSets.ptcgoCode,
  };

  const exactRows =
    exactConditions.length > 0
      ? await db
          .select(selectFields)
          .from(cards)
          .innerJoin(cardSets, eq(cards.setId, cardSets.id))
          .where(or(...exactConditions))
          .limit(150)
      : [];

  const priorityRows =
    priorityConditions.length > 0
      ? await db
          .select(selectFields)
          .from(cards)
          .innerJoin(cardSets, eq(cards.setId, cardSets.id))
          .where(or(...priorityConditions))
          .limit(250)
      : [];

  const broadRows =
    broadConditions.length > 0
      ? await db
          .select(selectFields)
          .from(cards)
          .innerJoin(cardSets, eq(cards.setId, cardSets.id))
          .where(or(...broadConditions))
          .limit(180)
      : [];

  const deduped = new Map<string, (typeof priorityRows)[number]>();
  for (const r of [...exactRows, ...priorityRows, ...broadRows]) {
    deduped.set(r.id, r);
  }

  const normalizedBody = (hints.bodyText ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  for (const row of deduped.values()) {
    let score = 0;
    if (cleanHintNum) {
      const rowCleanNum = normalizeCardNumber(row.localId);
      const rowStrippedPromo = rowCleanNum.replace(/^(mep|svp|swsh|sm|xy|bw)/, "");
      if (
        rowCleanNum === cleanHintNum ||
        (rowStrippedPromo && rowStrippedPromo === cleanHintNum)
      ) {
        score += 0.45;
      }
    }
    if (
      hasSetTotal &&
      (row.officialCount === setTotalInt || row.totalCount === setTotalInt)
    ) {
      score += 0.18;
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
        row.setId.toLowerCase() === sh ||
        row.setId.toLowerCase().includes(sh) ||
        row.setName.toLowerCase().includes(sh) ||
        (row.ptcgoCode ?? "").toLowerCase() === sh
      ) {
        score += 0.25;
      }
    }
    // Ability / Pokemon Power / Poke-BODY confirmation (e.g. "Transform", "Prismatic Body", "Duplicate"!)
    if (normalizedBody.length >= 4 && Array.isArray(row.abilities)) {
      const abilities = row.abilities as CardAbility[];
      for (const ab of abilities) {
        const abName = (ab?.name ?? "")
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        if (abName.length >= 4 && normalizedBody.includes(abName)) {
          score += 0.35;
          break;
        }
      }
    }

    // Attack name confirmation (e.g. "Peer At", "Copy", "Rage" instantly distinguishes multi-printing Pokemon!)
    if (normalizedBody.length >= 4 && Array.isArray(row.attacks)) {
      const attacks = row.attacks as CardAttack[];
      let attackMatched = false;
      for (const atk of attacks) {
        const atkName = (atk?.name ?? "")
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, " ")
          .replace(/\s+/g, " ")
          .trim();
        if (atkName.length >= 4 && normalizedBody.includes(atkName)) {
          attackMatched = true;
          break;
        }
      }
      if (attackMatched) {
        score += 0.35;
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

async function readLocalCachedThumbBuffer(
  setId: string,
  cardId: string,
  localThumbPath: string | null
): Promise<Buffer | null> {
  const rel =
    localThumbPath && localThumbPath.trim()
      ? localThumbPath.trim().replace(/^\/+/, "")
      : getCardThumbRelativePath(setId, cardId);
  const segs = rel.split("/").filter(Boolean);
  const primary = resolveSafeMediaPath(segs);
  const fallback = resolveSafeMediaPath(segs, "/tmp/pkm-media-cache");

  for (const fullPath of [primary, fallback]) {
    if (!fullPath) continue;
    try {
      return await fs.readFile(/*turbopackIgnore: true*/ fullPath);
    } catch {
      // Try next path
    }
  }
  return null;
}

/**
 * Computes glare-invariant ZNCC pixel correlation against locally cached official card
 * thumbnails for the top candidate IDs (~15-25ms total). Separates lookalike printings
 * (e.g. 30th Celebration Pikachu #026 vs Wizards Promo Pikachu #26) even through glossy sleeves!
 */
async function scoreCandidatesWithCachedThumbZncc(
  probeBuffer: Buffer,
  candidateIds: string[]
): Promise<Map<string, number>> {
  const znccScores = new Map<string, number>();
  if (candidateIds.length === 0) return znccScores;

  try {
    const [probePatch, rows] = await Promise.all([
      computeThumbPatch(probeBuffer),
      db
        .select({
          id: cards.id,
          setId: cards.setId,
          localThumbPath: cards.localThumbPath,
        })
        .from(cards)
        .where(inArray(cards.id, candidateIds)),
    ]);

    await Promise.all(
      rows.map(async (row) => {
        const buf = await readLocalCachedThumbBuffer(
          row.setId,
          row.id,
          row.localThumbPath
        );
        if (!buf) return;
        try {
          const candPatch = await computeThumbPatch(buf);
          const sim = scoreThumbTemplateMatch(probePatch, candPatch);
          znccScores.set(row.id, sim);
        } catch {
          // Non-fatal
        }
      })
    );
  } catch {
    // Non-fatal if cache is unavailable
  }

  return znccScores;
}

/**
 * Matches a single card buffer locally using in-memory cached visual fingerprints,
 * targeted local OCR (header + footer + optional attack text), and glare-invariant ZNCC
 * template verification against locally cached official UK card artwork.
 */
export async function matchSingleCardLocally(
  buffer: Buffer,
  options?: {
    skipAutoCrop?: boolean;
    fastMode?: boolean;
    includeBodyOcr?: boolean;
    limit?: number;
    /** Optional on-device OCR text supplied by the native Android ML Kit scanner (~30ms NPU OCR!) */
    clientOcr?: {
      headerText?: string;
      footerText?: string;
      bodyText?: string;
    } | null;
  }
): Promise<LocalCardMatchOutput> {
  // Always strip dark binder-sleeve outer margins so artwork & ZNCC align dead-on
  // even when cards sit inside dark pockets inside the viewfinder brackets!
  const rawCropped = options?.skipAutoCrop
    ? await trimBinderPocketToCard(buffer, {
        maxTrimFrac: 0.24,
        fallbackInset: false,
      }).catch(() => buffer)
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
    rawBodyText: "",
  };
  let ocrScores = new Map<string, number>();

  // Prefer ultra-fast on-device Android ML Kit OCR when provided; otherwise run server Tesseract.js
  const hasClientOcr = Boolean(
    options?.clientOcr &&
      (options.clientOcr.headerText?.trim() ||
        options.clientOcr.footerText?.trim())
  );

  if (hasClientOcr && options?.clientOcr) {
    const hdr = (options.clientOcr.headerText ?? "").trim();
    const ftr = (options.clientOcr.footerText ?? "").trim();
    const body = (options.clientOcr.bodyText ?? "").trim();
    const parsed = parseOcrFields(hdr, ftr, body);
    localOcr = {
      rawHeaderText: hdr,
      rawFooterText: ftr,
      rawBodyText: body,
      ...parsed,
    };
    ocrScores = await queryCandidatesFromTextHints({
      name: localOcr.guessedName,
      number: localOcr.guessedNumber,
      setTotal: localOcr.guessedSetTotal,
      hp: localOcr.guessedHp,
      setHint: localOcr.guessedSetCode,
      bodyText: localOcr.rawBodyText,
    });
  } else if (!options?.fastMode || bestVisual < 0.84) {
    localOcr = await runLocalCardOcr(cropped, {
      includeBodyOcr: options?.includeBodyOcr ?? true,
    });
    ocrScores = await queryCandidatesFromTextHints({
      name: localOcr.guessedName,
      number: localOcr.guessedNumber,
      setTotal: localOcr.guessedSetTotal,
      hp: localOcr.guessedHp,
      setHint: localOcr.guessedSetCode,
      bodyText: localOcr.rawBodyText,
    });
  }

  // Visual x OCR Cross-Scoring: score every OCR candidate's visual fingerprint
  for (const cardId of ocrScores.keys()) {
    if (!visualScores.has(cardId)) {
      const fp = fpByCardId.get(cardId);
      if (fp) {
        const crossSim = scoreVisualMatch(probeFingerprint, {
          fullPhash: fp.fullPhash,
          artPhash: fp.artPhash,
          colorHistogram: fp.colorHistogram,
        });
        if (crossSim >= 0.08) {
          visualScores.set(cardId, crossSim);
        }
      }
    }
  }

  // Gather top 40 preliminary candidates for glare-invariant ZNCC pixel reranking
  // (covers all printings of popular multi-printing Pokemon like Ditto/Pikachu even when stickers hide collector numbers!)
  const prelimIds = Array.from(
    new Set([...visualScores.keys(), ...ocrScores.keys()])
  )
    .sort((a, b) => {
      const sA = (ocrScores.get(a) ?? 0) * 0.55 + (visualScores.get(a) ?? 0) * 0.45;
      const sB = (ocrScores.get(b) ?? 0) * 0.55 + (visualScores.get(b) ?? 0) * 0.45;
      return sB - sA;
    })
    .slice(0, 40);

  const znccScores = await scoreCandidatesWithCachedThumbZncc(cropped, prelimIds);

  const combinedScores = new Map<string, { score: number; reason: string }>();
  const allCandidateIds = new Set([
    ...visualScores.keys(),
    ...ocrScores.keys(),
  ]);

  for (const cardId of allCandidateIds) {
    const phashVis = visualScores.get(cardId) ?? 0;
    const zncc = znccScores.get(cardId);
    // Use the stronger of pHash and glare-invariant ZNCC when verified against cached artwork
    const v = zncc !== undefined ? Math.max(phashVis, zncc) : phashVis;
    const t = ocrScores.get(cardId) ?? 0;
    let combined = 0;
    let reason = "Local Visual Match";

    if (t > 0 && zncc !== undefined && zncc >= 0.42) {
      // Glare-invariant pixel artwork + OCR confirmation — visual similarity leads so identical-name cards separate cleanly!
      combined = Math.min(0.99, zncc * 0.62 + t * 0.38 + 0.14);
      reason = "Local Visual + OCR Match";
    } else if (v >= 0.22 && t > 0) {
      combined = Math.min(0.99, v * 0.56 + t * 0.44 + 0.1);
      reason = "Local Visual + OCR Match";
    } else if (zncc !== undefined && zncc < 0.3 && t >= 0.35) {
      // Visual contradiction penalty: OCR matched name/HP, but the card art clearly looks different!
      combined = t * 0.58;
      reason = "Local OCR Match";
    } else if (v >= 0.42) {
      combined = v * 0.92;
      reason = "Local Visual Fingerprint";
    } else if (t >= 0.35) {
      combined = t * 0.82;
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
