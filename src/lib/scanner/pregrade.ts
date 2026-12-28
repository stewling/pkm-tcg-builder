import sharp from "sharp";
import { autoCropCardBuffer } from "@/lib/scanner/fingerprint";
import {
  calculateGradingRoi,
  computeCenteringFromBorders,
  scoreCenteringRatios,
  type CenteringMetrics,
  type CornerIssue,
  type EdgeIssue,
  type GradingRoiEstimate,
  type PreGradeAnalysis,
  type WhiteningMetrics,
} from "@/lib/scanner/pregrade-math";

export {
  calculateGradingRoi,
  computeCenteringFromBorders,
  scoreCenteringRatios,
  type CenteringMetrics,
  type CornerIssue,
  type EdgeIssue,
  type GradingRoiEstimate,
  type PreGradeAnalysis,
  type WhiteningMetrics,
};

const NORM_W = 315;
const NORM_H = 440;

/**
 * Measures the 4 outer border widths on a cropped normalized card (315x440) by tracking
 * colour/luminance departure from each outer border strip into the inner printed frame.
 */
function measureBordersFromRgb(
  rgb: Uint8Array,
  w: number,
  h: number
): CenteringMetrics {
  const getPixel = (x: number, y: number): [number, number, number] => {
    const cx = Math.max(0, Math.min(w - 1, x));
    const cy = Math.max(0, Math.min(h - 1, y));
    const i = (cy * w + cx) * 3;
    return [rgb[i], rgb[i + 1], rgb[i + 2]];
  };

  // Scan along the middle 50% of each edge so rounded corners don't skew border thickness
  const measureSide = (
    side: "left" | "right" | "top" | "bottom"
  ): number => {
    const isHoriz = side === "left" || side === "right";
    const maxDepth = Math.floor((isHoriz ? w : h) * 0.14);
    const minDepth = Math.max(3, Math.floor((isHoriz ? w : h) * 0.02));
    const spanStart = Math.floor((isHoriz ? h : w) * 0.25);
    const spanEnd = Math.floor((isHoriz ? h : w) * 0.75);
    const spanLen = Math.max(1, spanEnd - spanStart);

    // Build average RGB profile for each inward depth step d = 0..maxDepth
    const profile: Array<[number, number, number]> = [];
    for (let d = 0; d <= maxDepth; d++) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      for (let s = spanStart; s < spanEnd; s++) {
        const [r, g, b] =
          side === "left"
            ? getPixel(d, s)
            : side === "right"
              ? getPixel(w - 1 - d, s)
              : side === "top"
                ? getPixel(s, d)
                : getPixel(s, h - 1 - d);
        rSum += r;
        gSum += g;
        bSum += b;
      }
      profile.push([rSum / spanLen, gSum / spanLen, bSum / spanLen]);
    }

    // Reference border colour sampled just inside the very outer edge (d = 2..4 avoids 1px edge bevel)
    const refStart = Math.min(2, maxDepth);
    const refEnd = Math.min(5, maxDepth);
    let refR = 0;
    let refG = 0;
    let refB = 0;
    const refN = Math.max(1, refEnd - refStart + 1);
    for (let d = refStart; d <= refEnd; d++) {
      refR += profile[d][0];
      refG += profile[d][1];
      refB += profile[d][2];
    }
    refR /= refN;
    refG /= refN;
    refB /= refN;

    // Look for the first clear step-change from uniform border into inner card frame
    let bestTransition = Math.floor((isHoriz ? w : h) * 0.055);
    let maxGrad = 0;

    for (let d = minDepth; d < maxDepth - 1; d++) {
      const [r0, g0, b0] = profile[d];
      const [r1, g1, b1] = profile[d + 1];
      const stepGrad =
        Math.abs(r1 - r0) + Math.abs(g1 - g0) + Math.abs(b1 - b0);
      const distFromRef =
        Math.abs(r1 - refR) + Math.abs(g1 - refG) + Math.abs(b1 - refB);

      // Strong colour departure from border signals the inner frame line
      if (distFromRef > 38 && stepGrad > 14) {
        return d + 1;
      }
      if (stepGrad > maxGrad) {
        maxGrad = stepGrad;
        bestTransition = d + 1;
      }
    }

    return bestTransition;
  };

  const leftPx = measureSide("left");
  const rightPx = measureSide("right");
  const topPx = measureSide("top");
  const bottomPx = measureSide("bottom");

  const leftBorderPct = (leftPx / w) * 100;
  const rightBorderPct = (rightPx / w) * 100;
  const topBorderPct = (topPx / h) * 100;
  const bottomBorderPct = (bottomPx / h) * 100;

  return computeCenteringFromBorders(
    leftBorderPct,
    rightBorderPct,
    topBorderPct,
    bottomBorderPct
  );
}

