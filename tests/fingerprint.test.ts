import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  computeThumbPatch,
  computeVisualFingerprint,
  hammingDistanceHex,
  scoreThumbTemplateMatch,
  scoreVisualMatch,
} from "@/lib/scanner/fingerprint";

describe("Local Visual Card Fingerprinting (Tier 1 Offline Scanner)", () => {
  it("scores identical card artwork near 1.0 and distinct artwork significantly lower", async () => {
    // Generate synthetic gradient card A (red-to-yellow horizontal)
    const width = 252;
    const height = 352;
    const bufA = Buffer.alloc(width * height * 3);
    const bufB = Buffer.alloc(width * height * 3);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 3;
        bufA[idx] = Math.min(255, Math.floor((x / width) * 255));
        bufA[idx + 1] = Math.min(255, Math.floor((y / height) * 180));
        bufA[idx + 2] = 30;

        bufB[idx] = 20;
        bufB[idx + 1] = Math.min(255, Math.floor(((width - x) / width) * 255));
        bufB[idx + 2] = Math.min(255, Math.floor(((height - y) / height) * 255));
      }
    }

    const imgA = await sharp(bufA, { raw: { width, height, channels: 3 } })
      .jpeg({ quality: 90 })
      .toBuffer();
    const imgACompressed = await sharp(imgA).jpeg({ quality: 60 }).toBuffer();
    const imgB = await sharp(bufB, { raw: { width, height, channels: 3 } })
      .jpeg({ quality: 90 })
      .toBuffer();

    const fpA = await computeVisualFingerprint(imgA);
    const fpAComp = await computeVisualFingerprint(imgACompressed);
    const fpB = await computeVisualFingerprint(imgB);

    expect(fpA.fullPhash).toHaveLength(16);
    expect(fpA.artPhash).toHaveLength(16);
    expect(fpA.colorHistogram).toHaveLength(24);
    expect(hammingDistanceHex(fpA.fullPhash, fpA.fullPhash)).toBe(0);

    const sameScore = scoreVisualMatch(fpA, fpAComp);
    const diffScore = scoreVisualMatch(fpA, fpB);

    expect(sameScore).toBeGreaterThan(0.85);
    expect(diffScore).toBeLessThan(0.35);
  });

  it("strongly penalizes opposite card colours (e.g. Purple Psychic vs Green Grass)", async () => {
    const purpleCard = await sharp(
      Buffer.from(`
        <svg width="252" height="352" xmlns="http://www.w3.org/2000/svg">
          <rect width="252" height="352" fill="#9333ea"/>
          <rect x="20" y="42" width="212" height="144" fill="#c084fc"/>
          <circle cx="126" cy="114" r="45" fill="#581c87"/>
        </svg>
      `)
    )
      .jpeg()
      .toBuffer();

    const greenCard = await sharp(
      Buffer.from(`
        <svg width="252" height="352" xmlns="http://www.w3.org/2000/svg">
          <rect width="252" height="352" fill="#16a34a"/>
          <rect x="20" y="42" width="212" height="144" fill="#86efac"/>
          <circle cx="126" cy="114" r="45" fill="#14532d"/>
        </svg>
      `)
    )
      .jpeg()
      .toBuffer();

    const fpPurple = await computeVisualFingerprint(purpleCard);
    const fpGreen = await computeVisualFingerprint(greenCard);
    // Even with identical geometric shapes, opposite colours must NOT high-match
    expect(scoreVisualMatch(fpPurple, fpGreen)).toBeLessThan(0.5);
  });

  it("matches sleeved glare-washed cards via glare-invariant ZNCC while rejecting different printings", async () => {
    // Card A: Silver-border modern Pikachu-like card (blue sky + yellow lower stamp)
    const modernCardSvg = `
      <svg width="252" height="352" xmlns="http://www.w3.org/2000/svg">
        <rect width="252" height="352" fill="#cbd5e1"/>
        <rect x="12" y="12" width="228" height="328" fill="#fef08a"/>
        <rect x="20" y="42" width="212" height="144" fill="#38bdf8"/>
        <circle cx="126" cy="114" r="42" fill="#eab308"/>
        <circle cx="126" cy="240" r="38" fill="#1e293b"/>
      </svg>
    `;
    // Simulated glossy binder sleeve glare wash (lower contrast + white haze across Card A)
    const glaredModernSvg = `
      <svg width="252" height="352" xmlns="http://www.w3.org/2000/svg">
        <rect width="252" height="352" fill="#cbd5e1"/>
        <rect x="12" y="12" width="228" height="328" fill="#fef08a"/>
        <rect x="20" y="42" width="212" height="144" fill="#38bdf8"/>
        <circle cx="126" cy="114" r="42" fill="#eab308"/>
        <circle cx="126" cy="240" r="38" fill="#1e293b"/>
        <rect width="252" height="352" fill="#ffffff" fill-opacity="0.38"/>
      </svg>
    `;
    // Card B: Classic yellow-border different artwork printing
    const classicCardSvg = `
      <svg width="252" height="352" xmlns="http://www.w3.org/2000/svg">
        <rect width="252" height="352" fill="#facc15"/>
        <rect x="14" y="14" width="224" height="324" fill="#fef9c3"/>
        <rect x="20" y="42" width="212" height="144" fill="#dc2626"/>
        <rect x="40" y="60" width="90" height="110" fill="#16a34a"/>
        <rect x="22" y="210" width="208" height="110" fill="#fde047"/>
      </svg>
    `;

    const [modernBuf, glaredBuf, classicBuf] = await Promise.all([
      sharp(Buffer.from(modernCardSvg)).jpeg({ quality: 90 }).toBuffer(),
      sharp(Buffer.from(glaredModernSvg)).jpeg({ quality: 85 }).toBuffer(),
      sharp(Buffer.from(classicCardSvg)).jpeg({ quality: 90 }).toBuffer(),
    ]);

    const [modernPatch, glaredPatch, classicPatch] = await Promise.all([
      computeThumbPatch(modernBuf),
      computeThumbPatch(glaredBuf),
      computeThumbPatch(classicBuf),
    ]);

    const sameWithGlare = scoreThumbTemplateMatch(glaredPatch, modernPatch);
    const diffPrinting = scoreThumbTemplateMatch(glaredPatch, classicPatch);

    expect(sameWithGlare).toBeGreaterThan(0.85);
    expect(diffPrinting).toBeLessThan(0.45);
    expect(sameWithGlare - diffPrinting).toBeGreaterThan(0.45);
  });
});
