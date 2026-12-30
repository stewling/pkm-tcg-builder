import sharp from "sharp";

export type BinderLayoutId = "3x3" | "2x2" | "3x4";

export interface BinderLayoutConfig {
  id: BinderLayoutId;
  rows: number;
  cols: number;
  label: string;
}

export const BINDER_LAYOUTS: Record<BinderLayoutId, BinderLayoutConfig> = {
  "3x3": { id: "3x3", rows: 3, cols: 3, label: "9-Pocket (3×3)" },
  "2x2": { id: "2x2", rows: 2, cols: 2, label: "4-Pocket (2×2)" },
  "3x4": { id: "3x4", rows: 4, cols: 3, label: "12-Pocket (3×4)" },
};

export function parseBinderLayout(raw: string | null | undefined): BinderLayoutConfig {
  if (raw === "2x2" || raw === "3x4" || raw === "3x3") {
    return BINDER_LAYOUTS[raw];
  }
  return BINDER_LAYOUTS["3x3"];
}

export interface SlicedBinderPocket {
  slotIndex: number; // 0-based reading order (top-left -> bottom-right)
  row: number;
  col: number;
  buffer: Buffer;
  previewDataUrl: string;
  isEmpty: boolean;
}

/**
 * Checks whether a sliced binder pocket is likely an empty black/grey/white sleeve
 * (low luminance standard deviation AND low colour saturation across the inner area).
 */
export async function isPocketLikelyEmpty(cropBuffer: Buffer): Promise<boolean> {
  const { data } = await sharp(cropBuffer)
    .resize(32, 44, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const n = data.length / 3;
  if (n <= 0) return true;

  let sumLum = 0;
  let sumLumSq = 0;
  let sumSat = 0;
  let colorfulPixels = 0;
  let darkPixels = 0;

  for (let i = 0; i < data.length; i += 3) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    sumLum += lum;
    sumLumSq += lum * lum;
    sumSat += sat;
    if (sat >= 28) colorfulPixels++;
    if (lum < 85 && sat < 24) darkPixels++;
  }

  const meanLum = sumLum / n;
  const variance = Math.max(0, sumLumSq / n - meanLum * meanLum);
  const stdDev = Math.sqrt(variance);
  const meanSat = sumSat / n;
  const colorfulFrac = colorfulPixels / n;
  const darkFrac = darkPixels / n;

  // Case 1: Flat uniform empty pocket (black, grey, or white desk)
  if (stdDev < 17 && meanSat < 14) return true;
  // Case 2: Empty dark binder sleeve with bright white ceiling glare (high lum variance, but almost zero colour!)
  if (meanSat < 13 && colorfulFrac < 0.08 && darkFrac > 0.42) return true;

  return false;
}

/**
 * Trims dark matte binder plastic seams around a card photo so cards photographed
 * inside black binder pockets (both single-card shots and 9-pocket corner slices)
 * snap tightly to their actual yellow/silver/printed borders before OCR & ZNCC matching.
 */
