"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Award,
  Camera,
  Check,
  RotateCcw,
  Search,
  Sparkles,
  Upload,
  WifiOff,
} from "lucide-react";

interface ScanCandidate {
  cardId: string;
  name: string;
  localId: string;
  setId: string;
  setName: string;
  rarity: string;
  thumbUrl: string;
  confidence: number;
  matchReason: string;
}

interface ScanResponse {
  tier: "local" | "ai_cached" | "ai_vision";
  aiCreditsUsed: number;
  aiNotice: string | null;
  suggestedVariant: string;
  searchPrefill: string;
  ocrSummary: { name: string | null; number: string | null; hp: number | null };
  aiSummary?: {
    provider: string;
    name: string | null;
    number: string | null;
    hp: number | null;
    setHint: string | null;
  } | null;
  candidates: ScanCandidate[];
}

export default function ScannerPage() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const guideRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [lastBlob, setLastBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResponse | null>(null);
  const [variant, setVariant] = useState("normal");
  const [quantityInput, setQuantityInput] = useState("1");
  const parsedQuantity = Math.max(
    1,
    Math.min(99, Number.parseInt(quantityInput, 10) || 1)
  );
  const [isGraded, setIsGraded] = useState(false);
  const [gradingCompany, setGradingCompany] = useState("ACE");
  const [gradeValue, setGradeValue] = useState("10");
  const [sessionLog, setSessionLog] = useState<string[]>([]);

  const startCamera = useCallback(async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setCameraError(
        "Live camera unavailable (requires HTTPS or camera permission). Use Photo / Upload below."
      );
      return;
    }

    try {
      // Reuse active live stream if still running
      const existing = streamRef.current;
      const isLive =
        existing &&
        existing.getVideoTracks().some((t) => t.readyState === "live");

      const stream = isLive
        ? existing
        : await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: "environment" },
              width: { ideal: 1280 },
              height: { ideal: 1920 },
            },
            audio: false,
          });

      streamRef.current = stream;
      if (videoRef.current) {
        if (videoRef.current.srcObject !== stream) {
          videoRef.current.srcObject = stream;
        }
        await videoRef.current.play().catch(() => {});
      }
      setCameraError(null);
      setCameraReady(true);
    } catch {
      setCameraError(
        "Could not open rear camera. Use 'Photo / Upload' below (works on all iOS & Android phones)."
      );
    }
  }, []);

  useEffect(() => {
    startCamera();
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [startCamera]);

  const resetForNextScan = useCallback(() => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setResult(null);
    setLastBlob(null);
    // Guarantee the kept-mounted video stays playing cleanly on iOS & Android
    if (videoRef.current) {
      if (streamRef.current && videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
      }
      videoRef.current.play().catch(() => {
        startCamera();
      });
    }
  }, [previewUrl, startCamera]);

  /**
   * Captures the exact card region inside the on-screen dashed alignment guide,
   * accurately accounting for CSS `object-cover` scaling on phone cameras.
   */
  const captureLiveVideoCrop = (): Promise<Blob | null> => {
    return new Promise((resolve) => {
      const video = videoRef.current;
      if (!video || !video.videoWidth || !video.videoHeight) return resolve(null);

      const canvas = document.createElement("canvas");
      canvas.width = 630;
      canvas.height = 880;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(null);

      const vRect = video.getBoundingClientRect();
      const gRect = guideRef.current?.getBoundingClientRect();

      if (vRect.width > 0 && vRect.height > 0 && gRect) {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        const scale = Math.max(vRect.width / vw, vRect.height / vh);
        const renderedW = vw * scale;
        const renderedH = vh * scale;
        const offsetX = (renderedW - vRect.width) / 2;
        const offsetY = (renderedH - vRect.height) / 2;

        const sx = Math.max(0, (gRect.left - vRect.left + offsetX) / scale);
        const sy = Math.max(0, (gRect.top - vRect.top + offsetY) / scale);
        const sw = Math.min(vw - sx, gRect.width / scale);
        const sh = Math.min(vh - sy, gRect.height / scale);

        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, 630, 880);
      } else {
        ctx.drawImage(video, 0, 0, video.videoWidth, video.videoHeight, 0, 0, 630, 880);
      }

      canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.88);
    });
  };

  /**
   * Compresses uploaded photos preserving aspect ratio so server-side auto-crop
   * detects the exact card rectangle cleanly without distorting proportions.
   */
  const compressUploadedImage = (img: HTMLImageElement): Promise<Blob | null> => {
    return new Promise((resolve) => {
      const maxDim = 1200;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.88);
    });
  };

  const submitScan = async (blob: Blob, useAiFallback: boolean) => {
    setScanning(true);
    try {
      const form = new FormData();
      form.append("image", blob, "card-scan.jpg");
      form.append("useAiFallback", String(useAiFallback));

      const res = await fetch("/api/scan", { method: "POST", body: form });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      const data = await res.json();
      if (res.ok) {
        setResult(data);
        if (data.suggestedVariant) setVariant(data.suggestedVariant);
      }
    } finally {
      setScanning(false);
    }
  };

  const handleLiveCapture = async () => {
    if (previewUrl) {
      resetForNextScan();
      return;
    }
    const blob = await captureLiveVideoCrop();
    if (!blob) return;
    setLastBlob(blob);
    setPreviewUrl(URL.createObjectURL(blob));
    await submitScan(blob, false);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = async () => {
      const blob = await compressUploadedImage(img);
      URL.revokeObjectURL(url);
      if (!blob) return;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setLastBlob(blob);
      setPreviewUrl(URL.createObjectURL(blob));
      await submitScan(blob, false);
    };
    img.src = url;
    e.target.value = "";
  };

  const confirmAdd = async (candidate: ScanCandidate) => {
    const res = await fetch("/api/collection", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cardId: candidate.cardId,
        variant,
        condition: "NM",
        isGraded,
        gradingCompany: isGraded ? gradingCompany : null,
        gradeValue: isGraded ? gradeValue : null,
        quantity: parsedQuantity,
      }),
    });
    if (res.ok) {
      setSessionLog((prev) => [
        `${parsedQuantity}× ${candidate.name} (${candidate.setName} #${candidate.localId})${isGraded ? ` [${gradingCompany} ${gradeValue}]` : ` [${variant}]`}`,
        ...prev,
      ]);
      setQuantityInput("1");
      resetForNextScan();
    }
  };

  return (
    <div className="space-y-5 max-w-2xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Camera className="w-6 h-6" style={{ color: "var(--accent)" }} />
          <span>Local-First Card Scanner</span>
        </h1>
        <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
          Matches cards locally on your server first (auto-crop + visual fingerprints + dual-polarity OCR = 0 AI credits). Optional AI Vision fallback is available for glare/holos.
        </p>
      </div>

      {/* Camera Viewfinder — <video> stays permanently mounted so rescanning NEVER goes black */}
      <div className="card-surface overflow-hidden">
        <div className="relative aspect-[3/4] max-h-[58dvh] w-full bg-black flex items-center justify-center overflow-hidden">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="w-full h-full object-cover"
          />

          {/* Card Alignment Guide (63:88 ratio) */}
          {!previewUrl && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-5">
              <div
                ref={guideRef}
                className="aspect-[63/88] h-[84%] max-w-[84%] rounded-2xl border-2 border-dashed shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] flex items-end justify-center pb-3"
                style={{ borderColor: "var(--accent)" }}
              >
                <span className="text-[11px] font-semibold bg-black/75 text-white px-2.5 py-1 rounded-full">
                  Fill this frame with the card
                </span>
              </div>
            </div>
          )}

          {/* Captured Preview Overlay (sits above live <video> without unmounting it) */}
          {previewUrl && (
            <div className="absolute inset-0 bg-black flex items-center justify-center">
              <img
                src={previewUrl}
                alt="Captured card"
                className="w-full h-full object-contain"
              />
            </div>
          )}
        </div>

        <div className="p-4 space-y-3">
          {cameraError && (
            <p className="text-xs" style={{ color: "var(--warning)" }}>
              {cameraError}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            {previewUrl ? (
              <button
                onClick={resetForNextScan}
                disabled={scanning}
                className="btn-primary flex items-center justify-center gap-2 text-sm"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Scan Next / Retake</span>
              </button>
            ) : (
              <button
                onClick={handleLiveCapture}
                disabled={!cameraReady || scanning}
                className="btn-primary flex items-center justify-center gap-2 text-sm disabled:opacity-45"
              >
                <Camera className="w-4 h-4" />
                <span>{scanning ? "Matching..." : "Scan Card"}</span>
              </button>
            )}

            <label className="btn-secondary flex items-center justify-center gap-2 text-sm cursor-pointer">
              <Upload className="w-4 h-4" />
              <span>Photo / Upload</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Scan Confirmation Sheet */}
      {result && (
        <div className="card-surface p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className="text-xs font-bold px-2.5 py-1 rounded-full inline-flex items-center gap-1"
              style={{
                backgroundColor:
                  result.aiCreditsUsed === 0
                    ? "var(--success)"
                    : "var(--accent)",
                color:
                  result.aiCreditsUsed === 0 ? "#052e16" : "var(--accent-fg)",
              }}
            >
              {result.aiCreditsUsed === 0 ? (
                <>
                  <WifiOff className="w-3.5 h-3.5" />
                  Local Match (0 AI Credits)
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  AI Vision Assisted
                </>
              )}
            </span>

            {lastBlob && result.tier === "local" && (
              <button
                onClick={() => submitScan(lastBlob, true)}
                disabled={scanning}
                className="btn-secondary text-xs px-3 py-1.5 inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Glare / Holo? Try AI Vision</span>
              </button>
            )}
          </div>

          {(result.ocrSummary.name || result.ocrSummary.hp || result.ocrSummary.number) && (
            <div className="text-[11px] opacity-75">
              Local OCR read:{" "}
              <strong>
                {[
                  result.ocrSummary.name,
                  result.ocrSummary.hp ? `HP ${result.ocrSummary.hp}` : null,
                  result.ocrSummary.number ? `#${result.ocrSummary.number}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </strong>
            </div>
          )}

          {result.aiSummary &&
            (result.aiSummary.name ||
              result.aiSummary.number ||
              result.aiSummary.hp) && (
              <div
                className="text-[11px]"
                style={{ color: "var(--accent)" }}
              >
                {result.aiSummary.provider} Vision read:{" "}
                <strong>
                  {[
                    result.aiSummary.name,
                    result.aiSummary.hp ? `HP ${result.aiSummary.hp}` : null,
                    result.aiSummary.number
                      ? `#${result.aiSummary.number}`
                      : null,
                    result.aiSummary.setHint,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </strong>
              </div>
            )}

          {result.aiNotice && (
            <p className="text-xs" style={{ color: "var(--warning)" }}>
              {result.aiNotice}
            </p>
          )}

          {/* Quick Variant & Grading Options before 1-Tap Confirm */}
          <div
            className="p-3 rounded-xl grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <div>
              <label className="opacity-70 text-[11px]">Variant</label>
              <select
                value={variant}
                onChange={(e) => setVariant(e.target.value)}
                className="input-field text-xs mt-0.5"
              >
                <option value="normal">Normal</option>
                <option value="reverse">Reverse Holo</option>
                <option value="holo">Holo</option>
                <option value="promo">Promo</option>
                <option value="firstEdition">1st Edition</option>
              </select>
            </div>
            <div>
              <label className="opacity-70 text-[11px]">Qty</label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={quantityInput}
                onChange={(e) =>
                  setQuantityInput(
                    e.target.value.replace(/[^0-9]/g, "").slice(0, 2)
                  )
                }
                onBlur={() => setQuantityInput(String(parsedQuantity))}
                className="input-field text-xs mt-0.5 text-center font-semibold"
              />
            </div>
            <label className="col-span-2 flex items-center gap-2 pt-4 cursor-pointer">
              <input
                type="checkbox"
                checked={isGraded}
                onChange={(e) => setIsGraded(e.target.checked)}
                className="w-4 h-4"
              />
              <Award className="w-4 h-4" />
              <span>Graded Slab (Collector Only)</span>
            </label>

            {isGraded && (
              <>
                <select
                  value={gradingCompany}
                  onChange={(e) => setGradingCompany(e.target.value)}
                  className="input-field text-xs col-span-2"
                >
                  <option value="ACE">ACE Grading (UK)</option>
                  <option value="PSA">PSA</option>
                  <option value="CGC">CGC</option>
                  <option value="BGS">Beckett (BGS)</option>
                </select>
                <input
                  type="text"
                  value={gradeValue}
                  onChange={(e) => setGradeValue(e.target.value)}
                  placeholder="Grade (e.g. 10)"
                  className="input-field text-xs col-span-2"
                />
              </>
            )}
          </div>

          {result.candidates.length === 0 ? (
            <div className="text-center py-4 space-y-2">
              <p className="text-sm font-semibold">No strong local match found</p>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Make sure visual fingerprints have finished syncing (Settings → Server Admin), fill the dashed frame with the card, or tap &ldquo;Try AI Vision&rdquo;.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-xs font-semibold opacity-75">
                Tap the matching card to add it to your collection:
              </div>
              {result.candidates.map((cand) => (
                <button
                  key={cand.cardId}
                  onClick={() => confirmAdd(cand)}
                  className="w-full p-2.5 rounded-xl border flex items-center gap-3 text-left hover:opacity-90 transition-opacity"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  <img
                    src={cand.thumbUrl}
                    alt={cand.name}
                    className="w-12 aspect-[245/342] rounded object-cover shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-sm truncate">{cand.name}</div>
                    <div
                      className="text-xs truncate"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {cand.setName} · #{cand.localId} · {cand.matchReason}
                    </div>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <div
                      className="text-xs font-bold"
                      style={{ color: "var(--accent)" }}
                    >
                      {cand.confidence}%
                    </div>
                    <span
                      className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg"
                      style={{
                        backgroundColor: "var(--accent)",
                        color: "var(--accent-fg)",
                      }}
                    >
                      <Check className="w-3 h-3" /> Add
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Always-Available Manual Search Pre-Filled with Local OCR */}
          <div className="pt-2 border-t flex items-center justify-between gap-2">
            <span className="text-xs" style={{ color: "var(--text-muted)" }}>
              Not the right printing?
            </span>
            <Link
              href={`/cards${result.searchPrefill ? `?q=${encodeURIComponent(result.searchPrefill)}` : ""}`}
              className="btn-secondary text-xs inline-flex items-center gap-1.5 px-3"
            >
              <Search className="w-3.5 h-3.5" />
              <span>
                Search {result.searchPrefill ? `"${result.searchPrefill}"` : "Catalog"}
              </span>
            </Link>
          </div>
        </div>
      )}

      {/* Batch Session Log */}
      {sessionLog.length > 0 && (
        <div className="card-surface p-4 space-y-2">
          <div className="text-xs font-bold uppercase tracking-wide opacity-75">
            Added This Session ({sessionLog.length})
          </div>
          <ul className="space-y-1 text-xs">
            {sessionLog.map((entry, idx) => (
              <li key={idx} className="flex items-center gap-2">
                <Check
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: "var(--success)" }}
                />
                <span>{entry}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
