import { NextRequest, NextResponse } from "next/server";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import {
  parseBinderLayout,
  sliceBinderPage,
} from "@/lib/scanner/binder-slicer";
import {
  hasValidImageMagicBytes,
  matchSingleCardLocally,
  type ScanCandidateResult,
} from "@/lib/scanner/matcher";

const MAX_BINDER_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB for full-MP binder page photos
const ALLOWED_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

interface BinderSlotResponse {
  slotIndex: number;
  row: number;
  col: number;
  isEmpty: boolean;
  previewDataUrl: string;
  topConfidence: number;
  ocrSummary: {
    name: string | null;
    number: string | null;
    hp: number | null;
  };
  candidates: ScanCandidateResult[];
}

async function mapConcurrent<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  async function worker() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
  );
  return results;
}

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { error } = await requireUser();
  if (error) return error;

  const formData = await req.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json({ error: "Expected multipart form data" }, { status: 400 });
  }

  const file = formData.get("image");
  const layout = parseBinderLayout(String(formData.get("layout") ?? "3x3"));
  const clientPocketOcrRaw = String(formData.get("clientPocketOcrJson") ?? "").trim();

  // Optional per-pocket on-device ML Kit OCR hints from the Android Companion App (~60ms total!)
  let clientPocketOcr: Array<{
    headerText?: string;
    bodyText?: string;
    footerText?: string;
  }> = [];
  if (clientPocketOcrRaw) {
    try {
      const parsed = JSON.parse(clientPocketOcrRaw);
      if (Array.isArray(parsed)) {
        clientPocketOcr = parsed;
      }
    } catch {
      // Ignore malformed hints and fall back to server OCR
    }
  }

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing binder page image" }, { status: 400 });
  }
  if (!ALLOWED_MIMES.has(file.type)) {
    return NextResponse.json(
      { error: "Unsupported image format. Please use JPEG, PNG, or WebP." },
      { status: 400 }
    );
  }
  if (file.size <= 0 || file.size > MAX_BINDER_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: "Binder photo must be under 6 MB." },
      { status: 400 }
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!hasValidImageMagicBytes(buffer)) {
    return NextResponse.json(
      { error: "Invalid image file contents." },
      { status: 400 }
    );
  }

  const pockets = await sliceBinderPage(buffer, layout.rows, layout.cols);

  const slots: BinderSlotResponse[] = await mapConcurrent(
    pockets,
    3,
    async (pocket) => {
      if (pocket.isEmpty) {
        return {
          slotIndex: pocket.slotIndex,
          row: pocket.row,
          col: pocket.col,
          isEmpty: true,
          previewDataUrl: pocket.previewDataUrl,
          topConfidence: 0,
          ocrSummary: { name: null, number: null, hp: null },
          candidates: [],
        };
      }

      // Run Visual + (Android ML Kit OR Server OCR) + Cached-Thumb ZNCC on each seam-trimmed pocket crop
      const pocketHint = clientPocketOcr[pocket.slotIndex];
      const match = await matchSingleCardLocally(pocket.buffer, {
        skipAutoCrop: true,
        fastMode: false,
        includeBodyOcr: false,
        limit: 3,
        clientOcr:
          pocketHint &&
          (pocketHint.headerText || pocketHint.bodyText || pocketHint.footerText)
            ? pocketHint
            : null,
      });

      return {
        slotIndex: pocket.slotIndex,
        row: pocket.row,
        col: pocket.col,
        isEmpty: false,
        previewDataUrl: pocket.previewDataUrl,
        topConfidence: match.candidates[0]?.confidence ?? 0,
        ocrSummary: {
          name: match.localOcr.guessedName,
          number: match.localOcr.guessedNumber,
          hp: match.localOcr.guessedHp,
        },
        candidates: match.candidates,
      };
    }
  );

  const emptyCount = slots.filter((s) => s.isEmpty).length;
  const detectedCount = slots.filter(
    (s) => !s.isEmpty && s.candidates.length > 0
  ).length;

  return NextResponse.json({
    layout: layout.id,
    layoutLabel: layout.label,
    rows: layout.rows,
    cols: layout.cols,
    totalSlots: slots.length,
    detectedCount,
    emptyCount,
    aiCreditsUsed: 0,
    slots,
  });
}
