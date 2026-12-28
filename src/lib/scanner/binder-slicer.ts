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

  for (let i = 0; i < data.length; i += 3) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    sumLum += lum;
    sumLumSq += lum * lum;
    sumSat += sat;
  }

  const meanLum = sumLum / n;
  const variance = Math.max(0, sumLumSq / n - meanLum * meanLum);
  const stdDev = Math.sqrt(variance);
  const meanSat = sumSat / n;

  // Empty binder pockets (matte black, dark plastic, white table) have very low variance and saturation
  return stdDev < 17 && meanSat < 14;
}

/**
 * Slices an aligned binder-page photo into individual card crops (rows × cols),
 * applying a subtle inner margin inset so plastic binder seams aren't included in each card crop.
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
  // 3% inner trim inside each cell removes dark binder pocket divider seams while keeping card titles intact
  const padX = Math.floor(cellW * 0.03);
  const padY = Math.floor(cellH * 0.03);

  const pockets: SlicedBinderPocket[] = [];
  let slotIndex = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const left = Math.max(0, Math.min(W - 2, Math.floor(c * cellW) + padX));
      const top = Math.max(0, Math.min(H - 2, Math.floor(r * cellH) + padY));
      const width = Math.max(
        2,
        Math.min(W - left, Math.floor(cellW) - padX * 2)
      );
      const height = Math.max(
        2,
        Math.min(H - top, Math.floor(cellH) - padY * 2)
      );

      const cropBuf = await sharp(rotated)
        .extract({ left, top, width, height })
        .sharpen({ sigma: 1.0 })
        .jpeg({ quality: 92 })
        .toBuffer();

      const [isEmpty, previewBuf] = await Promise.all([
        isPocketLikelyEmpty(cropBuf),
        sharp(cropBuf)
          .resize(320, 446, { fit: "cover" })
          .jpeg({ quality: 84 })
          .toBuffer(),
      ]);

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
