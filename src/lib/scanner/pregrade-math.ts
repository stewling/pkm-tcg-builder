export interface CenteringMetrics {
  leftBorderPct: number; // % of card width
  rightBorderPct: number;
  topBorderPct: number; // % of card height
  bottomBorderPct: number;
  lrLeftPct: number; // e.g. 49 (out of 100)
  lrRightPct: number; // e.g. 51 (out of 100)
  tbTopPct: number; // e.g. 48 (out of 100)
  tbBottomPct: number; // e.g. 52 (out of 100)
  score: number; // 1..10
  gradeLabel: string; // e.g. "Gem Mint (10)" | "Mint (9)" | "NM-MT (8)" | "Off-Center (≤6)"
}

export interface CornerIssue {
  corner: "Top-Left" | "Top-Right" | "Bottom-Left" | "Bottom-Right";
  whitenessPct: number;
  status: "Clean" | "Minor Whitening" | "Noticeable Wear";
}

export interface EdgeIssue {
  edge: "Top" | "Bottom" | "Left" | "Right";
  whitenessPct: number;
  status: "Clean" | "Minor Whitening" | "Noticeable Wear";
}

export interface WhiteningMetrics {
  cornersScore: number; // 1..10
  edgesScore: number; // 1..10
  usedBackImage: boolean;
  corners: CornerIssue[];
  edges: EdgeIssue[];
}

export interface PreGradeAnalysis {
  centering: CenteringMetrics;
  whitening: WhiteningMetrics;
  glareWarning: boolean;
  overallScore: number; // 1..10
  estimatedGradeBand: string; // e.g. "9 – 10 Candidate"
  summary: string;
  notes: string[];
  frontCroppedPreview: string;
  backCroppedPreview: string | null;
}

export interface GradingRoiEstimate {
  rawGbp: number;
  feeGbp: number;
  estGrade10Gbp: number;
  estGrade9Gbp: number;
  estGrade8Gbp: number;
  profitAt10Gbp: number;
  profitAt9Gbp: number;
  verdict: "Worth Grading" | "Grade Only If 10 / PC" | "Keep Raw / Binder";
  verdictDetail: string;
}

export const UK_GRADING_SERVICES: Array<{
  id: string;
  name: string;
  defaultFeeGbp: number;
  note: string;
}> = [
  { id: "ACE", name: "ACE UK", defaultFeeGbp: 15, note: "Standard UK" },
  { id: "CGC", name: "CGC", defaultFeeGbp: 18, note: "UK Submitter" },
  { id: "PSA", name: "PSA UK", defaultFeeGbp: 22, note: "Bulk Middleman" },
  { id: "BGS", name: "BGS", defaultFeeGbp: 28, note: "Subgrades" },
];

/**
 * Scores Left/Right and Top/Bottom centering percentages against PSA/ACE/CGC standards.
 */
export function scoreCenteringRatios(
  lrLeftPct: number,
  tbTopPct: number
): { score: number; gradeLabel: string } {
  const lrMax = Math.max(lrLeftPct, 100 - lrLeftPct);
  const tbMax = Math.max(tbTopPct, 100 - tbTopPct);
  const worst = Math.max(lrMax, tbMax);

  if (worst <= 53) return { score: 10, gradeLabel: "Gem Mint (10)" };
  if (worst <= 55.5)
    return { score: 9.5, gradeLabel: "Gem Mint Borderline (9–10)" };
  if (worst <= 60) return { score: 9, gradeLabel: "Mint (9)" };
  if (worst <= 65) return { score: 8, gradeLabel: "NM-MT (8)" };
  if (worst <= 70) return { score: 7, gradeLabel: "Near Mint (7)" };
  return { score: 6, gradeLabel: "Off-Center (≤6)" };
}

/**
 * Computes CenteringMetrics from 4 border percentages (used for both auto-measure & live slider adjustment).
 */
