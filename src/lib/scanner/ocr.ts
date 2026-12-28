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

export function parseOcrFields(
  headerText: string,
  footerText: string
): Omit<LocalOcrResult, "rawHeaderText" | "rawFooterText"> {
  // Parse HP (e.g. "HP 330", "330 HP", "HP70")
  let guessedHp: number | null = null;
  const hpMatch =
    headerText.match(/HP\s*(\d{2,3})/i) ?? headerText.match(/(\d{2,3})\s*HP/i);
  if (hpMatch) {
    const val = Number.parseInt(hpMatch[1], 10);
    if (val >= 30 && val <= 400 && val % 10 === 0) {
      guessedHp = val;
    }
  }

  // Parse card name from top strip (strip stage prefixes, HP, noise symbols)
  const cleanHeader = headerText
    .replace(/\b(BASIC|STAGE\s*[12]|TRAINER|SUPPORTER|ITEM|STADIUM|ENERGY)\b/gi, " ")
    .replace(/HP\s*\d{2,3}|\d{2,3}\s*HP/gi, " ")
    .replace(/[^a-zA-Z0-9\s'éEXV\-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const guessedName = cleanHeader.length >= 3 ? cleanHeader.slice(0, 42) : null;

  // Parse collector number from bottom strip (e.g. "125/197", "056/165", "SVP 056", "TG12/TG30")
  let guessedNumber: string | null = null;
  let guessedSetTotal: string | null = null;

  const fracMatch = footerText.match(/\b([A-Z]{0,3}\d{1,3}[a-z]?)\s*\/\s*([A-Z]{0,3}\d{1,3})\b/i);
  if (fracMatch) {
    guessedNumber = fracMatch[1].replace(/^0+(?=\d)/, "");
    guessedSetTotal = fracMatch[2].replace(/^0+(?=\d)/, "");
  } else {
    const promoMatch = footerText.match(/\b((?:SVP|SWSH|SM|XY|BW)\s*\d{1,3})\b/i);
    if (promoMatch) {
      guessedNumber = promoMatch[1].replace(/\s+/g, "");
    }
  }

  return { guessedName, guessedHp, guessedNumber, guessedSetTotal };
}

/**
 * Runs fast targeted local OCR on two cropped strips (top name/HP + bottom collector number)
 * using locally bundled Tesseract traineddata (zero external API calls or credits).
 */
export async function runLocalCardOcr(
  imageBuffer: Buffer
): Promise<LocalOcrResult> {
  try {
    const normalized = await sharp(imageBuffer)
      .rotate()
      .resize(630, 880, { fit: "fill" })
      .toBuffer();

    const [topStrip, bottomStrip] = await Promise.all([
      sharp(normalized)
        .extract({ left: 30, top: 18, width: 570, height: 110 })
        .grayscale()
        .normalise()
        .sharpen()
        .png()
        .toBuffer(),
      sharp(normalized)
        .extract({ left: 20, top: 770, width: 590, height: 100 })
        .grayscale()
        .normalise()
        .sharpen()
        .png()
        .toBuffer(),
    ]);

    const worker = await getOcrWorker();
    const topRes = await worker.recognize(topStrip);
    const bottomRes = await worker.recognize(bottomStrip);

    const rawHeaderText = topRes.data.text.trim();
    const rawFooterText = bottomRes.data.text.trim();
    const parsed = parseOcrFields(rawHeaderText, rawFooterText);

    return {
      rawHeaderText,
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
