"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Award,
  Camera,
  Check,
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
  candidates: ScanCandidate[];
}

export default function ScannerPage() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [lastBlob, setLastBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResponse | null>(null);
  const [variant, setVariant] = useState("normal");
  const [quantity, setQuantity] = useState(1);
  const [isGraded, setIsGraded] = useState(false);
  const [gradingCompany, setGradingCompany] = useState("ACE");
  const [gradeValue, setGradeValue] = useState("10");
  const [sessionLog, setSessionLog] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    async function initCamera() {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        setCameraError(
          "Live camera unavailable (requires HTTPS or camera permission). Use the Photo Upload button below."
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 1920 },
          },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch {
        setCameraError(
          "Could not open rear camera. Use 'Take / Upload Photo' below (works on all iOS & Android phones)."
        );
      }
    }
    initCamera();

    return () => {
      active = false;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  /**
   * Crops and compresses an image/video frame to a crisp ~200-350 KB JPEG (63:88 card ratio)
   * so reverse-proxy upload limits are never hit and local server matching is super fast.
   */
  const compressToCardBlob = (
    source: HTMLVideoElement | HTMLImageElement,
    srcW: number,
    srcH: number,
    cropToGuide: boolean
  ): Promise<Blob | null> => {
    return new Promise((resolve) => {
      const canvas = document.createElement("canvas");
      canvas.width = 630;
      canvas.height = 880;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(null);

      if (cropToGuide) {
        // Crop centered 63:88 box matching the viewfinder alignment frame
        const targetRatio = 63 / 88;
        let cropW = srcW * 0.78;
        let cropH = cropW / targetRatio;
        if (cropH > srcH * 0.85) {
          cropH = srcH * 0.85;
          cropW = cropH * targetRatio;
        }
        const sx = (srcW - cropW) / 2;
        const sy = (srcH - cropH) / 2;
        ctx.drawImage(source, sx, sy, cropW, cropH, 0, 0, 630, 880);
      } else {
        ctx.drawImage(source, 0, 0, srcW, srcH, 0, 0, 630, 880);
      }

      canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.84);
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
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const blob = await compressToCardBlob(
      video,
      video.videoWidth,
      video.videoHeight,
      true
    );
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
      const blob = await compressToCardBlob(
        img,
        img.naturalWidth,
        img.naturalHeight,
        false
      );
      URL.revokeObjectURL(url);
      if (!blob) return;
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
        quantity,
      }),
    });
    if (res.ok) {
      setSessionLog((prev) => [
        `${quantity}× ${candidate.name} (${candidate.setName} #${candidate.localId})${isGraded ? ` [${gradingCompany} ${gradeValue}]` : ` [${variant}]`}`,
        ...prev,
      ]);
      setResult(null);
      setPreviewUrl(null);
      setLastBlob(null);
      setQuantity(1);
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
          Matches cards locally on your server first (visual fingerprints + local OCR = 0 AI credits). Optional AI Vision fallback is only used if you tap it for glare/holos.
        </p>
      </div>

      {/* Camera Viewfinder */}
      <div className="card-surface overflow-hidden">
        <div className="relative aspect-[3/4] max-h-[58dvh] w-full bg-black flex items-center justify-center overflow-hidden">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Captured card"
              className="w-full h-full object-contain"
            />
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="w-full h-full object-cover"
              />
              {/* Card Alignment Guide (63:88 ratio) */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                <div
                  className="aspect-[63/88] h-[82%] max-w-[82%] rounded-2xl border-2 border-dashed shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] flex items-end justify-center pb-3"
                  style={{ borderColor: "var(--accent)" }}
                >
                  <span className="text-[11px] font-semibold bg-black/70 text-white px-2.5 py-1 rounded-full">
                    Align card edges inside frame
                  </span>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="p-4 space-y-3">
          {cameraError && (
            <p className="text-xs" style={{ color: "var(--warning)" }}>
              {cameraError}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              onClick={handleLiveCapture}
              disabled={!cameraReady || scanning}
              className="btn-primary flex items-center justify-center gap-2 text-sm disabled:opacity-45"
            >
              <Camera className="w-4 h-4" />
              <span>{scanning ? "Matching..." : "Scan Card"}</span>
            </button>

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

          {previewUrl && (
            <button
              onClick={() => {
                setPreviewUrl(null);
                setResult(null);
                setLastBlob(null);
              }}
              className="text-xs underline w-full text-center opacity-75"
            >
              Reset viewfinder for next card
            </button>
          )}
        </div>
      </div>

      {/* Scan Confirmation Sheet */}
      {result && (
        <div className="card-surface p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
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
            </div>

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
                type="number"
                min={1}
                max={99}
                value={quantity}
                onChange={(e) =>
                  setQuantity(Math.max(1, Number(e.target.value) || 1))
                }
                className="input-field text-xs mt-0.5"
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
                Try steadier lighting inside the card outline, tap &ldquo;Try AI Vision&rdquo;, or search manually below.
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
                <Check className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--success)" }} />
                <span>{entry}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