/**
 * Inspects all 4 corners and 4 edges for bright low-saturation white/chipped edge specks
 * relative to the inner border colour (works best on the dark-blue Pokémon card back,
 * and also checks front borders cleanly).
 */
function measureWhiteningFromRgb(
  rgb: Uint8Array,
  w: number,
  h: number,
  isBackImage: boolean
): WhiteningMetrics {
  const getPixel = (x: number, y: number): [number, number, number] => {
    const cx = Math.max(0, Math.min(w - 1, x));
    const cy = Math.max(0, Math.min(h - 1, y));
    const i = (cy * w + cx) * 3;
    return [rgb[i], rgb[i + 1], rgb[i + 2]];
  };

  // Sample inner border baseline colour around a 4% inset ring
  const insetX = Math.floor(w * 0.04);
  const insetY = Math.floor(h * 0.04);
  let baseLumSum = 0;
  let baseSatSum = 0;
  let baseN = 0;
  for (let x = insetX; x < w - insetX; x += 4) {
    for (const y of [insetY, h - 1 - insetY]) {
      const [r, g, b] = getPixel(x, y);
      baseLumSum += 0.299 * r + 0.587 * g + 0.114 * b;
      baseSatSum += Math.max(r, g, b) - Math.min(r, g, b);
      baseN++;
    }
  }
  const baseLum = baseLumSum / Math.max(1, baseN);
  const baseSat = baseSatSum / Math.max(1, baseN);
  // Dark/saturated borders (classic yellow, blue back) reveal whitening cleanly; light silver borders require stricter bright-chip detection
  const isDarkOrColouredBorder = isBackImage || baseLum < 155 || baseSat > 45;

  const isWhiteningPixel = (r: number, g: number, b: number): boolean => {
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    if (isDarkOrColouredBorder) {
      // Bright neutral-white chip standing out against blue/yellow/dark border
      return lum > Math.max(175, baseLum + 48) && sat < 58;
    }
    // Light silver border: only flag stark pure-white frayed specks
    return lum > Math.max(232, baseLum + 32) && sat < 24;
  };

  const scanRectWhitening = (
    x0: number,
    y0: number,
    x1: number,
    y1: number
  ): number => {
    let whiteHits = 0;
    let total = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const [r, g, b] = getPixel(x, y);
        if (isWhiteningPixel(r, g, b)) whiteHits++;
        total++;
      }
    }
    return Number(((whiteHits / Math.max(1, total)) * 100).toFixed(1));
  };

  const cSize = Math.floor(w * 0.08);
  const eDepth = Math.max(4, Math.floor(w * 0.025));

  // Skip the outermost 2px extreme rounded tip (where tabletop background may peek in)
  const cornerDefs: Array<{
    corner: CornerIssue["corner"];
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  }> = [
    { corner: "Top-Left", x0: 3, y0: 3, x1: cSize, y1: cSize },
    { corner: "Top-Right", x0: w - cSize, y0: 3, x1: w - 3, y1: cSize },
    { corner: "Bottom-Left", x0: 3, y0: h - cSize, x1: cSize, y1: h - 3 },
    { corner: "Bottom-Right", x0: w - cSize, y0: h - cSize, x1: w - 3, y1: h - 3 },
  ];

  const corners: CornerIssue[] = cornerDefs.map((d) => {
    const pct = scanRectWhitening(d.x0, d.y0, d.x1, d.y1);
    const status: CornerIssue["status"] =
      pct >= 10 ? "Noticeable Wear" : pct >= 3.2 ? "Minor Whitening" : "Clean";
    return { corner: d.corner, whitenessPct: pct, status };
  });

  const edgeDefs: Array<{
    edge: EdgeIssue["edge"];
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  }> = [
    { edge: "Top", x0: cSize, y0: 2, x1: w - cSize, y1: 2 + eDepth },
    { edge: "Bottom", x0: cSize, y0: h - 2 - eDepth, x1: w - cSize, y1: h - 2 },
    { edge: "Left", x0: 2, y0: cSize, x1: 2 + eDepth, y1: h - cSize },
    { edge: "Right", x0: w - 2 - eDepth, y0: cSize, x1: w - 2, y1: h - cSize },
  ];

  const edges: EdgeIssue[] = edgeDefs.map((d) => {
    const pct = scanRectWhitening(d.x0, d.y0, d.x1, d.y1);
    const status: EdgeIssue["status"] =
      pct >= 9 ? "Noticeable Wear" : pct >= 3.0 ? "Minor Whitening" : "Clean";
    return { edge: d.edge, whitenessPct: pct, status };
  });

  const maxCorner = Math.max(...corners.map((c) => c.whitenessPct));
  const avgCorner =
    corners.reduce((s, c) => s + c.whitenessPct, 0) / corners.length;
  const maxEdge = Math.max(...edges.map((e) => e.whitenessPct));
  const avgEdge = edges.reduce((s, e) => s + e.whitenessPct, 0) / edges.length;

  const scoreFromWear = (maxPct: number, avgPct: number): number => {
    if (maxPct < 2.2 && avgPct < 1.2) return 10;
    if (maxPct < 5.0 && avgPct < 2.5) return 9;
    if (maxPct < 10.5 && avgPct < 5.0) return 8;
    if (maxPct < 18.0) return 7;
    if (maxPct < 28.0) return 6;
    return 5;
  };

  return {
    cornersScore: scoreFromWear(maxCorner, avgCorner),
    edgesScore: scoreFromWear(maxEdge, avgEdge),
    usedBackImage: isBackImage,
    corners,
    edges,
  };
}

