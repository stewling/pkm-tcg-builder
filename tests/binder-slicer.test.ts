import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  isPocketLikelyEmpty,
  parseBinderLayout,
  sliceBinderPage,
  trimBinderPocketToCard,
} from "@/lib/scanner/binder-slicer";

describe("Binder Page Slicer & Empty Pocket Detection", () => {
  it("parses supported binder layouts and defaults cleanly to 3x3", () => {
    expect(parseBinderLayout("3x3")).toMatchObject({ rows: 3, cols: 3 });
    expect(parseBinderLayout("2x2")).toMatchObject({ rows: 2, cols: 2 });
    expect(parseBinderLayout("3x4")).toMatchObject({ rows: 4, cols: 3 });
    expect(parseBinderLayout("unknown")).toMatchObject({ rows: 3, cols: 3 });
  });

  it("distinguishes empty dark binder pockets from colourful cards", async () => {
    const emptyPocket = await sharp({
      create: {
        width: 200,
        height: 280,
        channels: 3,
        background: { r: 24, g: 24, b: 28 },
      },
    })
      .jpeg()
      .toBuffer();

    const colorfulCardSvg = `
      <svg width="200" height="280" xmlns="http://www.w3.org/2000/svg">
        <rect width="200" height="280" fill="#facc15"/>
        <rect x="14" y="34" width="172" height="110" fill="#ef4444"/>
        <circle cx="100" cy="88" r="36" fill="#38bdf8"/>
        <rect x="18" y="165" width="164" height="90" fill="#ffffff"/>
      </svg>
    `;
    const cardPocket = await sharp(Buffer.from(colorfulCardSvg))
      .jpeg()
      .toBuffer();

    expect(await isPocketLikelyEmpty(emptyPocket)).toBe(true);
    expect(await isPocketLikelyEmpty(cardPocket)).toBe(false);
  });

  it("slices a 3x3 binder page into 9 slots and flags empty pockets", async () => {
    // Build a 600x840 synthetic 3x3 page where top-left pocket has a colourful card and rest are empty dark pockets
    const svg = `
      <svg width="600" height="840" xmlns="http://www.w3.org/2000/svg">
        <rect width="600" height="840" fill="#18181c"/>
        <rect x="15" y="15" width="170" height="250" rx="10" fill="#ef4444"/>
        <rect x="30" y="50" width="140" height="100" fill="#38bdf8"/>
        <circle cx="100" cy="100" r="32" fill="#fde047"/>
      </svg>
    `;
    const pageBuf = await sharp(Buffer.from(svg)).jpeg().toBuffer();

    const pockets = await sliceBinderPage(pageBuf, 3, 3);
    expect(pockets).toHaveLength(9);
    expect(pockets[0].isEmpty).toBe(false);
    expect(pockets[0].previewDataUrl.startsWith("data:image/jpeg;base64,")).toBe(
      true
    );
    expect(pockets[4].isEmpty).toBe(true);
    expect(pockets[8].isEmpty).toBe(true);
  });

  it("trims dark plastic binder seams from shifted corner pockets (e.g. top-left #1)", async () => {
    // Simulated top-left pocket with thick dark binder margins on top & left
    const shiftedCornerSvg = `
      <svg width="300" height="420" xmlns="http://www.w3.org/2000/svg">
        <rect width="300" height="420" fill="#141418"/>
        <rect x="42" y="54" width="246" height="344" rx="10" fill="#d1d5db"/>
        <rect x="54" y="90" width="222" height="140" fill="#38bdf8"/>
      </svg>
    `;
    const shiftedBuf = await sharp(Buffer.from(shiftedCornerSvg))
      .jpeg({ quality: 92 })
      .toBuffer();

    const trimmed = await trimBinderPocketToCard(shiftedBuf);
    const meta = await sharp(trimmed).metadata();
    // Should trim away the dark top/left margins so width & height shrink tightly onto the card
    expect(meta.width ?? 300).toBeLessThan(275);
    expect(meta.height ?? 420).toBeLessThan(390);
  });
});
