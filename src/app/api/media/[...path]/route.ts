import fs from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { cards } from "@/db/schema";
import {
  downloadAndCacheImage,
  fileExists,
  resolveSafeMediaPath,
} from "@/lib/media-cache";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

const MIME_BY_EXT: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
};

/**
 * Serves locally cached card artwork and set logos/symbols directly from the server's volume.
 * If a high-res card image (`*_lg.webp`) hasn't been cached yet, caches it locally on first view.
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path: segments } = await context.params;
  const safePath = resolveSafeMediaPath(segments);
  if (!safePath) {
    return NextResponse.json({ error: "Invalid media path" }, { status: 400 });
  }

  // On-demand local cache for high-res card images on first request
  if (!(await fileExists(safePath)) && env.cacheCardImages && segments[0] === "cards") {
    const filename = segments[segments.length - 1] ?? "";
    const isLarge = filename.endsWith("_lg.webp");
    const isSmall = filename.endsWith("_sm.webp");
    if (isLarge || isSmall) {
      const cardId = filename.replace(/_(lg|sm)\.webp$/, "");
      const [card] = await db
        .select({
          id: cards.id,
          imageSmall: cards.imageSmall,
          imageLarge: cards.imageLarge,
        })
        .from(cards)
        .where(eq(cards.id, cardId))
        .limit(1);

      const remoteUrl = isLarge ? card?.imageLarge : card?.imageSmall;
      if (card && remoteUrl) {
        const rel = segments.join("/");
        let dl = await downloadAndCacheImage(remoteUrl, rel, {
          width: isLarge ? 600 : 252,
          quality: isLarge ? 86 : 80,
        });
        if (!dl.saved && remoteUrl.endsWith(".webp")) {
          dl = await downloadAndCacheImage(
            remoteUrl.replace(/\.webp$/, ".png"),
            rel,
            {
              width: isLarge ? 600 : 252,
              quality: isLarge ? 86 : 80,
            }
          );
        }
        if (dl.saved) {
          await db
            .update(cards)
            .set(isLarge ? { localHighResPath: rel } : { localThumbPath: rel })
            .where(eq(cards.id, card.id));
        }
      }
    }
  }

  if (!(await fileExists(safePath))) {
    const placeholderPath = path.join(
      process.cwd(),
      "public",
      "card-placeholder.svg"
    );
    try {
      const svg = await fs.readFile(/*turbopackIgnore: true*/ placeholderPath);
      return new NextResponse(new Uint8Array(svg), {
        status: 200,
        headers: {
          "Content-Type": "image/svg+xml",
          "Cache-Control": "public, max-age=300",
        },
      });
    } catch {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
  }

  const data = await fs.readFile(/*turbopackIgnore: true*/ safePath);
  const ext = path.extname(safePath).toLowerCase();
  const contentType = MIME_BY_EXT[ext] ?? "application/octet-stream";

  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
