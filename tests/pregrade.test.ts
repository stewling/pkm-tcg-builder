import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  analyzeCardPreGrade,
  calculateGradingRoi,
  scoreCenteringRatios,
} from "@/lib/scanner/pregrade";

describe("Rough Pre-Grading Checker (Centering, Whitening & UK ROI)", () => {
  it("scores balanced centering as Gem Mint and heavy off-center skew lower", () => {
    expect(scoreCenteringRatios(50, 50).score).toBe(10);
    expect(scoreCenteringRatios(52, 48).score).toBe(10);
    expect(scoreCenteringRatios(58, 50).score).toBe(9);
    expect(scoreCenteringRatios(64, 50).score).toBe(8);
    expect(scoreCenteringRatios(72, 50).score).toBe(6);
  });

  it("measures symmetric vs off-center card borders accurately from card imagery", async () => {
    // Symmetric silver border (18px on all 4 sides of 315x440 card -> ~50/50)
    const centeredSvg = `
      <svg width="315" height="440" xmlns="http://www.w3.org/2000/svg">
        <rect width="315" height="440" fill="#cbd5e1"/>
        <rect x="18" y="18" width="279" height="404" fill="#1d4ed8"/>
        <rect x="34" y="60" width="247" height="150" fill="#facc15"/>
      </svg>
    `;
    // Heavily off-center left-to-right (34px left border, 10px right border -> ~77/23)
    const offCenterSvg = `
      <svg width="315" height="440" xmlns="http://www.w3.org/2000/svg">
        <rect width="315" height="440" fill="#cbd5e1"/>
        <rect x="34" y="18" width="271" height="404" fill="#1d4ed8"/>
        <rect x="50" y="60" width="240" height="150" fill="#facc15"/>
      </svg>
    `;

    const [centeredBuf, offCenterBuf] = await Promise.all([
      sharp(Buffer.from(centeredSvg)).jpeg({ quality: 92 }).toBuffer(),
      sharp(Buffer.from(offCenterSvg)).jpeg({ quality: 92 }).toBuffer(),
    ]);

    const centeredReport = await analyzeCardPreGrade(centeredBuf, null, {
      skipAutoCrop: true,
    });
    const offCenterReport = await analyzeCardPreGrade(offCenterBuf, null, {
      skipAutoCrop: true,
    });

    expect(centeredReport.centering.score).toBeGreaterThanOrEqual(9.5);
    expect(Math.abs(centeredReport.centering.lrLeftPct - 50)).toBeLessThanOrEqual(4);
    expect(offCenterReport.centering.lrLeftPct).toBeGreaterThan(62);
    expect(offCenterReport.centering.score).toBeLessThanOrEqual(8);
  });

  it("detects corner whitening on dark-blue card backs vs clean backs", async () => {
    const cleanFrontSvg = `
      <svg width="315" height="440" xmlns="http://www.w3.org/2000/svg">
        <rect width="315" height="440" fill="#cbd5e1"/>
        <rect x="18" y="18" width="279" height="404" fill="#ef4444"/>
      </svg>
    `;
    const cleanBackSvg = `
      <svg width="315" height="440" xmlns="http://www.w3.org/2000/svg">
        <rect width="315" height="440" fill="#1e3a8a"/>
        <rect x="20" y="20" width="275" height="400" fill="#2563eb"/>
      </svg>
    `;
    // Simulated white corner chipping on Bottom-Right & Top-Left of a dark-blue back
    const wornBackSvg = `
      <svg width="315" height="440" xmlns="http://www.w3.org/2000/svg">
        <rect width="315" height="440" fill="#1e3a8a"/>
        <rect x="20" y="20" width="275" height="400" fill="#2563eb"/>
        <rect x="4" y="4" width="16" height="16" fill="#f8fafc"/>
        <rect x="295" y="420" width="16" height="16" fill="#f8fafc"/>
      </svg>
    `;

    const [frontBuf, cleanBackBuf, wornBackBuf] = await Promise.all([
      sharp(Buffer.from(cleanFrontSvg)).jpeg({ quality: 92 }).toBuffer(),
      sharp(Buffer.from(cleanBackSvg)).jpeg({ quality: 92 }).toBuffer(),
      sharp(Buffer.from(wornBackSvg)).jpeg({ quality: 92 }).toBuffer(),
    ]);

    const cleanReport = await analyzeCardPreGrade(frontBuf, cleanBackBuf, {
      skipAutoCrop: true,
    });
    const wornReport = await analyzeCardPreGrade(frontBuf, wornBackBuf, {
      skipAutoCrop: true,
    });

    expect(cleanReport.whitening.usedBackImage).toBe(true);
    expect(cleanReport.whitening.cornersScore).toBe(10);
    expect(wornReport.whitening.cornersScore).toBeLessThanOrEqual(7);
    expect(
      wornReport.whitening.corners.find((c) => c.corner === "Bottom-Right")
        ?.status
    ).toBe("Noticeable Wear");
  });

  it("calculates UK grading ROI verdicts cleanly for high-value vs bulk cards", () => {
    const chase = calculateGradingRoi({
      rawGbp: 80,
      feeGbp: 15,
      overallScore: 9.6,
    });
    expect(chase.verdict).toBe("Worth Grading");
    expect(chase.profitAt10Gbp).toBeGreaterThan(100);

    const bulk = calculateGradingRoi({
      rawGbp: 2.5,
      feeGbp: 15,
      overallScore: 9.5,
    });
    expect(bulk.verdict).toBe("Keep Raw / Binder");
    expect(bulk.profitAt10Gbp).toBeLessThan(0);
  });
});
