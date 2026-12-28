import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { db } from "@/db";
import { scanCache } from "@/db/schema";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import { sha256Hex } from "@/lib/crypto";
import { checkAiGuardrails, logAiUsage } from "@/lib/ai/guardrails";
import {
  extractCardWithVisionFallbackChain,
  type VisionCardExtraction,
} from "@/lib/ai/providers";
import {
  hasValidImageMagicBytes,
  hydrateCandidateCards,
  matchSingleCardLocally,
  queryCandidatesFromTextHints,
} from "@/lib/scanner/matcher";

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB safety cap (client compresses to ~250 KB)
const ALLOWED_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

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
  const fastMode = formData.get("fastMode") === "true";
  const skipAutoCrop = formData.get("skipAutoCrop") === "true";
  const clientOcrHeader = String(formData.get("clientOcrHeader") ?? "").trim();
  const clientOcrFooter = String(formData.get("clientOcrFooter") ?? "").trim();
  const clientOcrBody = String(formData.get("clientOcrBody") ?? "").trim();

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
  // TIER 1: LOCAL SERVER MATCHING (In-memory cached Fingerprints + Local OCR)
  // =========================================================================
  const localMatch = await matchSingleCardLocally(buffer, {
    skipAutoCrop,
    fastMode: fastMode && !requestAiFallback,
    limit: 5,
    clientOcr:
      clientOcrHeader || clientOcrFooter
        ? {
            headerText: clientOcrHeader,
            footerText: clientOcrFooter,
            bodyText: clientOcrBody,
          }
        : null,
  });

  const { combinedScores, localOcr, topLocalScore } = localMatch;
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
  if (requestAiFallback && topLocalScore < 0.85) {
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

  const candidates =
    usedTier === "local"
      ? localMatch.candidates
      : await hydrateCandidateCards(finalIds);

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