function detectHeavyGlare(rgb: Uint8Array): boolean {
  const totalPixels = rgb.length / 3;
  let blownOut = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    if (rgb[i] >= 246 && rgb[i + 1] >= 246 && rgb[i + 2] >= 246) {
      blownOut++;
    }
  }
  return blownOut / Math.max(1, totalPixels) > 0.14;
}

/**
 * Runs a full rough local pre-grading inspection on a card's front photo
 * (and optional back photo, which gives much more reliable blue-border whitening detection).
 */
export async function analyzeCardPreGrade(
  frontBuffer: Buffer,
  backBuffer?: Buffer | null,
  options?: { skipAutoCrop?: boolean }
): Promise<PreGradeAnalysis> {
  const frontCropped = options?.skipAutoCrop
    ? await sharp(frontBuffer).rotate().toBuffer()
    : await autoCropCardBuffer(frontBuffer);

  const [frontNormRaw, frontPreviewBuf] = await Promise.all([
    sharp(frontCropped)
      .resize(NORM_W, NORM_H, { fit: "fill" })
      .removeAlpha()
      .raw()
      .toBuffer(),
    sharp(frontCropped)
      .resize(420, 586, { fit: "fill" })
      .jpeg({ quality: 88 })
      .toBuffer(),
  ]);

  const frontRgb = new Uint8Array(
    frontNormRaw.buffer,
    frontNormRaw.byteOffset,
    frontNormRaw.byteLength
  );

  const centering = measureBordersFromRgb(frontRgb, NORM_W, NORM_H);
  const glareWarning = detectHeavyGlare(frontRgb);

  let whitening: WhiteningMetrics;
  let backCroppedPreview: string | null = null;

  if (backBuffer && backBuffer.length > 100) {
    const backCropped = options?.skipAutoCrop
      ? await sharp(backBuffer).rotate().toBuffer()
      : await autoCropCardBuffer(backBuffer);

    const [backNormRaw, backPrevBuf] = await Promise.all([
      sharp(backCropped)
        .resize(NORM_W, NORM_H, { fit: "fill" })
        .removeAlpha()
        .raw()
        .toBuffer(),
      sharp(backCropped)
        .resize(420, 586, { fit: "fill" })
        .jpeg({ quality: 88 })
        .toBuffer(),
    ]);

    const backRgb = new Uint8Array(
      backNormRaw.buffer,
      backNormRaw.byteOffset,
      backNormRaw.byteLength
    );
    whitening = measureWhiteningFromRgb(backRgb, NORM_W, NORM_H, true);
    backCroppedPreview = `data:image/jpeg;base64,${backPrevBuf.toString("base64")}`;
  } else {
    whitening = measureWhiteningFromRgb(frontRgb, NORM_W, NORM_H, false);
  }

  // Overall rough grade is bottlenecked by the lowest sub-category (just like PSA/ACE/CGC)
  const minSub = Math.min(
    centering.score,
    whitening.cornersScore,
    whitening.edgesScore
  );
  const avgSub =
    (centering.score + whitening.cornersScore + whitening.edgesScore) / 3;
  const overallScore = Number(
    Math.min(10, Math.max(5, minSub * 0.65 + avgSub * 0.35)).toFixed(1)
  );

  let estimatedGradeBand = "Binder Copy (≤7)";
  let summary =
    "Visible centering skew or edge/corner wear detected — likely best kept raw for your binder.";
  if (overallScore >= 9.4) {
    estimatedGradeBand = "9 – 10 Candidate";
    summary =
      "Strong centering and clean visible borders! Worth a close physical surface check under bright light before submitting.";
  } else if (overallScore >= 8.5) {
    estimatedGradeBand = "8 – 9 Candidate";
    summary =
      "Solid Mint contender with slight centering or minor edge softness. Check if a Grade 9 still covers your grading fee.";
  } else if (overallScore >= 7.5) {
    estimatedGradeBand = "7 – 8 Candidate";
    summary =
      "Noticeable centering offset or corner/edge whitening — generally only grade if it's a high-value vintage chase or personal favourite.";
  }

  const notes: string[] = [];
  if (!whitening.usedBackImage) {
    notes.push(
      "Tip: Add a Back photo too — whitening stands out much more clearly on the dark-blue Pokémon back border than on modern silver fronts."
    );
  }
  if (glareWarning) {
    notes.push(
      "Bright glare spotted in photo — tilt the card slightly or remove from plastic sleeve for a cleaner edge & border check."
    );
  }
  const flaggedCorners = whitening.corners.filter((c) => c.status !== "Clean");
  if (flaggedCorners.length > 0) {
    notes.push(
      `Check corners physically: ${flaggedCorners.map((c) => `${c.corner} (${c.status})`).join(", ")}.`
    );
  }
  const flaggedEdges = whitening.edges.filter((e) => e.status !== "Clean");
  if (flaggedEdges.length > 0) {
    notes.push(
      `Check edges physically: ${flaggedEdges.map((e) => `${e.edge} (${e.status})`).join(", ")}.`
    );
  }
  notes.push(
    "Rough photo guide only: hairline holo scratches, print lines, roller marks, and micro-dents cannot be reliably seen in a phone photo."
  );

  return {
    centering,
    whitening,
    glareWarning,
    overallScore,
    estimatedGradeBand,
    summary,
    notes,
    frontCroppedPreview: `data:image/jpeg;base64,${frontPreviewBuf.toString("base64")}`,
    backCroppedPreview,
  };
}
