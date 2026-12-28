import path from "path";
import fs from "fs";
import sharp from "sharp";
import { createWorker, type Worker } from "tesseract.js";

export interface LocalOcrResult {
  rawHeaderText: string;
  rawFooterText: string;
  guessedName: string | null;
  guessedHp: number | null;
  guessedNumber: string | null;
  guessedSetTotal: string | null;
}

let cachedWorkerPromise: Promise<Worker> | null = null;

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

function scoreNameCandidate(raw: string): { clean: string; score: number } {
  const stripped = raw
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(
      /\b(BASIC|STAGE\s*[12]|TRAINER|SUPPORTER|ITEM|STADIUM|ENERGY|TOOL)\b/gi,
      " "
    )
    .replace(/HP\s*\d{2,3}|\d{2,3}\s*HP/gi, " ")
    .replace(/\b\d{2,3}\b/g, " ")
    .replace(/[^a-zA-Z'é\-\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Keep meaningful alphabetic words (>= 3 chars, ignoring stray 2-letter OCR artifacts like "ef")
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
): Omit<LocalOcrResult, "rawHeaderText" | "rawFooterText"> {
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

  // Pick the cleaner card name between normal-polarity and inverted-polarity (full-art white text) OCR
  const candA = scoreNameCandidate(headerText);
  const candB = scoreNameCandidate(altHeaderText);
  const best = candB.score > candA.score ? candB : candA;
  const guessedName = best.clean.length >= 3 ? best.clean.slice(0, 42) : null;

  // Parse collector number from bottom strip (e.g. "119/103", "125/197", "SVP 056", "TG12/TG30")
  let guessedNumber: string | null = null;
  let guessedSetTotal: string | null = null;

  const fracMatch = footerText.match(
    /\b([A-Z]{0,3}\d{1,3}[a-z]?)\s*\/\s*([A-Z]{0,3}\d{1,3})\b/i
  );
  if (fracMatch) {
    guessedNumber = fracMatch[1].replace(/^0+(?=\d)/, "");
    guessedSetTotal = fracMatch[2].replace(/^0+(?=\d)/, "");
  } else {
    const promoMatch = footerText.match(
      /\b((?:SVP|SWSH|SM|XY|BW|MEP)\s*\d{1,3})\b/i
    );
    if (promoMatch) {
      guessedNumber = promoMatch[1].replace(/\s+/g, "");
    }
  }

  return { guessedName, guessedHp, guessedNumber, guessedSetTotal };
}

/**
 * Runs dual-polarity targeted local OCR on a card-cropped image buffer:
 * - Standard grayscale (reads black text on light cards)
 * - Inverted high-contrast threshold (reads white text on full-art / ex / V holos like Heat Rotom ex)
 * Zero external API calls or credits!
 */
export async function runLocalCardOcr(
  cardImageBuffer: Buffer
): Promise<LocalOcrResult> {
  try {
    const normalized = await sharp(cardImageBuffer)
      .rotate()
      .resize(630, 880, { fit: "fill" })
      .toBuffer();

    const headerCrop = await sharp(normalized)
      .extract({ left: 70, top: 8, width: 495, height: 92 })
      .resize(990, 184)
      .toBuffer();

    const footerCrop = await sharp(normalized)
      .extract({ left: 10, top: 755, width: 360, height: 115 })
      .resize(720, 230)
      .toBuffer();

    const [topNormal, topInverted, bottomNormal, bottomInverted] =
      await Promise.all([
        sharp(headerCrop).grayscale().normalise().sharpen().png().toBuffer(),
        sharp(headerCrop)
          .grayscale()
          .negate()
          .threshold(75)
          .png()
          .toBuffer(),
        sharp(footerCrop).grayscale().normalise().sharpen().png().toBuffer(),
        sharp(footerCrop)
          .grayscale()
          .negate()
          .threshold(75)
          .png()
          .toBuffer(),
      ]);

    const worker = await getOcrWorker();
    const topNormRes = await worker.recognize(topNormal);
    const topInvRes = await worker.recognize(topInverted);
    const botNormRes = await worker.recognize(bottomNormal);
    const botInvRes = await worker.recognize(bottomInverted);

    const rawHeaderNormal = topNormRes.data.text.trim();
    const rawHeaderInv = topInvRes.data.text.trim();
    const rawFooterText = `${botNormRes.data.text.trim()}\n${botInvRes.data.text.trim()}`.trim();

    const parsed = parseOcrFields(rawHeaderNormal, rawFooterText, rawHeaderInv);

    return {
      rawHeaderText: `${rawHeaderNormal} | ${rawHeaderInv}`.trim(),
      rawFooterText,
      ...parsed,
    };
  } catch {
    return {
      rawHeaderText: "",
      rawFooterText: "",
      guessedName: null,
      guessedHp: null,
      guessedNumber: null,
      guessedSetTotal: null,
    };
  }
}
