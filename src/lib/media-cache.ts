import fs from "fs/promises";
import path from "path";
import sharp from "sharp";
import { env } from "./env";

const ALLOWED_TOP_DIRS = new Set(["cards", "sets", "pokedex"]);
let loggedWriteWarning = false;

/**
 * Safely resolves a relative media cache path inside a base directory, preventing directory traversal.
 */
export function resolveSafeMediaPath(
  relativeSegments: string[],
  baseOverride?: string
): string | null {
  if (relativeSegments.length < 2) return null;
  if (!ALLOWED_TOP_DIRS.has(relativeSegments[0])) return null;

  for (const seg of relativeSegments) {
    if (!/^[a-zA-Z0-9._-]+$/.test(seg) || seg === "." || seg === "..") {
      return null;
    }
  }

  const baseDir = path.resolve(baseOverride ?? env.mediaCacheDir);
  const target = path.resolve(baseDir, ...relativeSegments);
  if (!target.startsWith(baseDir + path.sep)) return null;
  return target;
}

export function sanitizeSegment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, "_");
}

export function getCardThumbRelativePath(setId: string, cardId: string): string {
  return `cards/${sanitizeSegment(setId)}/${sanitizeSegment(cardId)}_sm.webp`;
}

export function getCardHighResRelativePath(setId: string, cardId: string): string {
  return `cards/${sanitizeSegment(setId)}/${sanitizeSegment(cardId)}_lg.webp`;
}

export function getSetAssetRelativePath(
  setId: string,
  kind: "logo" | "symbol"
): string {
  return `sets/${sanitizeSegment(setId)}_${kind}.webp`;
}

export function getPokedexArtworkRelativePath(dexId: number): string {
  return `pokedex/${dexId}.webp`;
}

