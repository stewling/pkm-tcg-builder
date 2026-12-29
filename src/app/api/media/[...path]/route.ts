import fs from "fs/promises";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { cardFingerprints, cards, cardSets } from "@/db/schema";
import {
  downloadAndCacheImage,
  fileExists,
  getPokedexRemoteArtworkUrl,
  resolveSafeMediaPath,
} from "@/lib/media-cache";
import { computeVisualFingerprint } from "@/lib/scanner/fingerprint";
import { fetchBulbagardenSetLogoUrl } from "@/lib/sync/catalog-sync";

export const dynamic = "force-dynamic";

const MIME_BY_EXT: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
};

async function servePlaceholder(): Promise<NextResponse> {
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
        // Never cache placeholders permanently in browser or Service Worker!
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}

/**
 * Serves locally cached card artwork and set logos/symbols from same-origin `/api/media/...`
 * so images load cleanly behind any reverse proxy & CSP policy.
 * On first view of an uncached card, downloads, caches locally, computes its visual fingerprint,
 * and serves the WebP bytes immediately.
 */
export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path: segments } = await context.params;
  const safePath = resolveSafeMediaPath(segments);
  const fallbackTmpPath = resolveSafeMediaPath(segments, "/tmp/pkm-media-cache");

  if (!safePath) {
    return NextResponse.json({ error: "Invalid media path" }, { status: 400 });
  }

  // 1) Serve from primary persistent volume or /tmp fallback if already cached
  const existingPath = (await fileExists(safePath))
    ? safePath
    : fallbackTmpPath && (await fileExists(fallbackTmpPath))
      ? fallbackTmpPath
      : null;

  if (existingPath) {
    const data = await fs.readFile(/*turbopackIgnore: true*/ existingPath);
    const ext = path.extname(existingPath).toLowerCase();
    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": MIME_BY_EXT[ext] ?? "image/webp",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  }

  // 2) On-demand local cache for card thumbnails & high-res art
  if (segments[0] === "cards") {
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

      const remoteUrl = isLarge
        ? card?.imageLarge || card?.imageSmall
        : card?.imageSmall || card?.imageLarge;

      if (card && remoteUrl) {
        const rel = segments.join("/");
        let dl = await downloadAndCacheImage(remoteUrl, rel, {
          width: isLarge ? 600 : 252,
          quality: isLarge ? 86 : 80,
        });
        if (!dl.buffer && remoteUrl.endsWith(".webp")) {
          dl = await downloadAndCacheImage(
            remoteUrl.replace(/\.webp$/, ".png"),
            rel,
            {
              width: isLarge ? 600 : 252,
              quality: isLarge ? 86 : 80,
            }
          );
        }

        if (dl.buffer) {
          if (dl.saved) {
            await db
              .update(cards)
              .set(isLarge ? { localHighResPath: rel } : { localThumbPath: rel })
              .where(eq(cards.id, card.id))
              .catch(() => {});
          }

          // Opportunistically index visual fingerprint on first thumbnail view if missing
          if (isSmall) {
            void computeVisualFingerprint(dl.buffer)
              .then((fp) =>
                db
                  .insert(cardFingerprints)
                  .values({
                    cardId: card.id,
                    fullPhash: fp.fullPhash,
                    artPhash: fp.artPhash,
                    colorHistogram: fp.colorHistogram,
                    updatedAt: new Date(),
                  })
                  .onConflictDoNothing()
              )
              .catch(() => {});
          }

          return new NextResponse(new Uint8Array(dl.buffer), {
            status: 200,
            headers: {
              "Content-Type": "image/webp",
              "Cache-Control": "public, max-age=31536000, immutable",
            },
          });
        }
      }
    }
  }

  // 3) On-demand local cache for set logos & symbols (`/api/media/sets/{setId}_logo.webp`)
  if (segments[0] === "sets") {
    const filename = segments[segments.length - 1] ?? "";
    const isLogo = filename.endsWith("_logo.webp");
    const isSymbol = filename.endsWith("_symbol.webp");
    if (isLogo || isSymbol) {
      const setId = filename.replace(/_(logo|symbol)\.webp$/, "");
      const [setRow] = await db
        .select({
          id: cardSets.id,
          name: cardSets.name,
          logoUrl: cardSets.logoUrl,
          symbolUrl: cardSets.symbolUrl,
        })
        .from(cardSets)
        .where(eq(cardSets.id, setId))
        .limit(1);

      let remoteUrl = isLogo ? setRow?.logoUrl : setRow?.symbolUrl;
      if (setRow) {
        const rel = segments.join("/");
        let dl: { saved: boolean; buffer: Buffer | null; fullPath: string | null } = {
          saved: false,
          buffer: null,
          fullPath: null,
        };

        if (remoteUrl) {
          dl = await downloadAndCacheImage(remoteUrl, rel, {
            width: isLogo ? 280 : 80,
            quality: 85,
          });
          if (!dl.buffer && remoteUrl.endsWith(".webp")) {
            dl = await downloadAndCacheImage(
              remoteUrl.replace(/\.webp$/, ".png"),
              rel,
              {
                width: isLogo ? 280 : 80,
                quality: 85,
              }
            );
          }
        }

        // On-demand Bulbagarden official PNG logo rescue when TCGdex/DB logo is missing or 404
        if (!dl.buffer && isLogo && setRow.name) {
          const bulbaUrl = await fetchBulbagardenSetLogoUrl(setRow.name).catch(
            () => null
          );
          if (bulbaUrl) {
            dl = await downloadAndCacheImage(bulbaUrl, rel, {
              width: 280,
              quality: 85,
            });
            if (dl.buffer) {
              remoteUrl = bulbaUrl;
              await db
                .update(cardSets)
                .set({
                  logoUrl: bulbaUrl,
                  ...(dl.saved ? { localLogoPath: rel } : {}),
                  updatedAt: new Date(),
                })
                .where(eq(cardSets.id, setRow.id))
                .catch(() => {});
            }
          }
        }

        if (dl.buffer) {
          if (dl.saved && remoteUrl) {
            await db
              .update(cardSets)
              .set(isLogo ? { localLogoPath: rel } : { localSymbolPath: rel })
              .where(eq(cardSets.id, setRow.id))
              .catch(() => {});
          }
          return new NextResponse(new Uint8Array(dl.buffer), {
            status: 200,
            headers: {
              "Content-Type": "image/webp",
              "Cache-Control": "public, max-age=31536000, immutable",
            },
          });
        }
      }
    }
    return NextResponse.json({ error: "Set asset not found" }, { status: 404 });
  }

  // 4) On-demand local cache for National Pokédex official Pokémon artwork (`/api/media/pokedex/{dexId}.webp`)
  if (segments[0] === "pokedex") {
    const filename = segments[segments.length - 1] ?? "";
    const m = filename.match(/^(\d{1,4})\.webp$/);
    if (m) {
      const dexId = Number.parseInt(m[1], 10);
      if (dexId >= 1 && dexId <= 1025) {
        const rel = segments.join("/");
        let dl = await downloadAndCacheImage(
          getPokedexRemoteArtworkUrl(dexId),
          rel,
          { width: 256, quality: 84 }
        );
        if (!dl.buffer) {
          dl = await downloadAndCacheImage(
            `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${dexId}.png`,
            rel,
            { width: 256, quality: 84 }
          );
        }
        if (dl.buffer) {
          return new NextResponse(new Uint8Array(dl.buffer), {
            status: 200,
            headers: {
              "Content-Type": "image/webp",
              "Cache-Control": "public, max-age=31536000, immutable",
            },
          });
        }
      }
    }
    return NextResponse.json({ error: "Pokedex artwork not found" }, { status: 404 });
  }

  return servePlaceholder();
}
