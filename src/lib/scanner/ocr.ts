import path from "path";
import fs from "fs";
import sharp from "sharp";
import { createWorker, type Worker } from "tesseract.js";
import { NATIONAL_POKEDEX } from "@/lib/pokedex";

export interface LocalOcrResult {
  rawHeaderText: string;
  rawFooterText: string;
  rawBodyText: string;
  guessedName: string | null;
  guessedHp: number | null;
  guessedNumber: string | null;
  guessedSetTotal: string | null;
  guessedSetCode: string | null;
}

let cachedWorkerPromise: Promise<Worker> | null = null;
// Mutex queue so concurrent calls (e.g. 9-pocket binder scanning) NEVER scramble the singleton Tesseract worker!
let ocrQueue: Promise<unknown> = Promise.resolve();

function enqueueOcrTask<T>(fn: () => Promise<T>): Promise<T> {
  const run = ocrQueue.then(fn, fn);
  ocrQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function getOcrWorker(): Promise<Worker> {
  if (!cachedWorkerPromise) {
    cachedWorkerPromise = (async () => {
      const localTessDir = path.join(process.cwd(), "assets", "tessdata");
      const hasLocalLang = fs.existsSync(
        path.join(localTessDir, "eng.traineddata.gz")
      );
      const worker = await createWorker(
        "eng",
        1,
        hasLocalLang
          ? {
              langPath: localTessDir,
              cachePath: localTessDir,
              gzip: true,
            }
          : {}
      );
      return worker;
    })();
  }
  return cachedWorkerPromise;
}

// Pre-normalized 1,025 National Pokedex species names for fuzzy OCR snapping
const DEX_LOOKUP: Array<{ name: string; lower: string; alpha: string }> =
  NATIONAL_POKEDEX.map((sp) => ({
    name: sp.name,
    lower: sp.name.toLowerCase(),
    alpha: sp.name.toLowerCase().replace(/[^a-z]/g, ""),
  }));

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      dp[j] =
        a[i - 1] === b[j - 1]
          ? prev
          : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = temp;
    }
  }
  return dp[n];
}

const CARD_PREFIX_WORDS = new Set([
  "heat",
  "wash",
  "mow",
  "frost",
  "fan",
  "alolan",
  "galarian",
  "hisuian",
  "paldean",
  "radiant",
  "shining",
  "dark",
  "light",
  "mega",
  "origin",
  "forme",
  "bloodmoon",
  "roaring",
  "iron",
  "flutter",
  "great",
  "scream",
  "brute",
  "slither",
  "sandy",
  "walking",
  "raging",
  "gouging",
  "team",
]);

/**
 * Attempts to snap noisy Tesseract header words (e.g. "Aer eee Heat Rotom" or "Chande1ure")
 * to an official Pokémon species name (+ optional form prefix like "Heat" / "Alolan" / "ex").
 */
