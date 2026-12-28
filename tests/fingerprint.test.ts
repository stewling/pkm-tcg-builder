import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  computeVisualFingerprint,
  hammingDistanceHex,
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
});
