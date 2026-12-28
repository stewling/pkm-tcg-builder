import sharp from "sharp";

export interface VisualFingerprint {
  fullPhash: string; // 16-char hex (64-bit dHash/pHash)
  artPhash: string; // 16-char hex (64-bit illustration-box hash)
  colorHistogram: number[]; // 24-bin normalized RGB histogram (8 bins per channel)
}

/**
 * Computes a 64-bit difference/perceptual hash (dHash 9x8 grayscale gradient) -> 16 hex chars.
 * Fast, rotation-tolerant to slight tilts, and lighting-normalized.
 */
async function computeDHash64(input: Buffer): Promise<string> {
  const { data } = await sharp(input)
    .grayscale()
    .normalise()
    .resize(9, 8, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });

  let bits = "";
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const left = data[row * 9 + col];
      const right = data[row * 9 + col + 1];
      bits += left > right ? "1" : "0";
    }
  }

  let hex = "";
  for (let i = 0; i < 64; i += 4) {
    hex += Number.parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex;
}

/**
 * Computes a 24-bin normalized color histogram (8 bins R + 8 bins G + 8 bins B)
 * on the card's artwork region for coarse color filtering and scoring.
 */
async function computeColorHistogram(input: Buffer): Promise<number[]> {
  const { data, info } = await sharp(input)
    .resize(64, 64, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const bins = new Array<number>(24).fill(0);
  const pixelCount = info.width * info.height;

  for (let i = 0; i < data.length; i += 3) {
    const rBin = Math.min(7, data[i] >> 5);
    const gBin = Math.min(7, data[i + 1] >> 5);
    const bBin = Math.min(7, data[i + 2] >> 5);
    bins[rBin] += 1;
    bins[8 + gBin] += 1;
    bins[16 + bBin] += 1;
  }

  return bins.map((count) => Number((count / Math.max(1, pixelCount)).toFixed(4)));
}

/**
 * Detects a Pokemon card rectangle against a neutral tabletop/desk background and crops out
 * outer margins so both visual fingerprinting and targeted OCR align accurately.
 * If the image is already tightly cropped (e.g. from the aligned camera frame), keeps it intact.
 */
export async function autoCropCardBuffer(imageBuffer: Buffer): Promise<Buffer> {
  const rotated = await sharp(imageBuffer).rotate().toBuffer();
  const meta = await sharp(rotated).metadata();
  const W = meta.width || 630;
  const H = meta.height || 880;

  const sw = 120;
  const sh = 160;
  const { data } = await sharp(rotated)
    .resize(sw, sh, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Measure outer 5-pixel border average color as background estimate
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  let bgN = 0;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (x < 5 || x >= sw - 5 || y < 5 || y >= sh - 5) {
        const i = (y * sw + x) * 3;
        bgR += data[i];
        bgG += data[i + 1];
        bgB += data[i + 2];
        bgN++;
      }
    }
  }
  bgR /= Math.max(1, bgN);
  bgG /= Math.max(1, bgN);
  bgB /= Math.max(1, bgN);

  const rowScore = new Array<number>(sh).fill(0);
  const colScore = new Array<number>(sw).fill(0);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const i = (y * sw + x) * 3;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const dist = Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      if (dist > 110 || sat > 65) {
        rowScore[y]++;
        colScore[x]++;
      }
    }
  }

  let top = 0;
  let bottom = sh - 1;
  let left = 0;
  let right = sw - 1;
  while (top < sh * 0.45 && rowScore[top] < sw * 0.35) top++;
  while (bottom > sh * 0.55 && rowScore[bottom] < sw * 0.35) bottom--;
  while (left < sw * 0.45 && colScore[left] < sh * 0.35) left++;
  while (right > sw * 0.55 && colScore[right] < sh * 0.35) right--;

  // Slight outer pad so silver/black card border stays intact
  top = Math.max(0, top - 2);
  bottom = Math.min(sh - 1, bottom + 2);
  left = Math.max(0, left - 2);
  right = Math.min(sw - 1, right + 2);

  const cropX = Math.floor((left / sw) * W);
  const cropY = Math.floor((top / sh) * H);
  const cropW = Math.min(W - cropX, Math.ceil(((right - left + 1) / sw) * W));
  const cropH = Math.min(H - cropY, Math.ceil(((bottom - top + 1) / sh) * H));

  const aspect = cropW / Math.max(1, cropH);
  // Apply crop when a clear card-like rectangle is detected (standard card aspect is ~0.72)
  if (
    cropW >= W * 0.35 &&
    cropH >= H * 0.35 &&
    aspect >= 0.5 &&
    aspect <= 0.95 &&
    (cropW < W * 0.94 || cropH < H * 0.94)
  ) {
    return sharp(rotated)
      .extract({ left: cropX, top: cropY, width: cropW, height: cropH })
      .toBuffer();
  }

  return rotated;
}

/**
 * Extracts both full-card and illustration-window visual fingerprints from a card image buffer.
 */