export function snapOcrNameToPokemon(rawText: string): string | null {
  // Normalize common OCR digit-for-letter confusions inside words (0->o, 1->l/i, 5->s)
  const repaired = rawText
    .replace(/([a-zA-Z])0([a-zA-Z])/g, "$1o$2")
    .replace(/([a-zA-Z])1([a-zA-Z])/g, "$1i$2")
    .replace(/([a-zA-Z])5([a-zA-Z])/g, "$1s$2")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(
      /\b(BASIC|STAGE\s*[12]|TRAINER|SUPPORTER|ITEM|STADIUM|ENERGY|TOOL|EVOLVES|FROM|PUT|ONTO)\b/gi,
      " "
    )
    .replace(/HP\s*\d{2,3}|\d{2,3}\s*HP/gi, " ")
    .replace(/[^a-zA-Z'é\-\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!repaired) return null;

  const words = repaired.split(" ").filter((w) => w.length >= 2);
  const hasEx = /\b(ex|gx|v|vmax|vstar)\b/i.test(rawText);
  const suffixMatch = rawText.match(/\b(VMAX|VSTAR|GX|ex)\b/);
  const suffix = suffixMatch ? suffixMatch[1] : hasEx ? "" : "";

  let bestMatch: { species: string; dist: number; wordIdx: number } | null = null;

  for (let i = 0; i < words.length; i++) {
    const wAlpha = words[i].toLowerCase().replace(/[^a-z]/g, "");
    if (wAlpha.length < 3) continue;

    // Also test 2-word joined names like "Mr Mime", "Iron Hands", "Roaring Moon"
    const pairAlpha =
      i + 1 < words.length
        ? (words[i] + words[i + 1]).toLowerCase().replace(/[^a-z]/g, "")
        : "";

    for (const sp of DEX_LOOKUP) {
      // Exact match (instant win)
      if (sp.alpha === wAlpha || (pairAlpha && sp.alpha === pairAlpha)) {
        bestMatch = { species: sp.name, dist: 0, wordIdx: i };
        break;
      }
      // Fuzzy match only on >=5 char words (prevents 3-letter noise snapping to "Mew"/"Muk")
      if (wAlpha.length >= 5 && Math.abs(sp.alpha.length - wAlpha.length) <= 2) {
        const maxAllowed = sp.alpha.length >= 8 ? 2 : 1;
        const d = levenshtein(wAlpha, sp.alpha);
        if (d <= maxAllowed && (!bestMatch || d < bestMatch.dist)) {
          bestMatch = { species: sp.name, dist: d, wordIdx: i };
        }
      }
    }
    if (bestMatch?.dist === 0) break;
  }

  if (!bestMatch) return null;

  // Preserve a valid form prefix immediately before the matched species (e.g. "Heat Rotom", "Alolan Vulpix")
  const prevWord = bestMatch.wordIdx > 0 ? words[bestMatch.wordIdx - 1] : "";
  const prefix =
    prevWord && CARD_PREFIX_WORDS.has(prevWord.toLowerCase())
      ? `${prevWord[0].toUpperCase()}${prevWord.slice(1).toLowerCase()} `
      : "";

  return `${prefix}${bestMatch.species}${suffix ? ` ${suffix}` : ""}`.trim();
}

function scoreNameCandidate(raw: string): { clean: string; score: number } {
  const stripped = raw
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(
      /\b(BASIC|STAGE\s*[12]|TRAINER|SUPPORTER|ITEM|STADIUM|ENERGY|TOOL|EVOLVES|FROM)\b/gi,
      " "
    )
    .replace(/HP\s*\d{2,3}|\d{2,3}\s*HP/gi, " ")
    .replace(/\b\d{2,3}\b/g, " ")
    .replace(/[^a-zA-Z'é\-\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const words = stripped
    .split(" ")
    .filter((w) => w.length >= 3 && /[aeiouyAEIOUY]/.test(w));
  const clean = words.slice(0, 4).join(" ").trim();
  const alphaRatio = clean.length / Math.max(1, raw.replace(/\s+/g, "").length);
  const score =
    clean.length >= 4 ? clean.length * 2 + alphaRatio * 20 : clean.length;
  return { clean, score };
}

export function parseOcrFields(
  headerText: string,
  footerText: string,
  altHeaderText = ""
): Omit<LocalOcrResult, "rawHeaderText" | "rawFooterText" | "rawBodyText"> {
  const combinedHeader = `${headerText}\n${altHeaderText}`;

  // Parse HP: explicit "HP 190" OR trailing multiple-of-10 Pokemon HP (30..380) on header line
  let guessedHp: number | null = null;
  const hpExplicit =
    combinedHeader.match(/HP\s*(\d{2,3})/i) ??
    combinedHeader.match(/(\d{2,3})\s*HP/i);
  if (hpExplicit) {
    const val = Number.parseInt(hpExplicit[1], 10);
    if (val >= 30 && val <= 400 && val % 10 === 0) guessedHp = val;
  }
  if (!guessedHp) {
    const numMatches = combinedHeader.match(/\b([3-9]0|[1-3]\d0)\b/g) ?? [];
    for (const m of numMatches) {
      const val = Number.parseInt(m, 10);
      if (val >= 40 && val <= 380 && val % 10 === 0) {
        guessedHp = val;
        break;
      }
    }
  }

  // Prefer snapping to an official Pokemon species first (eliminates OCR noise like "Aer eee Heat Rotom")
  const snapped =
    snapOcrNameToPokemon(headerText) ?? snapOcrNameToPokemon(altHeaderText);

  let guessedName: string | null = snapped;
  if (!guessedName) {
    const candA = scoreNameCandidate(headerText);
    const candB = scoreNameCandidate(altHeaderText);
    const best = candB.score > candA.score ? candB : candA;
    guessedName = best.clean.length >= 3 ? best.clean.slice(0, 42) : null;
  }

  // Parse collector number & optional modern 3-letter set code (e.g. "OBF EN 125/197", "DLR EN 119/103", "GG22/GG70")
  let guessedNumber: string | null = null;
  let guessedSetTotal: string | null = null;
  let guessedSetCode: string | null = null;

  const setCodeMatch = footerText.match(
    /\b([A-Z0-9]{2,4})\s+EN\s+([A-Z]{0,3}\d{1,3}[a-z]?)\s*\/\s*([A-Z]{0,3}\d{1,3})\b/i
  );
  if (setCodeMatch) {
    guessedSetCode = setCodeMatch[1].toUpperCase();
    guessedNumber = setCodeMatch[2].replace(/^0+(?=\d)/, "");
    guessedSetTotal = setCodeMatch[3].replace(/^0+(?=\d)/, "");
  } else {
    // Some anniversary/subset cards print TWO fractions (e.g. "026/128  04/30").
    // Prefer the main set fraction (larger total between 25 and 400) over a mini sub-counter.
    const allFracs = Array.from(
      footerText.matchAll(
        /\b([A-Z]{0,3}\d{1,3}[a-z]?)\s*\/\s*([A-Z]{0,3}\d{1,3})\b/gi
      )
    );
    if (allFracs.length > 0) {
      allFracs.sort((a, b) => {
        const totA = Number.parseInt(a[2].replace(/\D/g, ""), 10) || 0;
        const totB = Number.parseInt(b[2].replace(/\D/g, ""), 10) || 0;
        const validA = totA >= 25 && totA <= 400 ? 1 : 0;
        const validB = totB >= 25 && totB <= 400 ? 1 : 0;
        if (validB !== validA) return validB - validA;
        return totB - totA;
      });
      guessedNumber = allFracs[0][1].replace(/^0+(?=\d)/, "");
      guessedSetTotal = allFracs[0][2].replace(/^0+(?=\d)/, "");
    } else {
      // Modern & classic Black Star Promos print without a "/total" slash:
      // e.g. "MEP EN 053", "SVP EN 044", "SWSH001", "PR-SV 044", "SM01", "XY123"
      const modernPromoMatch = footerText.match(
        /\b(MEP|SVP|SWSH|PR-SV|PR-SW|PR-SM|PR-XY|SM|XY|BW)\s*(?:EN\s*)?(\d{1,3}[a-z]?)\b/i
      );
      if (modernPromoMatch) {
        const rawCode = modernPromoMatch[1].toUpperCase();
        guessedSetCode =
          rawCode === "PR-SV"
            ? "SVP"
            : rawCode === "PR-SW"
              ? "SWSH"
              : rawCode === "PR-SM"
                ? "SM"
                : rawCode === "PR-XY"
                  ? "XY"
                  : rawCode;
        guessedNumber = modernPromoMatch[2].replace(/^0+(?=\d)/, "");
      }
    }
  }

  return {
    guessedName,
    guessedHp,
    guessedNumber,
    guessedSetTotal,
    guessedSetCode,
  };
}

/**
 * Runs mutex-serialized dual-polarity targeted local OCR on a card-cropped image buffer:
 * - Wider header crop (catches card title + HP even inside sleeved binder pockets)
 * - Full-width footer crop (catches collector numbers on BOTH bottom-left modern AND bottom-right classic sets)
 * - Snaps recognized names against the 1,025-species National Pokédex dictionary
 */
export async function runLocalCardOcr(
  cardImageBuffer: Buffer,
  options?: { includeBodyOcr?: boolean }
): Promise<LocalOcrResult> {
  try {
    const normalized = await sharp(cardImageBuffer)
      .rotate()
      .resize(630, 880, { fit: "fill" })
      .toBuffer();

    // Wider & taller header band so sleeved cards / binder margins never chop off the Pokemon name
    const headerCrop = await sharp(normalized)
      .extract({ left: 32, top: 10, width: 566, height: 126 })
      .resize(1132, 252)
      .toBuffer();

    // Full-width bottom strip so both bottom-left (modern) AND bottom-right (classic/SM/XY/BW) numbers are read
    const footerCrop = await sharp(normalized)
      .extract({ left: 10, top: 735, width: 610, height: 135 })
      .resize(1220, 270)
      .toBuffer();

    // Optional middle attack-name strip (disambiguates 100+ printings of Pikachu/Charizard/etc.)
    const bodyCrop = options?.includeBodyOcr
      ? await sharp(normalized)
          .extract({ left: 26, top: 445, width: 578, height: 255 })
          .resize(867, 382)
          .grayscale()
          .normalise()
          .sharpen()
          .png()
          .toBuffer()
      : null;

    const [topNormal, topInverted, bottomNormal, bottomInverted] =
      await Promise.all([
        sharp(headerCrop).grayscale().normalise().sharpen().png().toBuffer(),
        sharp(headerCrop)
          .grayscale()
          .negate()
          .threshold(80)
          .png()
          .toBuffer(),
        sharp(footerCrop).grayscale().normalise().sharpen().png().toBuffer(),
        sharp(footerCrop)
          .grayscale()
          .negate()
          .threshold(80)
          .png()
          .toBuffer(),
      ]);

    return await enqueueOcrTask(async () => {
      const worker = await getOcrWorker();
      const topNormRes = await worker.recognize(topNormal);
      const rawHeaderNormal = topNormRes.data.text.trim();

      // Only run inverted header OCR if normal polarity didn't already snap cleanly to a Pokemon + HP
      const quickCheck = parseOcrFields(rawHeaderNormal, "");
      let rawHeaderInv = "";
      if (!quickCheck.guessedName || !quickCheck.guessedHp) {
        const topInvRes = await worker.recognize(topInverted);
        rawHeaderInv = topInvRes.data.text.trim();
      }

      const botNormRes = await worker.recognize(bottomNormal);
      const botNormText = botNormRes.data.text.trim();
      let botInvText = "";
      if (
        !/\d{1,3}\s*\/\s*\d{1,3}/.test(botNormText) &&
        !/\b(?:MEP|SVP|SWSH|SM|XY|BW)\s*(?:EN\s*)?\d{1,3}\b/i.test(botNormText)
      ) {
        const botInvRes = await worker.recognize(bottomInverted);
        botInvText = botInvRes.data.text.trim();
      }

      let rawBodyText = "";
      if (bodyCrop) {
        const bodyRes = await worker.recognize(bodyCrop);
        rawBodyText = bodyRes.data.text.trim();
      }

      const rawFooterText = `${botNormText}\n${botInvText}`.trim();
      const parsed = parseOcrFields(
        rawHeaderNormal,
        rawFooterText,
        rawHeaderInv
      );

      return {
        rawHeaderText: `${rawHeaderNormal} | ${rawHeaderInv}`.trim(),
        rawFooterText,
        rawBodyText,
        ...parsed,
      };
    });
  } catch {
    return {
      rawHeaderText: "",
      rawFooterText: "",
      rawBodyText: "",
      guessedName: null,
      guessedHp: null,
      guessedNumber: null,
      guessedSetTotal: null,
      guessedSetCode: null,
    };
  }
}
