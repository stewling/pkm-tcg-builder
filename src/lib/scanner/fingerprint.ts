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
 * Cosine similarity between two equal-length normalized color histograms (0..1).
 */
export function histogramSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Combines full-card pHash, artwork-crop pHash, and color histogram into a 0..1 visual similarity score.
 */
export function scoreVisualMatch(
  probe: VisualFingerprint,
  candidate: VisualFingerprint
): number {
  const fullSim = 1 - hammingDistanceHex(probe.fullPhash, candidate.fullPhash) / 64;
  const artSim = 1 - hammingDistanceHex(probe.artPhash, candidate.artPhash) / 64;
  const colorSim = histogramSimilarity(
    probe.colorHistogram,
    candidate.colorHistogram
  );
  // Weight illustration hash highest since artwork distinguishes printings of the same Pokemon
  return Math.max(0, Math.min(1, artSim * 0.5 + fullSim * 0.35 + colorSim * 0.15));
}