export async function computeVisualFingerprint(
  imageBuffer: Buffer
): Promise<VisualFingerprint> {
  // Normalize card aspect ratio (standard Pokemon card 63:88 => 252x352)
  const normalized = await sharp(imageBuffer)
    .rotate() // respects EXIF orientation from mobile cameras
    .resize(252, 352, { fit: "fill" })
    .toBuffer();

  // Crop the standard illustration window (approx x: 8%-92%, y: 12%-52%)
  const artCrop = await sharp(normalized)
    .extract({ left: 20, top: 42, width: 212, height: 144 })
    .toBuffer();

  const [fullPhash, artPhash, colorHistogram] = await Promise.all([
    computeDHash64(normalized),
    computeDHash64(artCrop),
    computeColorHistogram(artCrop),
  ]);

  return { fullPhash, artPhash, colorHistogram };
}

/**
 * Hamming distance between two 16-character (64-bit) hex hashes (0 = identical, 64 = opposite).
 */
export function hammingDistanceHex(a: string, b: string): number {
  if (a.length !== 16 || b.length !== 16) return 64;
  let dist = 0;
  for (let i = 0; i < 16; i++) {
    let x =
      Number.parseInt(a[i], 16) ^ Number.parseInt(b[i], 16);
    while (x > 0) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

/**
 * Computes L1 histogram intersection similarity (0..1) across the 24-bin RGB histogram
 * (8 R + 8 G + 8 B). Much stricter against colour mismatches than cosine similarity.
 */
export function histogramSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  // Each channel sums to ~1.0 (total sum across 3 channels ~= 3.0)
  let intersect = 0;
  let totalA = 0;
  let totalB = 0;
  for (let i = 0; i < a.length; i++) {
    intersect += Math.min(a[i], b[i]);
    totalA += a[i];
    totalB += b[i];
  }
  const denom = Math.max(0.0001, Math.max(totalA, totalB));
  return Math.max(0, Math.min(1, intersect / denom));
}

/**
 * Estimates normalized RGB chromaticity balance (R-G, G-B, B-R) from a 24-bin histogram
 * so e.g. a Purple Psychic card cannot false-match a Green Grass card.
 */
function histogramColorBalancePenalty(a: number[], b: number[]): number {
  if (a.length !== 24 || b.length !== 24) return 1;
  const meanChannel = (h: number[], offset: number) => {
    let sum = 0;
    let wSum = 0;
    for (let i = 0; i < 8; i++) {
      sum += h[offset + i] * ((i + 0.5) / 8);
      wSum += h[offset + i];
    }
    return wSum > 0 ? sum / wSum : 0.5;
  };
  const rA = meanChannel(a, 0);
  const gA = meanChannel(a, 8);
  const bA = meanChannel(a, 16);

  const rB = meanChannel(b, 0);
  const gB = meanChannel(b, 8);
  const bB = meanChannel(b, 16);

  // Compare chromatic differences (lighting-invariant hue shifts)
  const drg = Math.abs((rA - gA) - (rB - gB));
  const dgb = Math.abs((gA - bA) - (gB - bB));
  const dbr = Math.abs((bA - rA) - (bB - rB));
  const chromaDist = (drg + dgb + dbr) / 3;

  // Same-type cards have chromaDist < 0.10; opposite-colour cards (e.g. Psychic vs Grass) have > 0.25
  if (chromaDist <= 0.1) return 1;
  return Math.max(0.35, 1 - (chromaDist - 0.1) * 2.2);
}

/**
 * Combines chance-adjusted full-card pHash, chance-adjusted artwork pHash,
 * and strict L1 RGB histogram + hue-balance penalty into a 0..1 similarity score.
 *
 * Random unrelated cards score ~0.05-0.20 instead of false-positiving at 0.55-0.65.
 */
export function scoreVisualMatch(
  probe: VisualFingerprint,
  candidate: VisualFingerprint
): number {
  const rawFull = 1 - hammingDistanceHex(probe.fullPhash, candidate.fullPhash) / 64;
  const rawArt = 1 - hammingDistanceHex(probe.artPhash, candidate.artPhash) / 64;

  // Normalize above 0.50 random Hamming baseline so 32/64 random bits = 0.00
  const adjFull = Math.max(0, (rawFull - 0.5) / 0.5);
  const adjArt = Math.max(0, (rawArt - 0.5) / 0.5);
  const colorSim = histogramSimilarity(
    probe.colorHistogram,
    candidate.colorHistogram
  );
  const huePenalty = histogramColorBalancePenalty(
    probe.colorHistogram,
    candidate.colorHistogram
  );

  // If neither perceptual hash beats random noise meaningfully, don't let color alone create a fake match
  if (adjArt < 0.18 && adjFull < 0.18) {
    return Math.max(0, Math.min(1, (adjArt * 0.5 + adjFull * 0.5) * colorSim * huePenalty));
  }

  const base = adjArt * 0.48 + adjFull * 0.34 + colorSim * 0.18;
  return Math.max(0, Math.min(1, base * huePenalty));
}
