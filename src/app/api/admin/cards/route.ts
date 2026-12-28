import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { cardFingerprints, cards, cardSets } from "@/db/schema";
import { requireAdmin, verifyCsrfOrigin } from "@/lib/auth";
import {
  downloadAndCacheImage,
  getCardHighResRelativePath,
  getCardThumbRelativePath,
  sanitizeSegment,
  saveMediaBuffer,
} from "@/lib/media-cache";
import { computeRoleTags } from "@/lib/role-tagger";
import {
  autoCropCardBuffer,
  computeVisualFingerprint,
} from "@/lib/scanner/fingerprint";
import { invalidateFingerprintCache } from "@/lib/scanner/matcher";
import { resolveLimitlessPromoCdnUrls } from "@/lib/sync/catalog-sync";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const VALID_SUPERTYPES = new Set(["Pokemon", "Trainer", "Energy"]);

/**
 * Admin-only endpoint to manually add a missing UK promo or newly released card
 * (e.g. MEP Black Star Promos, UK store stamped promos, Prize Pack promos).
 *
 * - If an image file is uploaded, auto-crops, caches WebP thumb + high-res, and fingerprints it.
 * - If no image is uploaded, automatically attempts to pull official art from Limitless TCG CDN
 *   for known Black Star Promo sets (MEP, SVP, SWSH, SM, XY, BW) and fingerprints it immediately!
 */
