import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { cardSets } from "@/db/schema";
import { requireAdmin, verifyCsrfOrigin } from "@/lib/auth";
import { getSetAssetRelativePath, saveMediaBuffer } from "@/lib/media-cache";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/**
 * Admin-only endpoint to upload a custom official set logo (PNG/WebP/JPEG)
 * for any UK set whose logo is not yet available upstream.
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
  const setId = (id ?? "").trim();
  if (!setId) {
    return NextResponse.json({ error: "Invalid set ID" }, { status: 400 });
  }

  const [setRow] = await db
    .select({ id: cardSets.id })
    .from(cardSets)
    .where(eq(cardSets.id, setId))
    .limit(1);

  if (!setRow) {
    return NextResponse.json({ error: "Set not found" }, { status: 404 });
  }

  const formData = await req.formData().catch(() => null);
  const file = formData?.get("image");
  if (!(file instanceof Blob) || file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: "Provide an image file under 5 MB." },
      { status: 400 }
    );
  }

  const rawBuf = Buffer.from(await file.arrayBuffer());
  let webpBuf: Buffer;
  try {
    webpBuf = await sharp(rawBuf)
      .resize({ width: 320, withoutEnlargement: true })
      .webp({ quality: 88 })
      .toBuffer();
  } catch {
    return NextResponse.json(
      { error: "Unsupported image format." },
      { status: 400 }
    );
  }

  const rel = getSetAssetRelativePath(setRow.id, "logo");
  const saved = await saveMediaBuffer(webpBuf, rel);
  if (!saved.saved) {
    return NextResponse.json(
      { error: "Failed to save logo to media cache." },
      { status: 500 }
    );
  }

  await db
    .update(cardSets)
    .set({
      localLogoPath: rel,
      logoUrl: `/api/media/${rel}`,
      updatedAt: new Date(),
    })
    .where(eq(cardSets.id, setRow.id));

  return NextResponse.json({
    ok: true,
    logoUrl: `/api/media/${rel}?v=${Date.now()}`,
  });
}