export async function trimBinderPocketToCard(
  pocketBuffer: Buffer,
  options?: { maxTrimFrac?: number; fallbackInset?: boolean }
): Promise<Buffer> {
  const meta = await sharp(pocketBuffer).metadata();
  const W = meta.width || 300;
  const H = meta.height || 420;

  const sw = 72;
  const sh = 100;
  const { data } = await sharp(pocketBuffer)
    .resize(sw, sh, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Identify card pixels vs dark low-saturation plastic binder seams
  const isCardPixel = (x: number, y: number): boolean => {
    const i = (y * sw + x) * 3;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    // Card borders (silver, yellow, gold, or colourful art) are brighter or more saturated than dark binder pockets
    return lum >= 78 || sat >= 30;
  };

  const rowCardFrac = new Array<number>(sh).fill(0);
  const colCardFrac = new Array<number>(sw).fill(0);
  for (let y = 0; y < sh; y++) {
    let hits = 0;
    for (let x = 0; x < sw; x++) {
      if (isCardPixel(x, y)) hits++;
    }
    rowCardFrac[y] = hits / sw;
  }
  for (let x = 0; x < sw; x++) {
    let hits = 0;
    for (let y = 0; y < sh; y++) {
      if (isCardPixel(x, y)) hits++;
    }
    colCardFrac[x] = hits / sh;
  }

  // Scan inward from each side while the outer strip is mostly dark binder plastic
  const maxFrac = options?.maxTrimFrac ?? 0.2;
  const maxTrimY = Math.floor(sh * maxFrac);
  const maxTrimX = Math.floor(sw * maxFrac);
  let top = 0;
  let bottom = sh - 1;
  let left = 0;
  let right = sw - 1;

  while (top < maxTrimY && rowCardFrac[top] < 0.42) top++;
  while (bottom > sh - 1 - maxTrimY && rowCardFrac[bottom] < 0.42) bottom--;
  while (left < maxTrimX && colCardFrac[left] < 0.42) left++;
  while (right > sw - 1 - maxTrimX && colCardFrac[right] < 0.42) right--;

  // Keep a tiny 1px buffer so card borders aren't over-trimmed
  top = Math.max(0, top - 1);
  bottom = Math.min(sh - 1, bottom + 1);
  left = Math.max(0, left - 1);
  right = Math.min(sw - 1, right + 1);

  const cropX = Math.floor((left / sw) * W);
  const cropY = Math.floor((top / sh) * H);
  const cropW = Math.min(W - cropX, Math.ceil(((right - left + 1) / sw) * W));
  const cropH = Math.min(H - cropY, Math.ceil(((bottom - top + 1) / sh) * H));

  const aspect = cropW / Math.max(1, cropH);
  if (
    cropW >= W * 0.52 &&
    cropH >= H * 0.52 &&
    aspect >= 0.5 &&
    aspect <= 0.94 &&
    (cropW < W * 0.98 || cropH < H * 0.98)
  ) {
    return sharp(pocketBuffer)
      .extract({ left: cropX, top: cropY, width: cropW, height: cropH })
      .toBuffer();
  }

  if (options?.fallbackInset === false) {
    return pocketBuffer;
  }

  // Fallback for binder slices: gentle 3% uniform inset
  const padX = Math.floor(W * 0.03);
  const padY = Math.floor(H * 0.03);
  return sharp(pocketBuffer)
    .extract({
      left: padX,
      top: padY,
      width: Math.max(2, W - padX * 2),
      height: Math.max(2, H - padY * 2),
    })
    .toBuffer();
}

/**
 * Slices an aligned binder-page photo into individual card crops (rows × cols),
 * using a slight outer bleed per pocket + per-pocket dark seam trimming so corner pockets
 * (top-left #1 and bottom-right #9) stay dead-aligned even with perspective/spine curvature.
 */
export async function sliceBinderPage(
  imageBuffer: Buffer,
  rows: number,
  cols: number
): Promise<SlicedBinderPocket[]> {
  const rotated = await sharp(imageBuffer).rotate().toBuffer();
  const meta = await sharp(rotated).metadata();
  const W = meta.width || 900;
  const H = meta.height || 1200;

  const cellW = W / cols;
  const cellH = H / rows;
  // 4% bleed overlap ensures slightly shifted corner cards aren't clipped before seam trimming
  const bleedX = Math.floor(cellW * 0.04);
  const bleedY = Math.floor(cellH * 0.04);

  const pockets: SlicedBinderPocket[] = [];
  let slotIndex = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const rawLeft = Math.max(0, Math.floor(c * cellW) - bleedX);
      const rawTop = Math.max(0, Math.floor(r * cellH) - bleedY);
      const rawRight = Math.min(W, Math.ceil((c + 1) * cellW) + bleedX);
      const rawBottom = Math.min(H, Math.ceil((r + 1) * cellH) + bleedY);
      const rawWidth = Math.max(2, rawRight - rawLeft);
      const rawHeight = Math.max(2, rawBottom - rawTop);

      const rawPocketBuf = await sharp(rotated)
        .extract({
          left: rawLeft,
          top: rawTop,
          width: rawWidth,
          height: rawHeight,
        })
        .toBuffer();

      const isEmpty = await isPocketLikelyEmpty(rawPocketBuf);
      const trimmedBuf = isEmpty
        ? rawPocketBuf
        : await trimBinderPocketToCard(rawPocketBuf);

      // Edge-preserving unsharp mask recovers text/art sharpness on f/1.6 lens corners
      const cropBuf = await sharp(trimmedBuf)
        .sharpen({ sigma: 1.25, m1: 1.0, m2: 2.2 })
        .jpeg({ quality: 92 })
        .toBuffer();

      const previewBuf = await sharp(cropBuf)
        .resize(320, 446, { fit: "cover" })
        .jpeg({ quality: 84 })
        .toBuffer();

      pockets.push({
        slotIndex,
        row: r,
        col: c,
        buffer: cropBuf,
        previewDataUrl: `data:image/jpeg;base64,${previewBuf.toString("base64")}`,
        isEmpty,
      });
      slotIndex += 1;
    }
  }

  return pockets;
}
