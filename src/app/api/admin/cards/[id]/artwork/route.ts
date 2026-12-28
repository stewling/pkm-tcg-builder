import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { cardFingerprints, cards } from "@/db/schema";
import { requireAdmin, verifyCsrfOrigin } from "@/lib/auth";
import {
  getCardHighResRelativePath,
  getCardThumbRelativePath,
  saveMediaBuffer,
} from "@/lib/media-cache";
import {
  autoCropCardBuffer,
  computeVisualFingerprint,
} from "@/lib/scanner/fingerprint";
import { invalidateFingerprintCache } from "@/lib/scanner/matcher";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10MB

/**
 * Admin-only endpoint to upload or snap custom local card artwork for cards
 * missing from upstream APIs (e.g. McDonald's, Trick or Trade, UK promos).
 * Automatically generates local WebP thumbnail + high-res art and indexes its visual fingerprint.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { error } = await requireAdmin();
  if (error) return error;

  const { id } = await context.params;
  const cardId = (id ?? "").trim();
  if (!cardId || cardId.length > 120) {
    return NextResponse.json({ error: "Invalid card ID" }, { status: 400 });
  }

  const [card] = await db
    .select({
      id: cards.id,
      setId: cards.setId,
      name: cards.name,
    })
    .from(cards)
    .where(eq(cards.id, cardId))
    .limit(1);

  if (!card) {
    return NextResponse.json({ error: "Card not found" }, { status: 404 });
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart form data with an image file" },
      { status: 400 }
    );
  }

  const file = formData.get("image");
  if (!file || !(file instanceof Blob)) {
    return NextResponse.json({ error: "No image file provided" }, { status: 400 });
  }
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: "Image must be between 1 byte and 10 MB" },
      { status: 400 }
    );
  }

  const rawBuffer = Buffer.from(await file.arrayBuffer());

  let prepared: Buffer;
  try {
    // Validate image via sharp and auto-trim neutral tabletop border if photographed
    await sharp(rawBuffer).metadata();
    prepared = await autoCropCardBuffer(rawBuffer).catch(() =>
      sharp(rawBuffer).rotate().toBuffer()
    );
  } catch {
    return NextResponse.json(
      { error: "Invalid or unsupported image format" },
      { status: 400 }
    );
  }

  const thumbBuf = await sharp(prepared)
    .resize({ width: 252, withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();

  const highResBuf = await sharp(prepared)
    .resize({ width: 600, withoutEnlargement: true })
    .webp({ quality: 88 })
    .toBuffer();

  const thumbRel = getCardThumbRelativePath(card.setId, card.id);
  const highResRel = getCardHighResRelativePath(card.setId, card.id);

  const savedThumb = await saveMediaBuffer(thumbBuf, thumbRel);
  const savedHighRes = await saveMediaBuffer(highResBuf, highResRel);

  if (!savedThumb.saved || !savedHighRes.saved) {
    return NextResponse.json(
      { error: "Failed to persist card artwork to server media cache" },
      { status: 500 }
    );
  }

  await db
    .update(cards)
    .set({
      localThumbPath: thumbRel,
      localHighResPath: highResRel,
      imageSmall: `/api/media/${thumbRel}`,
      imageLarge: `/api/media/${highResRel}`,
      updatedAt: new Date(),
    })
    .where(eq(cards.id, card.id));

  // Immediately index visual fingerprint so Tier 1 offline camera scanning works for this card
  try {
    const fp = await computeVisualFingerprint(thumbBuf);
    await db
      .insert(cardFingerprints)
      .values({
        cardId: card.id,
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
  } catch (err) {
    console.warn(`[admin:artwork] Fingerprint error for ${card.id}:`, String(err));
  }

  const v = Date.now();
  return NextResponse.json({
    ok: true,
    thumbUrl: `/api/media/${thumbRel}?v=${v}`,
    highResUrl: `/api/media/${highResRel}?v=${v}`,
  });
}
