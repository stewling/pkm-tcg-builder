import fs from "fs/promises";
import path from "path";
import sharp from "sharp";
import { env } from "./env";

const ALLOWED_TOP_DIRS = new Set(["cards", "sets"]);

/**
 * Safely resolves a relative media cache path inside MEDIA_CACHE_DIR, preventing directory traversal.
 */
export function resolveSafeMediaPath(relativeSegments: string[]): string | null {
  if (relativeSegments.length < 2) return null;
  if (!ALLOWED_TOP_DIRS.has(relativeSegments[0])) return null;

  for (const seg of relativeSegments) {
    if (!/^[a-zA-Z0-9._-]+$/.test(seg) || seg === "." || seg === "..") {
      return null;
    }
  }

  const baseDir = path.resolve(env.mediaCacheDir);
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

export function toMediaUrl(relativePath: string | null | undefined, fallbackUrl?: string | null): string {
  if (relativePath && relativePath.trim()) {
    return `/api/media/${relativePath.replace(/^\/+/, "")}`;
  }
  if (fallbackUrl && fallbackUrl.trim()) {
    return fallbackUrl;
  }
  return "/card-placeholder.svg";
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
 * Downloads a remote image URL and caches an optimized WebP version locally.
 * Returns the raw downloaded buffer as well (so fingerprint generation avoids fetching twice).
 */
export async function downloadAndCacheImage(
  remoteUrl: string,
  relativePath: string,
  options: { width?: number; quality?: number } = {}
): Promise<{ saved: boolean; buffer: Buffer | null; fullPath: string | null }> {
  const segments = relativePath.split("/").filter(Boolean);
  const fullPath = resolveSafeMediaPath(segments);
  if (!fullPath) return { saved: false, buffer: null, fullPath: null };

  // Reuse existing cached file if already present on disk
  if (await fileExists(fullPath)) {
    const existing = await fs.readFile(/*turbopackIgnore: true*/ fullPath);
    return { saved: true, buffer: existing, fullPath };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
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
      pipeline = pipeline.resize({ width: options.width, withoutEnlargement: true });
    }
    const webpBuffer = await pipeline
      .webp({ quality: options.quality ?? 82 })
      .toBuffer();

    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, webpBuffer);
    return { saved: true, buffer: webpBuffer, fullPath };
  } catch {
    return { saved: false, buffer: null, fullPath };
  }
}