export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { error } = await requireAdmin();
  if (error) return error;

  const formData = await req.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json(
      { error: "Expected multipart form data" },
      { status: 400 }
    );
  }

  const setId = String(formData.get("setId") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const localId = String(formData.get("localId") ?? "").trim();
  const rawSupertype = String(formData.get("supertype") ?? "Pokemon").trim();
  const supertype = VALID_SUPERTYPES.has(rawSupertype)
    ? rawSupertype
    : "Pokemon";
  const rawType = String(formData.get("type") ?? "").trim();
  const rawHp = String(formData.get("hp") ?? "").trim();
  const hpVal = rawHp ? Number.parseInt(rawHp, 10) : null;
  const hp =
    hpVal !== null && Number.isFinite(hpVal) && hpVal >= 10 && hpVal <= 500
      ? hpVal
      : null;
  const rarity = String(formData.get("rarity") ?? "Promo").trim() || "Promo";
  const regulationMark =
    String(formData.get("regulationMark") ?? "").trim().toUpperCase().slice(0, 2) ||
    null;
  const file = formData.get("image");

  if (!setId || !name || !localId) {
    return NextResponse.json(
      { error: "Set, card name, and promo/collector number are required." },
      { status: 400 }
    );
  }
  if (name.length > 120 || localId.length > 24) {
    return NextResponse.json(
      { error: "Card name or number is too long." },
      { status: 400 }
    );
  }

  const [setRow] = await db
    .select({
      id: cardSets.id,
      name: cardSets.name,
      ptcgoCode: cardSets.ptcgoCode,
    })
    .from(cardSets)
    .where(eq(cardSets.id, setId))
    .limit(1);

  if (!setRow) {
    return NextResponse.json({ error: "Selected set not found." }, { status: 404 });
  }

  const cardId = `${sanitizeSegment(setRow.id)}-${sanitizeSegment(localId)}`;
  const subtypes: string[] = [];
  if (/\bex\b$/.test(name)) subtypes.push("ex");
  else if (/\bVMAX\b$/.test(name)) subtypes.push("VMAX");
  else if (/\bVSTAR\b$/.test(name)) subtypes.push("VSTAR");
  else if (/\bV\b$/.test(name)) subtypes.push("V");
  else if (supertype === "Pokemon") subtypes.push("Basic");

  const types = supertype === "Pokemon" && rawType ? [rawType] : [];
  const roleTags = computeRoleTags({
    name,
    supertype,
    subtypes,
    abilities: [],
    attacks: [],
    rulesText: "",
  });

  let imageSmall = "";
  let imageLarge = "";
  let localThumbPath = "";
  let localHighResPath = "";
  let thumbBufForFp: Buffer | null = null;
  let artworkSource: "uploaded" | "limitless_auto" | "none" = "none";

  // Option A: Admin uploaded or snapped a photo of the promo card
  if (file instanceof Blob && file.size > 0) {
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: "Uploaded photo must be under 10 MB." },
        { status: 400 }
      );
    }
    const rawBuf = Buffer.from(await file.arrayBuffer());
    try {
      await sharp(rawBuf).metadata();
      const prepared = await autoCropCardBuffer(rawBuf).catch(() =>
        sharp(rawBuf).rotate().toBuffer()
      );
      const thumbBuf = await sharp(prepared)
        .resize({ width: 252, withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
      const highResBuf = await sharp(prepared)
        .resize({ width: 600, withoutEnlargement: true })
        .webp({ quality: 88 })
        .toBuffer();

      const thumbRel = getCardThumbRelativePath(setRow.id, cardId);
      const highResRel = getCardHighResRelativePath(setRow.id, cardId);
      const savedThumb = await saveMediaBuffer(thumbBuf, thumbRel);
      const savedHigh = await saveMediaBuffer(highResBuf, highResRel);

      if (savedThumb.saved) {
        localThumbPath = thumbRel;
        imageSmall = `/api/media/${thumbRel}`;
      }
      if (savedHigh.saved) {
        localHighResPath = highResRel;
        imageLarge = `/api/media/${highResRel}`;
      }
      thumbBufForFp = thumbBuf;
      artworkSource = "uploaded";
    } catch {
      return NextResponse.json(
        { error: "Invalid image file format. Use JPEG, PNG, or WebP." },
        { status: 400 }
      );
    }
  } else {
    // Option B: Automatically try fetching official Black Star Promo scan from Limitless TCG CDN
    const promoUrls = resolveLimitlessPromoCdnUrls({
      setId: setRow.id,
      setName: setRow.name,
      ptcgoCode: setRow.ptcgoCode,
      localId,
    });
    if (promoUrls) {
      const thumbRel = getCardThumbRelativePath(setRow.id, cardId);
      const dl = await downloadAndCacheImage(promoUrls.smallUrl, thumbRel, {
        width: 252,
        quality: 82,
      });
      if (dl.buffer) {
        imageSmall = promoUrls.smallUrl;
        imageLarge = promoUrls.largeUrl;
        if (dl.saved) localThumbPath = thumbRel;
        thumbBufForFp = dl.buffer;
        artworkSource = "limitless_auto";
      }
    }
  }

  await db
    .insert(cards)
    .values({
      id: cardId,
      setId: setRow.id,
      localId,
      name,
      supertype,
      subtypes,
      hp,
      types,
      abilities: [],
      attacks: [],
      weaknesses: [],
      resistances: [],
      regulationMark,
      legalities: {
        standard:
          regulationMark === "G" ||
          regulationMark === "H" ||
          regulationMark === "I" ||
          regulationMark === "J",
        expanded: true,
      },
      rarity,
      variants: { holo: true, normal: true, wPromo: true },
      roleTags,
      rulesText: "",
      imageSmall,
      imageLarge,
      localThumbPath,
      localHighResPath,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: cards.id,
      set: {
        name,
        supertype,
        subtypes,
        hp,
        types,
        regulationMark,
        rarity,
        roleTags,
        ...(imageSmall ? { imageSmall } : {}),
        ...(imageLarge ? { imageLarge } : {}),
        ...(localThumbPath ? { localThumbPath } : {}),
        ...(localHighResPath ? { localHighResPath } : {}),
        updatedAt: new Date(),
      },
    });

  // Keep set total_count accurate
  await db
    .update(cardSets)
    .set({
      totalCount: sql`(SELECT count(*)::int FROM cards WHERE cards.set_id = ${setRow.id})`,
      updatedAt: new Date(),
    })
    .where(eq(cardSets.id, setRow.id));

  // Immediately index visual fingerprint so live camera scanning works right away
  let fingerprinted = false;
  if (thumbBufForFp) {
    try {
      const fp = await computeVisualFingerprint(thumbBufForFp);
      await db
        .insert(cardFingerprints)
        .values({
          cardId,
          fullPhash: fp.fullPhash,
          artPhash: fp.artPhash,
          colorHistogram: fp.colorHistogram,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: cardFingerprints.cardId,
          set: {
            fullPhash: fp.fullPhash,
            artPhash: fp.artPhash,
            colorHistogram: fp.colorHistogram,
            updatedAt: new Date(),
          },
        });
      invalidateFingerprintCache();
      fingerprinted = true;
    } catch {
      // Non-fatal
    }
  }

  return NextResponse.json({
    ok: true,
    cardId,
    setId: setRow.id,
    setName: setRow.name,
    artworkSource,
    fingerprinted,
  });
}
