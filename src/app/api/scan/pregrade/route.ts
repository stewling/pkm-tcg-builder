import { NextRequest, NextResponse } from "next/server";
import { requireUser, verifyCsrfOrigin } from "@/lib/auth";
import {
  hasValidImageMagicBytes,
  matchSingleCardLocally,
} from "@/lib/scanner/matcher";
import { analyzeCardPreGrade } from "@/lib/scanner/pregrade";

const MAX_UPLOAD_BYTES = 6 * 1024 * 1024;
const ALLOWED_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function POST(req: NextRequest) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const { error } = await requireUser();
  if (error) return error;

  const formData = await req.formData().catch(() => null);
  if (!formData) {
    return NextResponse.json(
      { error: "Expected multipart form data" },
      { status: 400 }
    );
  }

  const frontFile = formData.get("frontImage");
  const backFile = formData.get("backImage");
  const skipAutoCrop = formData.get("skipAutoCrop") === "true";

  if (!(frontFile instanceof File)) {
    return NextResponse.json(
      { error: "Missing front card photo." },
      { status: 400 }
    );
  }
  if (!ALLOWED_MIMES.has(frontFile.type)) {
    return NextResponse.json(
      { error: "Unsupported image format. Please use JPEG, PNG, or WebP." },
      { status: 400 }
    );
  }
  if (frontFile.size <= 0 || frontFile.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: "Front photo must be under 6 MB." },
      { status: 400 }
    );
  }

  const frontBuf = Buffer.from(await frontFile.arrayBuffer());
  if (!hasValidImageMagicBytes(frontBuf)) {
    return NextResponse.json(
      { error: "Invalid front image contents." },
      { status: 400 }
    );
  }

  let backBuf: Buffer | null = null;
  if (backFile instanceof File && backFile.size > 0) {
    if (!ALLOWED_MIMES.has(backFile.type) || backFile.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: "Back photo must be a valid JPEG/PNG/WebP under 6 MB." },
        { status: 400 }
      );
    }
    const candidateBack = Buffer.from(await backFile.arrayBuffer());
    if (hasValidImageMagicBytes(candidateBack)) {
      backBuf = candidateBack;
    }
  }

  const [analysis, localMatch] = await Promise.all([
    analyzeCardPreGrade(frontBuf, backBuf, { skipAutoCrop }),
    matchSingleCardLocally(frontBuf, {
      skipAutoCrop,
      fastMode: false,
      includeBodyOcr: true,
      limit: 5,
    }).catch(() => null),
  ]);

  return NextResponse.json({
    analysis,
    candidates: localMatch?.candidates ?? [],
    ocrSummary: localMatch
      ? {
          name: localMatch.localOcr.guessedName,
          number: localMatch.localOcr.guessedNumber,
          hp: localMatch.localOcr.guessedHp,
        }
      : { name: null, number: null, hp: null },
  });
}