export function computeCenteringFromBorders(
  leftBorderPct: number,
  rightBorderPct: number,
  topBorderPct: number,
  bottomBorderPct: number
): CenteringMetrics {
  const lrTotal = Math.max(0.2, leftBorderPct + rightBorderPct);
  const tbTotal = Math.max(0.2, topBorderPct + bottomBorderPct);
  const lrLeftPct = Math.round((leftBorderPct / lrTotal) * 100);
  const lrRightPct = 100 - lrLeftPct;
  const tbTopPct = Math.round((topBorderPct / tbTotal) * 100);
  const tbBottomPct = 100 - tbTopPct;
  const { score, gradeLabel } = scoreCenteringRatios(lrLeftPct, tbTopPct);

  return {
    leftBorderPct: Number(leftBorderPct.toFixed(1)),
    rightBorderPct: Number(rightBorderPct.toFixed(1)),
    topBorderPct: Number(topBorderPct.toFixed(1)),
    bottomBorderPct: Number(bottomBorderPct.toFixed(1)),
    lrLeftPct,
    lrRightPct,
    tbTopPct,
    tbBottomPct,
    score,
    gradeLabel,
  };
}

/**
 * Rough UK Grading Value & ROI calculator using live UK raw price + grading service fee.
 */
export function calculateGradingRoi(params: {
  rawGbp: number;
  feeGbp: number;
  overallScore: number;
  grade10Multiplier?: number;
  grade9Multiplier?: number;
}): GradingRoiEstimate {
  const rawGbp = Math.max(0, Number(params.rawGbp) || 0);
  const feeGbp = Math.max(0, Number(params.feeGbp) || 0);
  const m10 = params.grade10Multiplier ?? 3.0;
  const m9 = params.grade9Multiplier ?? 1.25;

  const estGrade10Gbp = Number((rawGbp * m10).toFixed(2));
  const estGrade9Gbp = Number((rawGbp * m9).toFixed(2));
  const estGrade8Gbp = Number((rawGbp * 0.92).toFixed(2));

  const profitAt10Gbp = Number((estGrade10Gbp - rawGbp - feeGbp).toFixed(2));
  const profitAt9Gbp = Number((estGrade9Gbp - rawGbp - feeGbp).toFixed(2));

  let verdict: GradingRoiEstimate["verdict"];
  let verdictDetail: string;

  if (rawGbp <= 0) {
    verdict = "Keep Raw / Binder";
    verdictDetail =
      "Enter a rough UK Raw £ value to see if grading fees are covered.";
  } else if (params.overallScore >= 9.0 && profitAt10Gbp >= 20) {
    verdict = "Worth Grading";
    verdictDetail =
      profitAt9Gbp >= 0
        ? `Even a Grade 9 roughly breaks even (+£${profitAt9Gbp.toFixed(2)}), and a Grade 10 could net ~+£${profitAt10Gbp.toFixed(2)}.`
        : `Strong upside at Grade 10 (~+£${profitAt10Gbp.toFixed(2)}), though a Grade 9 would be ~£${Math.abs(profitAt9Gbp).toFixed(2)} below break-even.`;
  } else if (profitAt10Gbp >= 10 && params.overallScore >= 8.0) {
    verdict = "Grade Only If 10 / PC";
    verdictDetail = `Only profitable if it hits a 10 (~+£${profitAt10Gbp.toFixed(2)}). Great for Personal Collection protection, risky for flipping.`;
  } else {
    verdict = "Keep Raw / Binder";
    verdictDetail = `At £${rawGbp.toFixed(2)} raw and £${feeGbp.toFixed(2)} grading fee, the submission cost outweighs the expected graded premium — best kept raw unless it's a personal favourite.`;
  }

  return {
    rawGbp,
    feeGbp,
    estGrade10Gbp,
    estGrade9Gbp,
    estGrade8Gbp,
    profitAt10Gbp,
    profitAt9Gbp,
    verdict,
    verdictDetail,
  };
}