export function getPokedexRemoteArtworkUrl(dexId: number): string {
  return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${dexId}.png`;
}

export function toPokedexArtworkUrl(dexId: number): string {
  return `/api/media/${getPokedexArtworkRelativePath(dexId)}`;
}

export function toMediaUrl(
  relativePath: string | null | undefined,
  fallbackUrl?: string | null
): string {
  if (relativePath && relativePath.trim()) {
    return `/api/media/${relativePath.replace(/^\/+/, "")}`;
  }
  if (fallbackUrl && fallbackUrl.trim()) {
    return fallbackUrl;
  }
  return "/card-placeholder.svg";
}

/**
 * Always routes illustrated cards through our same-origin `/api/media/...` caching endpoint
 * so artwork works cleanly through every reverse proxy & strict CSP policy.
 */
export function toCardThumbUrl(params: {
  setId: string;
  cardId: string;
  localThumbPath?: string | null;
  imageSmall?: string | null;
}): string {
  if (params.localThumbPath && params.localThumbPath.trim()) {
    return `/api/media/${params.localThumbPath.replace(/^\/+/, "")}`;
  }
  if (params.imageSmall && params.imageSmall.trim()) {
    return `/api/media/${getCardThumbRelativePath(params.setId, params.cardId)}`;
  }
  return "/card-placeholder.svg";
}

/**
 * Always routes set logos & symbols through our same-origin `/api/media/sets/...`
 * endpoint so they cache locally and load cleanly through reverse proxies.
 */
export function toSetAssetUrl(params: {
  setId: string;
  kind: "logo" | "symbol";
  localPath?: string | null;
  remoteUrl?: string | null;
}): string {
  if (params.localPath && params.localPath.trim()) {
    return `/api/media/${params.localPath.replace(/^\/+/, "")}`;
  }
  if (params.remoteUrl && params.remoteUrl.trim()) {
    return `/api/media/${getSetAssetRelativePath(params.setId, params.kind)}`;
  }
  return "";
}

/**
 * Writes an already-encoded WebP buffer to the persistent media cache directory
 * (falling back to `/tmp/pkm-media-cache` if volume permissions block uid 1001).
 */
export async function saveMediaBuffer(
  webpBuffer: Buffer,
  relativePath: string
): Promise<{ saved: boolean; fullPath: string | null }> {
  const segments = relativePath.split("/").filter(Boolean);
  const fullPath = resolveSafeMediaPath(segments);
  const fallbackTmpPath = resolveSafeMediaPath(segments, "/tmp/pkm-media-cache");

  if (fullPath) {
    try {
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, webpBuffer);
      return { saved: true, fullPath };
    } catch (err) {
      if (!loggedWriteWarning) {
        loggedWriteWarning = true;
        console.error(
          `[media-cache] Cannot write to ${env.mediaCacheDir} (${String(err)}). Falling back to /tmp/pkm-media-cache.`
        );
      }
    }
  }

  if (fallbackTmpPath) {
    try {
      await fs.mkdir(path.dirname(fallbackTmpPath), { recursive: true });
      await fs.writeFile(fallbackTmpPath, webpBuffer);
      return { saved: true, fullPath: fallbackTmpPath };
    } catch {
      // Non-fatal
    }
  }

  return { saved: false, fullPath: null };
}

export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Downloads a remote image URL, converts it to WebP via sharp, and caches it locally.
 * Even if disk caching fails (e.g. host volume permission mismatch), STILL returns the
 * WebP buffer so visual fingerprinting and `/api/media/...` serving never break!
 */
export async function downloadAndCacheImage(
  remoteUrl: string,
  relativePath: string,
  options: { width?: number; quality?: number } = {}
): Promise<{ saved: boolean; buffer: Buffer | null; fullPath: string | null }> {
  const segments = relativePath.split("/").filter(Boolean);
  const fullPath = resolveSafeMediaPath(segments);
  const fallbackTmpPath = resolveSafeMediaPath(segments, "/tmp/pkm-media-cache");

  // Reuse existing cached file if already present on primary volume or tmp fallback
  if (fullPath && (await fileExists(fullPath))) {
    const existing = await fs.readFile(/*turbopackIgnore: true*/ fullPath);
    return { saved: true, buffer: existing, fullPath };
  }
  if (fallbackTmpPath && (await fileExists(fallbackTmpPath))) {
    const existing = await fs.readFile(/*turbopackIgnore: true*/ fallbackTmpPath);
    return { saved: true, buffer: existing, fullPath: fallbackTmpPath };
  }

  let webpBuffer: Buffer | null = null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const res = await fetch(remoteUrl, {
      signal: controller.signal,
      headers: { "User-Agent": "PKM-TCG-Builder/1.0" },
    });
    clearTimeout(timer);

    if (!res.ok) return { saved: false, buffer: null, fullPath };
    const rawBuffer = Buffer.from(await res.arrayBuffer());
    if (rawBuffer.length < 256) return { saved: false, buffer: null, fullPath };

    let pipeline = sharp(rawBuffer);
    if (options.width) {
      pipeline = pipeline.resize({
        width: options.width,
        withoutEnlargement: true,
      });
    }
    webpBuffer = await pipeline
      .webp({ quality: options.quality ?? 82 })
      .toBuffer();
  } catch (err) {
    console.warn(`[media-cache] Fetch/convert failed for ${remoteUrl}:`, String(err));
    return { saved: false, buffer: null, fullPath };
  }

  // Persist to primary MEDIA_CACHE_DIR, falling back to /tmp/pkm-media-cache if volume permissions block uid 1001
  if (fullPath) {
    try {
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, webpBuffer);
      return { saved: true, buffer: webpBuffer, fullPath };
    } catch (err) {
      if (!loggedWriteWarning) {
        loggedWriteWarning = true;
        console.error(
          `[media-cache] Cannot write to ${env.mediaCacheDir} (${String(err)}). Ensure volume is writable by uid 1001 (pkm). Falling back to /tmp/pkm-media-cache while keeping fingerprints & image serving active.`
        );
      }
    }
  }

  if (fallbackTmpPath) {
    try {
      await fs.mkdir(path.dirname(fallbackTmpPath), { recursive: true });
      await fs.writeFile(fallbackTmpPath, webpBuffer);
      return { saved: true, buffer: webpBuffer, fullPath: fallbackTmpPath };
    } catch {
      // Still return webpBuffer in memory!
    }
  }

  return { saved: false, buffer: webpBuffer, fullPath: null };
}
