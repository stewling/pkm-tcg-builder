import { NextRequest, NextResponse } from "next/server";
import { and, eq, ilike, inArray, or, sql } from "drizzle-orm";
import sharp from "sharp";
import { db } from "@/db";
import { cardFingerprints, cards, cardSets, scanCache } from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import { sha256Hex } from "@/lib/crypto";
import { toCardThumbUrl } from "@/lib/media-cache";
import {
  autoCropCardBuffer,
  computeVisualFingerprint,
  scoreVisualMatch,
} from "@/lib/scanner/fingerprint";
import { runLocalCardOcr } from "@/lib/scanner/ocr";
import { checkAiGuardrails, logAiUsage } from "@/lib/ai/guardrails";
import {
  extractCardWithVisionFallbackChain,
  type VisionCardExtraction,
} from "@/lib/ai/providers";

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB safety cap (client compresses to ~250 KB)
const ALLOWED_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

function hasValidImageMagicBytes(buf: Buffer): boolean {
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

interface CandidateResult {
  cardId: string;
  name: string;
  localId: string;
  setId: string;
  setName: string;
  rarity: string;
  thumbUrl: string;
  confidence: number; // 0..100
  matchReason: string;
}

async function queryCandidatesFromTextHints(hints: {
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

    // Multi-word AND match first (e.g. "Heat" + "Rotom" matches "Heat Rotom ex" instead of truncating behind 80 "Heatmor"/"Heatran" rows!)
    if (nameTokens.length >= 2) {
      const stems = nameTokens.slice(0, 3).map((tok) =>
        tok.length >= 5 ? tok.slice(0, -1) : tok
      );
      priorityConditions.push(and(...stems.map((s) => ilike(cards.name, `%${s}%`))));
      if (stems.length >= 2) {
        // Also match the last 2 tokens in case OCR had a leading noise word
        priorityConditions.push(
          and(
            ilike(cards.name, `%${stems[stems.length - 2]}%`),
            ilike(cards.name, `%${stems[stems.length - 1]}%`)
          )
        );
      }
    }

    // HP + token match (e.g. HP 190 + "Rotom" -> instantly finds Heat Rotom ex 190 HP)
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
          .limit(120)
      : [];

  const broadRows = await db
    .select(selectFields)
    .from(cards)
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(or(...broadConditions))
    .limit(120);

  const deduped = new Map<string, (typeof priorityRows)[number]>();
  for (const r of [...priorityRows, ...broadRows]) {
    deduped.set(r.id, r);
  }
  const matched = Array.from(deduped.values());

  for (const row of matched) {
    let score = 0;
    if (hints.number) {
      const cleanNum = hints.number.replace(/^0+(?=\d)/, "");
      if (row.localId === cleanNum || row.localId === hints.number) {
        score += 0.45;
      }
    }
    if (hints.setTotal && row.officialCount === Number.parseInt(hints.setTotal, 10)) {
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

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { user, error } = await requireUser();
  if (error) return error;

  const formData = await req.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json({ error: "Expected multipart form data" }, { status: 400 });
  }

  const file = formData.get("image");
  const requestAiFallback = formData.get("useAiFallback") === "true";

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing card image" }, { status: 400 });
  }
  if (!ALLOWED_MIMES.has(file.type)) {
    return NextResponse.json(
      { error: "Unsupported image format. Please use JPEG, PNG, or WebP." },
      { status: 400 }
    );
  }
  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: "Image must be under 4 MB." },
      { status: 400 }
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!hasValidImageMagicBytes(buffer)) {
    return NextResponse.json(
      { error: "Invalid image file contents." },
      { status: 400 }
    );
  }

  const imageHash = sha256Hex(buffer);

  // =========================================================================
  // TIER 1: LOCAL SERVER MATCHING (Auto-Crop + Visual Fingerprints + Dual-Polarity Local OCR)
  // =========================================================================
  const croppedCardBuffer = await autoCropCardBuffer(buffer);
  const [probeFingerprint, localOcr] = await Promise.all([
    computeVisualFingerprint(croppedCardBuffer),
    runLocalCardOcr(croppedCardBuffer),
  ]);

  const visualScores = new Map<string, number>();
  const allFingerprints = await db
    .select({
      cardId: cardFingerprints.cardId,
      fullPhash: cardFingerprints.fullPhash,
      artPhash: cardFingerprints.artPhash,
      colorHistogram: cardFingerprints.colorHistogram,
    })
    .from(cardFingerprints);

  for (const fp of allFingerprints) {
    const sim = scoreVisualMatch(probeFingerprint, {
      fullPhash: fp.fullPhash,
      artPhash: fp.artPhash,
      colorHistogram: fp.colorHistogram,
    });
    if (sim >= 0.5) {
      visualScores.set(fp.cardId, sim);
    }
  }

  const ocrScores = await queryCandidatesFromTextHints({
    name: localOcr.guessedName,
    number: localOcr.guessedNumber,
    setTotal: localOcr.guessedSetTotal,
    hp: localOcr.guessedHp,
  });

  // Combine visual fingerprint score + local OCR score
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
      combined = Math.min(1, v * 0.55 + t * 0.45 + 0.12);
      reason = "Local Visual + OCR Match";
    } else if (v > 0) {
      combined = v * 0.92;
      reason = "Local Visual Fingerprint";
    } else {
      combined = t * 0.85;
      reason = "Local OCR Match";
    }

    combinedScores.set(cardId, { score: combined, reason });
  }

  const sortedLocal = Array.from(combinedScores.entries())
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, 5);

  const topLocalScore = sortedLocal[0]?.[1].score ?? 0;
  let usedTier: "local" | "ai_cached" | "ai_vision" = "local";
  let aiNotice: string | null = null;
  let aiSummary: {
    provider: string;
    name: string | null;
    number: string | null;
    hp: number | null;
    setHint: string | null;
  } | null = null;
  let suggestedVariant = "normal";
  let searchPrefill = [localOcr.guessedName, localOcr.guessedNumber]
    .filter(Boolean)
    .join(" ")
    .trim();

  // =========================================================================
  // TIER 2: OPTIONAL AI VISION FALLBACK (Only when requested & local confidence is low)
  // =========================================================================
  if (requestAiFallback && topLocalScore < 0.82) {
    // First check SHA-256 deduplication cache so identical retries never spend credits twice
    const [cached] = await db
      .select()
      .from(scanCache)
      .where(eq(scanCache.imageHash, imageHash))
      .limit(1);

    let aiExtract: VisionCardExtraction | null = null;
    let visionProviderLabel = "AI Vision";

    if (cached && cached.source === "ai") {
      aiExtract = cached.extractedJson as unknown as VisionCardExtraction;
      usedTier = "ai_cached";
    } else {
      const guard = await checkAiGuardrails(user.id, "scan");
      if (!guard.allowed || guard.targets.length === 0) {
        aiNotice =
          guard.reason ??
          "AI fallback unavailable — showing local server matches instead.";
      } else {
        // Compress & normalize orientation to <=1024px JPEG (~90 KB) so every provider (including Groq's 4MB base64 cap) accepts it cleanly
        const visionImageBuffer = await sharp(buffer)
          .rotate()
          .resize({
            width: 1024,
            height: 1024,
            fit: "inside",
            withoutEnlargement: true,
          })
          .jpeg({ quality: 84 })
          .toBuffer()
          .catch(() => buffer);

        const visionRes = await extractCardWithVisionFallbackChain(
          visionImageBuffer,
          "image/jpeg",
          guard.targets
        );
        visionProviderLabel = visionRes.providerLabel || "AI Vision";
        if (visionRes.data || visionRes.inputTokens > 0) {
          await logAiUsage({
            userId: user.id,
            actionType: "scan",
            model: `${visionRes.provider}:${visionRes.model}`,
            usedPersonalKey: guard.usedPersonalKey,
            inputTokens: visionRes.inputTokens,
            outputTokens: visionRes.outputTokens,
          });
        }

        if (visionRes.data) {
          aiExtract = visionRes.data;
          usedTier = "ai_vision";
          await db
            .insert(scanCache)
            .values({
              imageHash,
              extractedJson: visionRes.data as unknown as Record<string, unknown>,
              source: "ai",
            })
            .onConflictDoNothing();
        } else {
          aiNotice = visionRes.error
            ? `AI Vision failed (${visionRes.error}) — showing local matches.`
            : "AI Vision could not read this photo clearly — showing local matches.";
        }
      }
    }

    if (aiExtract) {
      aiSummary = {
        provider: visionProviderLabel,
        name: aiExtract.cardName ?? null,
        number: aiExtract.collectorNumber ?? null,
        hp: aiExtract.hp ?? null,
        setHint: aiExtract.setHint ?? null,
      };
      suggestedVariant = aiExtract.suggestedVariant || "normal";
      searchPrefill = [aiExtract.cardName, aiExtract.collectorNumber]
        .filter(Boolean)
        .join(" ")
        .trim();

      const aiTextScores = await queryCandidatesFromTextHints({
        name: aiExtract.cardName,
        number: aiExtract.collectorNumber,
        setTotal: aiExtract.setTotal,
        hp: aiExtract.hp,
        setHint: aiExtract.setHint,
      });

      for (const [cid, s] of aiTextScores.entries()) {
        const prev = combinedScores.get(cid);
        const boosted = Math.min(0.99, Math.max(prev?.score ?? 0, s * 0.95));
        combinedScores.set(cid, {
          score: boosted,
          reason:
            usedTier === "ai_cached"
              ? "AI Vision (Cached)"
              : `${visionProviderLabel} Vision + Local Catalog`,
        });
      }
    }
  }

  const finalIds = Array.from(combinedScores.entries())
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, 5);

  let candidates: CandidateResult[] = [];
  if (finalIds.length > 0) {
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
    candidates = finalIds
      .map(([cid, meta]) => {
        const row = rowMap.get(cid);
        if (!row) return null;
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
          confidence: Math.round(meta.score * 100),
          matchReason: meta.reason,
        };
      })
      .filter((x): x is CandidateResult => x !== null);
  }

  return NextResponse.json({
    tier: usedTier,
    aiCreditsUsed: usedTier === "ai_vision" ? 1 : 0,
    aiNotice,
    suggestedVariant,
    searchPrefill,
    ocrSummary: {
      name: localOcr.guessedName,
      number: localOcr.guessedNumber,
      hp: localOcr.guessedHp,
    },
    aiSummary,
    candidates,
  });
}
