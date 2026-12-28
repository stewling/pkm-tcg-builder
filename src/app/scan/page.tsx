"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Award,
  Camera,
  Check,
  Flashlight,
  FolderHeart,
  Focus,
  Grid3X3,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  Sparkles,
  SwitchCamera,
  Undo2,
  Upload,
  WifiOff,
  X,
  Zap,
  ZoomIn,
} from "lucide-react";
import { formatGbp } from "@/lib/pricing";
import {
  PreGradePanel,
  type PreGradeResponseData,
} from "@/components/PreGradePanel";

interface ScanCandidate {
  cardId: string;
  name: string;
  localId: string;
  setId: string;
  setName: string;
  rarity: string;
  thumbUrl: string;
  avgGbp?: number | null;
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

interface BinderSlot {
  slotIndex: number;
  row: number;
  col: number;
  isEmpty: boolean;
  previewDataUrl: string;
  topConfidence: number;
  ocrSummary: { name: string | null; number: string | null; hp: number | null };
  candidates: ScanCandidate[];
  included: boolean;
  selectedCandidateIdx: number;
  quantity: number;
  variant: "normal" | "reverse" | "holo" | "promo" | "firstEdition";
  rescuingAi?: boolean;
  aiNote?: string | null;
}

interface CustomCollectionOption {
  id: string;
  name: string;
  excludeFromDecks: boolean;
}

interface ExtendedTrackCapabilities extends MediaTrackCapabilities {
  zoom?: { min: number; max: number; step: number };
  torch?: boolean;
  focusMode?: string[];
  exposureMode?: string[];
}

type BinderLayoutId = "3x3" | "2x2" | "3x4";

const LAYOUT_META: Record<
  BinderLayoutId,
  { rows: number; cols: number; label: string; aspect: string }
> = {
  "3x3": { rows: 3, cols: 3, label: "9-Pocket (3×3)", aspect: "aspect-[63/88]" },
  "2x2": { rows: 2, cols: 2, label: "4-Pocket (2×2)", aspect: "aspect-[63/88]" },
  "3x4": {
    rows: 4,
    cols: 3,
    label: "12-Pocket (3×4)",
    aspect: "aspect-[189/352]",
  },
};

const LENS_STORAGE_KEY = "pkm_scanner_device_id";

function playScanChime() {
  try {
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate(35);
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.09);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.14);
  } catch {
    // Non-fatal on restricted audio contexts
  }
}

function frameMad(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length || a.length === 0) return 255;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

function frameStdDev(a: Uint8Array): number {
  if (a.length === 0) return 0;
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < a.length; i++) {
    sum += a[i];
    sumSq += a[i] * a[i];
  }
  const mean = sum / a.length;
  return Math.sqrt(Math.max(0, sumSq / a.length - mean * mean));
}

/**
 * Fast edge-gradient sharpness score on a 64x88 grayscale crop.
 * Prevents Auto-Scan from firing on smeared out-of-focus close-ups.
 */
function frameSharpness(gray: Uint8Array, w: number, h: number): number {
  if (gray.length < w * h) return 0;
  let sum = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = Math.abs(gray[i + 1] - gray[i - 1]);
      const gy = Math.abs(gray[i + w] - gray[i - w]);
      sum += gx + gy;
      count++;
    }
  }
  return count > 0 ? sum / count : 0;
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

export default function ScannerPage() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const guideRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Stability + sharpness detection refs for Live Auto-Scan
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevSampleRef = useRef<Uint8Array | null>(null);
  const lastScannedSampleRef = useRef<Uint8Array | null>(null);
  const steadyTicksRef = useRef<number>(0);
  const autoScanBusyRef = useRef<boolean>(false);

  // Mode: starts in Single Card mode with Continuous Auto-Scan enabled by default
  const [scanMode, setScanMode] = useState<"single" | "binder" | "pregrade">(
    "single"
  );
  const [autoScanEnabled, setAutoScanEnabled] = useState(true);
  const [turboAutoAdd, setTurboAutoAdd] = useState(false);
  const [autoStatus, setAutoStatus] = useState<
    "idle" | "aiming" | "blurry" | "steady" | "scanning" | "matched"
  >("idle");

  // Camera hardware controls (HD stream, Zoom, Lens Switcher, Torch, Tap-to-Refocus)
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraRes, setCameraRes] = useState<string>("");
  const [rearDevices, setRearDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string>("");
  const [zoomRange, setZoomRange] = useState<{
    min: number;
    max: number;
    step: number;
  } | null>(null);
  const [zoomValue, setZoomValue] = useState<number>(1);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [focusPulse, setFocusPulse] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [hasNativeAndroidScanner, setHasNativeAndroidScanner] = useState(false);
  const [forceWebCameraInApp, setForceWebCameraInApp] = useState(false);

  // Single-card manual capture & live overlay state
  const [lastBlob, setLastBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResponse | null>(null);
  const [liveOverlay, setLiveOverlay] = useState<{
    result: ScanResponse;
    blob: Blob;
    candidateIdx: number;
  } | null>(null);

  // Shared card options
  const [variant, setVariant] = useState("normal");
  const [quantityInput, setQuantityInput] = useState("1");
  const parsedQuantity = Math.max(
    1,
    Math.min(99, Number.parseInt(quantityInput, 10) || 1)
  );
  const [isGraded, setIsGraded] = useState(false);
  const [gradingCompany, setGradingCompany] = useState("ACE");
  const [gradeValue, setGradeValue] = useState("10");
  const [customCollections, setCustomCollections] = useState<
    CustomCollectionOption[]
  >([]);
  const [selectedCustomColId, setSelectedCustomColId] = useState("");
  const [collectorOnly, setCollectorOnly] = useState(false);

  // Undoable toast + session log
  const [undoToast, setUndoToast] = useState<{
    label: string;
    itemId?: string;
  } | null>(null);
  const [sessionLog, setSessionLog] = useState<string[]>([]);

  // Binder Page Scanner state
  const [binderLayout, setBinderLayout] = useState<BinderLayoutId>("3x3");
  const [binderScanning, setBinderScanning] = useState(false);
  const [binderSlots, setBinderSlots] = useState<BinderSlot[]>([]);
  const [binderSummary, setBinderSummary] = useState<{
    layoutLabel: string;
    totalSlots: number;
    detectedCount: number;
    emptyCount: number;
  } | null>(null);
  const [binderSaving, setBinderSaving] = useState(false);
  const [binderMsg, setBinderMsg] = useState<string | null>(null);

  // Pre-Grading Checker state (rough centering, whitening & UK ROI tool)
  const [preGradeSide, setPreGradeSide] = useState<"front" | "back">("front");
  const [preGradeFrontBlob, setPreGradeFrontBlob] = useState<Blob | null>(null);
  const [preGradeBackBlob, setPreGradeBackBlob] = useState<Blob | null>(null);
  const [preGradeScanning, setPreGradeScanning] = useState(false);
  const [preGradeError, setPreGradeError] = useState<string | null>(null);
  const [preGradeResult, setPreGradeResult] =
    useState<PreGradeResponseData | null>(null);

  useEffect(() => {
    const bridge = (
      window as unknown as {
        PkmNativeScanner?: {
          isAvailable?: () => boolean;
          openScanner?: (mode: string) => void;
        };
      }
    ).PkmNativeScanner;
    if (bridge?.isAvailable?.()) {
      setHasNativeAndroidScanner(true);
    }

    fetch("/api/custom-collections")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.collections && setCustomCollections(d.collections))
      .catch(() => {});
  }, []);

  const applyCameraZoom = useCallback(async (nextZoom: number) => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track) return;
    try {
      await track.applyConstraints({
        advanced: [{ zoom: nextZoom } as MediaTrackConstraintSet],
      });
      setZoomValue(nextZoom);
    } catch {
      // Some lenses reject fractional zoom steps
    }
  }, []);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const triggerRefocus = async () => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track) return;
    setFocusPulse(true);
    setTimeout(() => setFocusPulse(false), 600);
    try {
      const caps = (track.getCapabilities?.() ?? {}) as ExtendedTrackCapabilities;
      if (caps.focusMode?.includes("single-shot")) {
        await track.applyConstraints({
          advanced: [{ focusMode: "single-shot" } as MediaTrackConstraintSet],
        });
      }
      if (caps.focusMode?.includes("continuous")) {
        setTimeout(() => {
          track
            .applyConstraints({
              advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet],
            })
            .catch(() => {});
        }, 350);
      }
    } catch {
      // Non-fatal
    }
  };

  /**
   * Opens the rear camera using NATIVE LANDSCAPE high-res constraints (2560x1440 / 1920x1080)
   * so Android Camera2 (e.g. Xiaomi 14) doesn't fall back to a blurry 640x480 portrait stream.
   * Applies continuous autofocus + slight default zoom (~1.8x in single-card mode) so large
   * phone sensors stay comfortably inside their sharp minimum focus distance!
   */
  const startCamera = useCallback(
    async (
      explicitDeviceId?: string,
      modeForZoom: "single" | "binder" | "pregrade" = "single"
    ) => {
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
        // Stop old stream when explicitly switching lenses
        if (explicitDeviceId && streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }

        const existing = streamRef.current;
        const isLive =
          existing &&
          existing.getVideoTracks().some((t) => t.readyState === "live");

        let stream: MediaStream | null = isLive ? existing : null;

        if (!stream) {
          const savedId =
            explicitDeviceId ||
            (typeof window !== "undefined"
              ? window.localStorage.getItem(LENS_STORAGE_KEY) || ""
              : "");

          // Try native high-res landscape constraints first (critical for Android Chrome sharpness!)
          const constraintAttempts: MediaStreamConstraints[] = [
            {
              video: {
                ...(savedId
                  ? { deviceId: { exact: savedId } }
                  : { facingMode: { ideal: "environment" } }),
                width: { ideal: 2560, min: 1280 },
                height: { ideal: 1440, min: 720 },
                frameRate: { ideal: 30 },
              },
              audio: false,
            },
            {
              video: {
                ...(savedId
                  ? { deviceId: { exact: savedId } }
                  : { facingMode: { ideal: "environment" } }),
                width: { ideal: 1920 },
                height: { ideal: 1080 },
              },
              audio: false,
            },
            {
              video: { facingMode: { ideal: "environment" } },
              audio: false,
            },
          ];

          for (const constraints of constraintAttempts) {
            try {
              stream = await navigator.mediaDevices.getUserMedia(constraints);
              if (stream) break;
            } catch {
              // Fall back to next tier
            }
          }
        }

        if (!stream) {
          throw new Error("Unable to open rear camera");
        }

        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];

        // Configure continuous autofocus, continuous exposure, torch & smart zoom
        if (track) {
          const settings = track.getSettings?.();
          if (settings?.width && settings?.height) {
            setCameraRes(`${settings.width}×${settings.height}`);
          }
          if (settings?.deviceId) {
            setActiveDeviceId(settings.deviceId);
          }

          const caps = (track.getCapabilities?.() ??
            {}) as ExtendedTrackCapabilities;
          setTorchSupported(Boolean(caps.torch));
          setTorchOn(false);

          // Apply hardware constraints individually so Android Chrome never drops zoom
          // if exposureMode or focusMode is partially unsupported on a given lens.
          if (caps.focusMode?.includes("continuous")) {
            await track
              .applyConstraints({
                advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet],
              })
              .catch(() => {});
          }
          if (caps.exposureMode?.includes("continuous")) {
            await track
              .applyConstraints({
                advanced: [{ exposureMode: "continuous" } as MediaTrackConstraintSet],
              })
              .catch(() => {});
          }

          if (caps.zoom && caps.zoom.max > caps.zoom.min) {
            const maxZoom = Math.min(4, caps.zoom.max);
            const range = {
              min: caps.zoom.min,
              max: maxZoom,
              step: caps.zoom.step || 0.1,
            };
            setZoomRange(range);
            // Default to ~1.8x zoom in Single Card mode (keeps flagship f/1.6 sensors inside sharp focus distance)
            // and 1.5x in Binder mode (reduces corner softness / edge distortion on top-left & bottom-right pockets!)
            const idealZoom =
              modeForZoom === "binder"
                ? Math.min(maxZoom, Math.max(range.min, 1.4))
                : Math.min(maxZoom, Math.max(range.min, 1.8));
            await track
              .applyConstraints({
                advanced: [{ zoom: idealZoom } as MediaTrackConstraintSet],
              })
              .catch(() => {});
            const appliedZoom =
              (track.getSettings?.() as { zoom?: number } | undefined)?.zoom ??
              idealZoom;
            setZoomValue(Math.round(appliedZoom * 10) / 10);
          } else {
            setZoomRange(null);
            setZoomValue(1);
          }
        }

        // Enumerate rear cameras so multi-lens phones (Xiaomi 14, Pixel, Samsung) can switch lenses
        if (navigator.mediaDevices?.enumerateDevices) {
          const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
          const cams = all.filter((d) => d.kind === "videoinput");
          const rear = cams.filter(
            (d) => !/front|user|selfie/i.test(d.label || "")
          );
          setRearDevices(rear.length > 0 ? rear : cams);
        }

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
          "Could not open rear camera. Use 'Photo / Upload' below (uses your phone's full-resolution native camera app)."
        );
      }
    },
    []
  );

  useEffect(() => {
    const bridge = (
      window as unknown as {
        PkmNativeScanner?: {
          isAvailable?: () => boolean;
        };
      }
    ).PkmNativeScanner;
    const isNative = Boolean(bridge?.isAvailable?.());
    if (!isNative || forceWebCameraInApp || scanMode === "pregrade") {
      startCamera(undefined, scanMode);
    }
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [startCamera, forceWebCameraInApp, scanMode]);

  const cycleRearLens = async () => {
    if (rearDevices.length < 2) return;
    const currIdx = rearDevices.findIndex((d) => d.deviceId === activeDeviceId);
    const next = rearDevices[(currIdx + 1) % rearDevices.length];
    if (!next?.deviceId) return;
    try {
      window.localStorage.setItem(LENS_STORAGE_KEY, next.deviceId);
    } catch {
      // ignore storage errors
    }
    await startCamera(next.deviceId, scanMode);
  };

  const resetForNextScan = useCallback(() => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setResult(null);
    setLastBlob(null);
    setLiveOverlay(null);
    steadyTicksRef.current = 0;
    if (videoRef.current) {
      if (streamRef.current && videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
      }
      videoRef.current.play().catch(() => {
        startCamera(undefined, scanMode);
      });
    }
  }, [previewUrl, startCamera, scanMode]);

  /**
   * Maps the on-screen dashed guide rectangle onto a source image/video of dimensions (srcW, srcH),
   * accounting for CSS `object-cover` scaling.
   */
  const computeGuideCropRect = useCallback(
    (srcW: number, srcH: number) => {
      const video = videoRef.current;
      const vRect = video?.getBoundingClientRect();
      const gRect = guideRef.current?.getBoundingClientRect();
      if (!vRect || !gRect || vRect.width <= 0 || vRect.height <= 0) {
        return { sx: 0, sy: 0, sw: srcW, sh: srcH };
      }
      const scale = Math.max(vRect.width / srcW, vRect.height / srcH);
      const renderedW = srcW * scale;
      const renderedH = srcH * scale;
      const offsetX = (renderedW - vRect.width) / 2;
      const offsetY = (renderedH - vRect.height) / 2;

      const sx = Math.max(0, (gRect.left - vRect.left + offsetX) / scale);
      const sy = Math.max(0, (gRect.top - vRect.top + offsetY) / scale);
      const sw = Math.min(srcW - sx, gRect.width / scale);
      const sh = Math.min(srcH - sy, gRect.height / scale);
      return { sx, sy, sw, sh };
    },
    []
  );

  /**
   * Captures the exact guide region directly from the HD `<video>` frame (e.g. 1440x2560).
   * Using `<video>` guarantees 1:1 pixel-for-pixel FOV & orientation alignment with the
   * on-screen dashed guide boxes (unlike `ImageCapture.takePhoto()`, whose 4:3 still sensor
   * FOV & EXIF orientation differ from the 9:16 preview stream and shift the crop!).
   */
  const captureLiveVideoCrop = useCallback(
    async (targetW: number, targetH: number): Promise<Blob | null> => {
      const video = videoRef.current;
      if (!video || !video.videoWidth || !video.videoHeight) return null;

      const { sx, sy, sw, sh } = computeGuideCropRect(
        video.videoWidth,
        video.videoHeight
      );

      // Preserve native pixel sharpness without upscaling blurry pixels
      const outW = Math.min(targetW, Math.max(320, Math.round(sw)));
      const outH = Math.min(targetH, Math.max(440, Math.round(sh)));

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;

      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, outW, outH);
      return new Promise<Blob | null>((resolve) =>
        canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.92)
      );
    },
    [computeGuideCropRect]
  );

  const sampleGuideGrayscale = useCallback((): {
    gray: Uint8Array;
    w: number;
    h: number;
  } | null => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return null;

    const w = 64;
    const h = 88;
    if (!sampleCanvasRef.current) {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      sampleCanvasRef.current = c;
    }
    const canvas = sampleCanvasRef.current;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;

    const { sx, sy, sw, sh } = computeGuideCropRect(
      video.videoWidth,
      video.videoHeight
    );
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h).data;
    const gray = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < imgData.length; i += 4, p++) {
      gray[p] = Math.round(
        0.299 * imgData[i] + 0.587 * imgData[i + 1] + 0.114 * imgData[i + 2]
      );
    }
    return { gray, w, h };
  }, [computeGuideCropRect]);

  const addCandidateToCollection = useCallback(
    async (
      candidate: ScanCandidate,
      opts?: { qty?: number; varName?: string; keepLive?: boolean }
    ) => {
      const qty = opts?.qty ?? parsedQuantity;
      const varName = opts?.varName ?? variant;
      const res = await fetch("/api/collection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardId: candidate.cardId,
          variant: varName,
          condition: "NM",
          isGraded,
          excludeFromDecks: collectorOnly,
          customCollectionId: selectedCustomColId || null,
          gradingCompany: isGraded ? gradingCompany : null,
          gradeValue: isGraded ? gradeValue : null,
          quantity: qty,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        playScanChime();
        const label = `${qty}× ${candidate.name} (${candidate.setName} #${candidate.localId})${isGraded ? ` [${gradingCompany} ${gradeValue}]` : ` [${varName}]`}`;
        setSessionLog((prev) => [label, ...prev]);
        setUndoToast({ label, itemId: data.item?.id });
        setQuantityInput("1");
        if (opts?.keepLive) {
          setLiveOverlay(null);
          setAutoStatus("aiming");
        } else {
          resetForNextScan();
        }
      }
    },
    [
      parsedQuantity,
      variant,
      isGraded,
      collectorOnly,
      selectedCustomColId,
      gradingCompany,
      gradeValue,
      resetForNextScan,
    ]
  );

  const undoLastAdd = async () => {
    if (!undoToast?.itemId) {
      setUndoToast(null);
      return;
    }
    await fetch(`/api/collection?id=${encodeURIComponent(undoToast.itemId)}`, {
      method: "DELETE",
    }).catch(() => {});
    setSessionLog((prev) => prev.filter((l) => l !== undoToast.label));
    setUndoToast(null);
  };

  // Continuous Barcode-Style Live Auto-Scan Loop (with Blur / Focus Gate!)
  useEffect(() => {
    if (
      scanMode !== "single" ||
      !autoScanEnabled ||
      !cameraReady ||
      previewUrl
    ) {
      setAutoStatus("idle");
      return;
    }

    setAutoStatus("aiming");
    const timer = setInterval(async () => {
      if (autoScanBusyRef.current) return;
      if (liveOverlay) return;

      const sampled = sampleGuideGrayscale();
      if (!sampled) return;
      const { gray, w, h } = sampled;

      // Ignore empty flat desk / dark background
      if (frameStdDev(gray) < 18) {
        steadyTicksRef.current = 0;
        prevSampleRef.current = gray;
        setAutoStatus("aiming");
        return;
      }

      // Blur gate: don't scan out-of-focus close-ups!
      const sharp = frameSharpness(gray, w, h);
      if (sharp < 13) {
        steadyTicksRef.current = 0;
        prevSampleRef.current = gray;
        setAutoStatus("blurry");
        return;
      }

      // If this is still the same card sitting motionless in frame, wait until swapped
      if (
        lastScannedSampleRef.current &&
        frameMad(gray, lastScannedSampleRef.current) < 13
      ) {
        prevSampleRef.current = gray;
        return;
      }

      if (prevSampleRef.current) {
        const diff = frameMad(gray, prevSampleRef.current);
        if (diff < 8.5) {
          steadyTicksRef.current += 1;
          setAutoStatus("steady");
        } else {
          steadyTicksRef.current = 0;
          setAutoStatus("aiming");
        }
      }
      prevSampleRef.current = gray;

      // Held steady & sharp for ~0.6s -> auto-capture & match locally!
      if (steadyTicksRef.current >= 2) {
        steadyTicksRef.current = 0;
        autoScanBusyRef.current = true;
        setAutoStatus("scanning");

        try {
          // Use high-res crop (756x1056) for sharp OCR & visual fingerprinting
          const blob = await captureLiveVideoCrop(756, 1056);
          if (!blob) return;
          lastScannedSampleRef.current = gray;

          const form = new FormData();
          form.append("image", blob, "live-scan.jpg");
          form.append("useAiFallback", "false");
          form.append("fastMode", "true");
          form.append("skipAutoCrop", "true");

          const res = await fetch("/api/scan", { method: "POST", body: form });
          if (res.status === 401) {
            window.location.href = "/login";
            return;
          }
          if (!res.ok) return;
          const data: ScanResponse = await res.json();
          const top = data.candidates?.[0];

          // Strict threshold (>= 68% with chance-adjusted scoring) eliminates false positives
          if (top && top.confidence >= 68) {
            if (turboAutoAdd && top.confidence >= 90) {
              setAutoStatus("matched");
              await addCandidateToCollection(top, {
                qty: 1,
                varName: data.suggestedVariant || variant,
                keepLive: true,
              });
            } else {
              playScanChime();
              setAutoStatus("matched");
              if (data.suggestedVariant) setVariant(data.suggestedVariant);
              setLiveOverlay({ result: data, blob, candidateIdx: 0 });
            }
          } else {
            setAutoStatus("aiming");
          }
        } finally {
          autoScanBusyRef.current = false;
        }
      }
    }, 300);

    return () => clearInterval(timer);
  }, [
    scanMode,
    autoScanEnabled,
    cameraReady,
    previewUrl,
    liveOverlay,
    turboAutoAdd,
    variant,
    sampleGuideGrayscale,
    captureLiveVideoCrop,
    addCandidateToCollection,
  ]);

  const compressUploadedImage = (
    img: HTMLImageElement,
    maxDim: number
  ): Promise<Blob | null> => {
    return new Promise((resolve) => {
      const scale = Math.min(
        1,
        maxDim / Math.max(img.naturalWidth, img.naturalHeight)
      );
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.9);
    });
  };

  const submitSingleScan = async (
    blob: Blob,
    useAiFallback: boolean,
    opts?: { intoOverlay?: boolean; skipAutoCrop?: boolean }
  ) => {
    setScanning(true);
    try {
      const form = new FormData();
      form.append("image", blob, "card-scan.jpg");
      form.append("useAiFallback", String(useAiFallback));
      if (opts?.skipAutoCrop) form.append("skipAutoCrop", "true");

      const res = await fetch("/api/scan", { method: "POST", body: form });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      const data: ScanResponse = await res.json();
      if (res.ok) {
        if (data.suggestedVariant) setVariant(data.suggestedVariant);
        if (opts?.intoOverlay) {
          setLiveOverlay({ result: data, blob, candidateIdx: 0 });
        } else {
          setResult(data);
        }
      }
    } finally {
      setScanning(false);
    }
  };

  const handleManualSingleCapture = async () => {
    if (previewUrl) {
      resetForNextScan();
      return;
    }
    const blob = await captureLiveVideoCrop(840, 1172);
    if (!blob) return;
    setLastBlob(blob);
    setPreviewUrl(URL.createObjectURL(blob));
    await submitSingleScan(blob, false, { skipAutoCrop: true });
  };

  const handleSingleFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = async () => {
      const blob = await compressUploadedImage(img, 1400);
      URL.revokeObjectURL(url);
      if (!blob) return;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setLastBlob(blob);
      setPreviewUrl(URL.createObjectURL(blob));
      await submitSingleScan(blob, false);
    };
    img.src = url;
    e.target.value = "";
  };

  // --- Binder Page Scanner Handlers ---
  const submitBinderScan = async (blob: Blob) => {
    setBinderScanning(true);
    setBinderMsg(null);
    try {
      const form = new FormData();
      form.append("image", blob, "binder-page.jpg");
      form.append("layout", binderLayout);

      const res = await fetch("/api/scan/binder", {
        method: "POST",
        body: form,
      });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setBinderMsg(data.error ?? "Failed to scan binder page.");
        return;
      }
      playScanChime();
      setBinderSummary({
        layoutLabel: data.layoutLabel,
        totalSlots: data.totalSlots,
        detectedCount: data.detectedCount,
        emptyCount: data.emptyCount,
      });
      setBinderSlots(
        (data.slots ?? []).map(
          (
            s: Omit<
              BinderSlot,
              "included" | "selectedCandidateIdx" | "quantity" | "variant"
            >
          ) => ({
            ...s,
            included: !s.isEmpty && (s.candidates[0]?.confidence ?? 0) >= 55,
            selectedCandidateIdx: 0,
            quantity: 1,
            variant: "normal",
          })
        )
      );
    } finally {
      setBinderScanning(false);
    }
  };

  const handleBinderCapture = async () => {
    const meta = LAYOUT_META[binderLayout];
    // Captures exact pixel-aligned guide crop from the HD video stream (1440x2560)
    const targetW = meta.cols * 500;
    const targetH = meta.rows * 700;
    const blob = await captureLiveVideoCrop(targetW, targetH);
    if (!blob) return;
    await submitBinderScan(blob);
  };

  const handleBinderUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = async () => {
      const blob = await compressUploadedImage(img, 2600);
      URL.revokeObjectURL(url);
      if (!blob) return;
      await submitBinderScan(blob);
    };
    img.src = url;
    e.target.value = "";
  };

  const rescueBinderSlotWithAi = async (slotIndex: number) => {
    const slot = binderSlots.find((s) => s.slotIndex === slotIndex);
    if (!slot) return;
    setBinderSlots((prev) =>
      prev.map((s) =>
        s.slotIndex === slotIndex
          ? { ...s, rescuingAi: true, aiNote: null }
          : s
      )
    );
    try {
      const blob = await dataUrlToBlob(slot.previewDataUrl);
      const form = new FormData();
      form.append("image", blob, `pocket-${slotIndex + 1}.jpg`);
      form.append("useAiFallback", "true");
      form.append("skipAutoCrop", "true");
      const res = await fetch("/api/scan", { method: "POST", body: form });
      const data: ScanResponse = await res.json();
      if (res.ok && data.candidates?.length > 0) {
        setBinderSlots((prev) =>
          prev.map((s) =>
            s.slotIndex === slotIndex
              ? {
                  ...s,
                  candidates: data.candidates.slice(0, 3),
                  selectedCandidateIdx: 0,
                  included: true,
                  topConfidence: data.candidates[0].confidence,
                  rescuingAi: false,
                  aiNote: data.aiSummary?.name
                    ? `AI read: ${data.aiSummary.name}`
                    : data.aiNotice,
                }
              : s
          )
        );
      } else {
        setBinderSlots((prev) =>
          prev.map((s) =>
            s.slotIndex === slotIndex
              ? {
                  ...s,
                  rescuingAi: false,
                  aiNote: data.aiNotice ?? "No strong AI match for this pocket.",
                }
              : s
          )
        );
      }
    } catch {
      setBinderSlots((prev) =>
        prev.map((s) =>
          s.slotIndex === slotIndex
            ? { ...s, rescuingAi: false, aiNote: "AI request failed." }
            : s
        )
      );
    }
  };

  const addAllBinderSlots = async () => {
    const selected = binderSlots.filter(
      (s) => s.included && s.candidates[s.selectedCandidateIdx]
    );
    if (selected.length === 0) return;

    setBinderSaving(true);
    setBinderMsg(null);
    try {
      const items = selected.map((s) => ({
        cardId: s.candidates[s.selectedCandidateIdx].cardId,
        variant: s.variant,
        condition: "NM" as const,
        isGraded: false,
        excludeFromDecks: collectorOnly,
        customCollectionId: selectedCustomColId || null,
        quantity: s.quantity,
      }));
      const res = await fetch("/api/collection/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      const data = await res.json();
      if (res.ok) {
        playScanChime();
        const totalCopies = items.reduce((sum, i) => sum + i.quantity, 0);
        setSessionLog((prev) => [
          `Binder Page: added ${totalCopies} cards across ${data.imported ?? items.length} pockets`,
          ...prev,
        ]);
        setBinderMsg(
          `Added ${totalCopies} cards (${items.length} pockets) to your collection!`
        );
        setBinderSlots([]);
        setBinderSummary(null);
      } else {
        setBinderMsg(data.error ?? "Failed to save binder page.");
      }
    } finally {
      setBinderSaving(false);
    }
  };

  // --- Pre-Grading Checker Handlers ---
  const submitPreGrade = async (
    frontBlob: Blob,
    backBlob: Blob | null,
    skipAutoCrop = false
  ) => {
    setPreGradeScanning(true);
    setPreGradeError(null);
    try {
      const form = new FormData();
      form.append("frontImage", frontBlob, "front.jpg");
      if (backBlob) form.append("backImage", backBlob, "back.jpg");
      if (skipAutoCrop) form.append("skipAutoCrop", "true");

      const res = await fetch("/api/scan/pregrade", {
        method: "POST",
        body: form,
      });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setPreGradeError(data.error ?? "Failed to analyze card.");
        return;
      }
      playScanChime();
      setPreGradeResult(data as PreGradeResponseData);
    } finally {
      setPreGradeScanning(false);
    }
  };

  const handlePreGradeCapture = async () => {
    const blob = await captureLiveVideoCrop(900, 1256);
    if (!blob) return;
    if (preGradeSide === "front") {
      setPreGradeFrontBlob(blob);
      await submitPreGrade(blob, preGradeBackBlob, true);
    } else {
      setPreGradeBackBlob(blob);
      if (preGradeFrontBlob) {
        await submitPreGrade(preGradeFrontBlob, blob, true);
      } else {
        setPreGradeSide("front");
      }
    }
  };

  const handlePreGradeUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = async () => {
      const blob = await compressUploadedImage(img, 1600);
      URL.revokeObjectURL(url);
      if (!blob) return;
      if (preGradeSide === "front") {
        setPreGradeFrontBlob(blob);
        await submitPreGrade(blob, preGradeBackBlob, false);
      } else {
        setPreGradeBackBlob(blob);
        if (preGradeFrontBlob) {
          await submitPreGrade(preGradeFrontBlob, blob, false);
        } else {
          setPreGradeSide("front");
        }
      }
    };
    img.src = url;
    e.target.value = "";
  };

  const resetPreGrade = () => {
    setPreGradeFrontBlob(null);
    setPreGradeBackBlob(null);
    setPreGradeResult(null);
    setPreGradeError(null);
    setPreGradeSide("front");
  };

  const activeLayoutMeta = LAYOUT_META[binderLayout];
  const overlayCandidate =
    liveOverlay?.result.candidates[liveOverlay.candidateIdx] ?? null;

  return (
    <div className="space-y-4 max-w-2xl mx-auto pb-20">
      {/* Header + Single Card / Binder Page Toggle */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Camera className="w-6 h-6" style={{ color: "var(--accent)" }} />
            <span>Card Scanner</span>
          </h1>
          <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
            Tip: Use <strong>1.8×–2.5× Zoom</strong> &amp; hold ~25cm back so flagship phone lenses stay tack-sharp (or tap the viewfinder to refocus).
          </p>
        </div>

        <div
          className="inline-flex rounded-xl p-1 border"
          style={{ backgroundColor: "var(--surface)" }}
          role="group"
          aria-label="Scanner Mode"
        >
          <button
            type="button"
            onClick={() => {
              setScanMode("single");
              setBinderSlots([]);
              setBinderSummary(null);
              if (zoomRange) {
                applyCameraZoom(Math.min(zoomRange.max, Math.max(zoomRange.min, 1.8)));
              }
            }}
            className="px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5"
            style={{
              backgroundColor:
                scanMode === "single" ? "var(--accent)" : "transparent",
              color:
                scanMode === "single" ? "var(--accent-fg)" : "var(--text)",
            }}
          >
            <ScanLine className="w-3.5 h-3.5" />
            <span>Single Card</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setScanMode("binder");
              setAutoScanEnabled(false);
              setLiveOverlay(null);
              resetForNextScan();
              if (zoomRange) {
                applyCameraZoom(
                  Math.min(zoomRange.max, Math.max(zoomRange.min, 1.4))
                );
              }
            }}
            className="px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5"
            style={{
              backgroundColor:
                scanMode === "binder" ? "var(--accent)" : "transparent",
              color:
                scanMode === "binder" ? "var(--accent-fg)" : "var(--text)",
            }}
          >
            <Grid3X3 className="w-3.5 h-3.5" />
            <span>Binder Page</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setScanMode("pregrade");
              setAutoScanEnabled(false);
              setLiveOverlay(null);
              setBinderSlots([]);
              setBinderSummary(null);
              resetForNextScan();
              if (zoomRange) {
                applyCameraZoom(
                  Math.min(zoomRange.max, Math.max(zoomRange.min, 1.8))
                );
              }
            }}
            className="px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5"
            style={{
              backgroundColor:
                scanMode === "pregrade" ? "var(--accent)" : "transparent",
              color:
                scanMode === "pregrade" ? "var(--accent-fg)" : "var(--text)",
            }}
          >
            <Award className="w-3.5 h-3.5" />
            <span>Pre-Grade</span>
          </button>
        </div>
      </div>

      {/* Native Android CameraX + Google ML Kit Studio (replaces broken WebView camera box!) */}
      {hasNativeAndroidScanner && scanMode !== "pregrade" && !forceWebCameraInApp ? (
        <div className="card-surface p-6 text-center space-y-4">
          <div
            className="w-16 h-16 rounded-2xl mx-auto flex items-center justify-center shadow-lg"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-fg)",
            }}
          >
            <Camera className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold">
              Native CameraX + ML Kit Scanner
            </h2>
            <p className="text-xs max-w-sm mx-auto" style={{ color: "var(--text-muted)" }}>
              Uses your phone&apos;s native telephoto zoom (1.5×–3×), hardware tap-to-focus, and 30ms on-device Google ML Kit OCR for sharp Single Card &amp; 9-Pocket Binder scanning.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-md mx-auto">
            <button
              type="button"
              onClick={() =>
                (
                  window as unknown as {
                    PkmNativeScanner?: { openScanner?: (mode: string) => void };
                  }
                ).PkmNativeScanner?.openScanner?.("single")
              }
              className="btn-primary py-3 text-sm font-bold inline-flex items-center justify-center gap-2"
            >
              <ScanLine className="w-4 h-4" />
              <span>Scan Single Card</span>
            </button>
            <button
              type="button"
              onClick={() =>
                (
                  window as unknown as {
                    PkmNativeScanner?: { openScanner?: (mode: string) => void };
                  }
                ).PkmNativeScanner?.openScanner?.("binder")
              }
              className="btn-secondary py-3 text-sm font-bold inline-flex items-center justify-center gap-2"
            >
              <Grid3X3 className="w-4 h-4" />
              <span>Scan 9-Pocket Binder</span>
            </button>
          </div>
          <div className="pt-2 border-t flex flex-wrap items-center justify-center gap-3 text-[11px]">
            <button
              type="button"
              onClick={() => setForceWebCameraInApp(true)}
              className="underline opacity-75 hover:opacity-100"
            >
              Use Browser Upload / Web Camera Instead
            </button>
            <button
              type="button"
              onClick={() =>
                (
                  window as unknown as {
                    PkmNativeScanner?: { openServerSettings?: () => void };
                  }
                ).PkmNativeScanner?.openServerSettings?.()
              }
              className="underline opacity-75 hover:opacity-100"
            >
              Change Server URL
            </button>
          </div>
        </div>
      ) : null}

      {/* Undoable Quick-Add Toast */}
      {undoToast && (
        <div
          className="card-surface p-3 flex items-center justify-between gap-2 text-xs border"
          style={{
            backgroundColor: "rgba(16,185,129,0.14)",
            borderColor: "var(--success)",
          }}
        >
          <span
            className="font-semibold truncate"
            style={{ color: "var(--success)" }}
          >
            Added: {undoToast.label}
          </span>
          <button
            type="button"
            onClick={undoLastAdd}
            className="btn-secondary text-[11px] px-2.5 py-1 inline-flex items-center gap-1 shrink-0"
          >
            <Undo2 className="w-3 h-3" />
            <span>Undo</span>
          </button>
        </div>
      )}

      {/* Mode Controls Bar */}
      {scanMode === "single" ? (
        <div className="card-surface p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <label className="flex items-center gap-2 cursor-pointer font-semibold">
            <input
              type="checkbox"
              checked={autoScanEnabled}
              onChange={(e) => {
                const next = e.target.checked;
                setAutoScanEnabled(next);
                lastScannedSampleRef.current = null;
                steadyTicksRef.current = 0;
                if (next && previewUrl) resetForNextScan();
              }}
              className="w-4 h-4 accent-current"
            />
            <Zap
              className="w-4 h-4"
              style={{
                color: autoScanEnabled ? "var(--success)" : "var(--text-muted)",
              }}
            />
            <span>Continuous Auto-Scan</span>
          </label>

          {autoScanEnabled && (
            <label className="flex items-center gap-1.5 cursor-pointer text-[11px] opacity-90">
              <input
                type="checkbox"
                checked={turboAutoAdd}
                onChange={(e) => setTurboAutoAdd(e.target.checked)}
                className="w-3.5 h-3.5 accent-current"
              />
              <span>Hands-Free Auto-Add (≥90%)</span>
            </label>
          )}
        </div>
      ) : scanMode === "binder" ? (
        <div className="card-surface p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">Binder Sheet Layout:</span>
            <div className="flex flex-wrap gap-1.5">
              {(["3x3", "2x2", "3x4"] as BinderLayoutId[]).map((lid) => (
                <button
                  key={lid}
                  type="button"
                  onClick={() => setBinderLayout(lid)}
                  className="px-2.5 py-1 rounded-lg border font-semibold"
                  style={
                    binderLayout === lid
                      ? {
                          backgroundColor: "var(--accent)",
                          color: "var(--accent-fg)",
                          borderColor: "var(--accent)",
                        }
                      : { backgroundColor: "var(--surface-2)" }
                  }
                >
                  {LAYOUT_META[lid].label}
                </button>
              ))}
            </div>
          </div>
          <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Tip for sharp top-left &amp; bottom-right corners: flagship wide lenses soften at the edges up close — step back slightly at <strong>1.5×–2× Zoom</strong>, hold the phone flat parallel to the page, or tap <strong>Native Camera / Upload</strong> for full-MP corner-to-corner focus.
          </p>
        </div>
      ) : (
        <div className="card-surface p-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold flex items-center gap-1.5">
              <Award className="w-4 h-4" style={{ color: "var(--accent)" }} />
              <span>Rough Pre-Grading Check</span>
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setPreGradeSide("front")}
                className="px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1"
                style={
                  preGradeSide === "front"
                    ? {
                        backgroundColor: "var(--accent)",
                        color: "var(--accent-fg)",
                        borderColor: "var(--accent)",
                      }
                    : { backgroundColor: "var(--surface-2)" }
                }
              >
                {preGradeFrontBlob && <Check className="w-3 h-3" />}
                <span>1. Front</span>
              </button>
              <button
                type="button"
                onClick={() => setPreGradeSide("back")}
                className="px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1"
                style={
                  preGradeSide === "back"
                    ? {
                        backgroundColor: "var(--accent)",
                        color: "var(--accent-fg)",
                        borderColor: "var(--accent)",
                      }
                    : { backgroundColor: "var(--surface-2)" }
                }
              >
                {preGradeBackBlob && <Check className="w-3 h-3" />}
                <span>2. Back (Optional)</span>
              </button>
            </div>
          </div>
          <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            Checks rough <strong>centering</strong>, <strong>edge/corner whitening</strong>, and <strong>UK grading ROI</strong> (ACE/PSA/CGC). Place card flat out of its sleeve on a dark surface — scan the <strong>Back</strong> too for much clearer whitening detection.
          </p>
        </div>
      )}

      {/* Camera Viewfinder — Hidden when inside Android App's Native Scanner Launcher */}
      {(!hasNativeAndroidScanner || scanMode === "pregrade" || forceWebCameraInApp) && (
      <div className="card-surface overflow-hidden">
        <div
          className="relative aspect-[3/4] max-h-[62dvh] w-full bg-black flex items-center justify-center overflow-hidden"
          onClick={() => {
            if (!previewUrl && !liveOverlay) triggerRefocus();
          }}
        >
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="w-full h-full object-cover"
          />

          {/* Top Camera HUD Bar: Live Resolution, Status Pill, Torch & Lens Switcher */}
          {!previewUrl && (
            <div
              className="absolute top-2.5 inset-x-2.5 z-10 flex items-center justify-between gap-2 pointer-events-none"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-1.5">
                {cameraRes && (
                  <span className="text-[10px] font-mono font-bold bg-black/70 text-white/90 px-2 py-1 rounded-full">
                    {cameraRes}
                    {zoomRange ? ` · ${zoomValue.toFixed(1)}×` : ""}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 pointer-events-auto">
                <button
                  type="button"
                  onClick={triggerRefocus}
                  className="p-2 rounded-full bg-black/70 text-white hover:bg-black/85"
                  title="Tap to Refocus"
                  aria-label="Refocus camera"
                >
                  <Focus className="w-4 h-4" />
                </button>
                {torchSupported && (
                  <button
                    type="button"
                    onClick={toggleTorch}
                    className="p-2 rounded-full text-white"
                    style={{
                      backgroundColor: torchOn
                        ? "#eab308"
                        : "rgba(0,0,0,0.7)",
                      color: torchOn ? "#1c1917" : "#ffffff",
                    }}
                    title={torchOn ? "Turn Flash Off" : "Turn Flash On"}
                    aria-label="Toggle flashlight"
                  >
                    <Flashlight className="w-4 h-4" />
                  </button>
                )}
                {rearDevices.length >= 2 && (
                  <button
                    type="button"
                    onClick={cycleRearLens}
                    className="px-2.5 py-1.5 rounded-full bg-black/70 text-white text-[10px] font-bold inline-flex items-center gap-1 hover:bg-black/85"
                    title="Switch Rear Camera Lens (if blurry on ultrawide/macro)"
                  >
                    <SwitchCamera className="w-3.5 h-3.5" />
                    <span>Lens</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Status Pill Positioned ABOVE the Card Frame (never blocks card title!) */}
          {!previewUrl &&
            (scanMode === "single" || scanMode === "pregrade") &&
            !liveOverlay && (
              <div className="pointer-events-none absolute top-11 inset-x-0 flex justify-center z-10">
                <span
                  className="text-[11px] font-bold px-3 py-1 rounded-full shadow"
                  style={{
                    backgroundColor:
                      scanMode === "pregrade"
                        ? "rgba(0,0,0,0.8)"
                        : autoStatus === "blurry"
                          ? "rgba(239,68,68,0.9)"
                          : autoStatus === "matched"
                            ? "rgba(16,185,129,0.92)"
                            : "rgba(0,0,0,0.78)",
                    color: "#ffffff",
                  }}
                >
                  {scanMode === "pregrade"
                    ? preGradeSide === "front"
                      ? "Step 1: Align card FRONT flat inside frame"
                      : "Step 2: Align card BACK flat inside frame (whitening check)"
                    : autoScanEnabled
                      ? autoStatus === "blurry"
                        ? "Blurry — move back slightly or increase Zoom"
                        : autoStatus === "scanning"
                          ? "Matching card..."
                          : autoStatus === "steady"
                            ? "Sharp & steady..."
                            : autoStatus === "matched"
                              ? "Matched!"
                              : "Auto-Scan ON · Hold card inside frame"
                      : "Align card inside frame · Tap screen to focus"}
                </span>
              </div>
            )}

          {/* Focus Tap Pulse Reticle */}
          {focusPulse && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-10">
              <div className="w-20 h-20 rounded-2xl border-2 border-yellow-400 animate-ping opacity-80" />
            </div>
          )}

          {/* Single-Card Alignment Guide OR Binder Page Grid Guide */}
          {!previewUrl && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center pt-10 pb-4 px-4">
              {scanMode === "single" || scanMode === "pregrade" ? (
                <div
                  ref={guideRef}
                  className="aspect-[63/88] h-[84%] max-w-[82%] rounded-2xl border-2 border-dashed shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] transition-colors"
                  style={{
                    borderColor:
                      scanMode === "pregrade"
                        ? "#22d3ee"
                        : autoStatus === "matched"
                          ? "var(--success)"
                          : autoStatus === "blurry"
                            ? "var(--danger)"
                            : autoStatus === "steady" || autoStatus === "scanning"
                              ? "#facc15"
                              : "var(--accent)",
                  }}
                />
              ) : (
                <div
                  ref={guideRef}
                  className={`${activeLayoutMeta.aspect} h-[88%] max-w-[92%] rounded-xl border-2 border-dashed shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] grid overflow-hidden`}
                  style={{
                    borderColor: "var(--accent)",
                    gridTemplateColumns: `repeat(${activeLayoutMeta.cols}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${activeLayoutMeta.rows}, minmax(0, 1fr))`,
                  }}
                >
                  {Array.from(
                    { length: activeLayoutMeta.rows * activeLayoutMeta.cols },
                    (_, idx) => (
                      <div
                        key={idx}
                        className="border border-white/45 border-dashed flex items-center justify-center"
                      >
                        <span className="text-[10px] font-bold bg-black/55 text-white/90 px-1.5 py-0.5 rounded">
                          {idx + 1}
                        </span>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          )}

          {/* Captured Preview Overlay (manual single-shot mode) */}
          {previewUrl && (
            <div className="absolute inset-0 bg-black flex items-center justify-center">
              <img
                src={previewUrl}
                alt="Captured card"
                className="w-full h-full object-contain"
              />
            </div>
          )}

          {/* LIVE AUTO-SCAN FLOATING OVERLAY HUD */}
          {scanMode === "single" && liveOverlay && overlayCandidate && (
            <div
              className="absolute inset-x-2.5 bottom-2.5 z-20 rounded-2xl border p-3 shadow-2xl space-y-2.5 backdrop-blur-md"
              style={{
                backgroundColor:
                  "color-mix(in srgb, var(--surface) 94%, transparent)",
                borderColor: "var(--success)",
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-2.5">
                <img
                  src={overlayCandidate.thumbUrl}
                  alt={overlayCandidate.name}
                  className="w-14 aspect-[245/342] rounded-lg object-cover shrink-0 shadow"
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="text-[10px] font-extrabold px-2 py-0.5 rounded-full"
                      style={{
                        backgroundColor: "rgba(16,185,129,0.2)",
                        color: "var(--success)",
                      }}
                    >
                      {overlayCandidate.confidence}% ·{" "}
                      {overlayCandidate.matchReason}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setLiveOverlay(null);
                        setAutoStatus("aiming");
                      }}
                      className="p-1 rounded-lg opacity-70 hover:opacity-100"
                      aria-label="Dismiss match"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="font-bold text-sm truncate">
                    {overlayCandidate.name}
                  </div>
                  <div className="text-[11px] opacity-75 truncate">
                    {overlayCandidate.setName} · #{overlayCandidate.localId}
                    {overlayCandidate.avgGbp !== null &&
                    overlayCandidate.avgGbp !== undefined
                      ? ` · ${formatGbp(overlayCandidate.avgGbp)}`
                      : ""}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex gap-1">
                  {(["normal", "reverse", "holo"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setVariant(v)}
                      className="px-2 py-1 rounded-lg text-[11px] font-semibold capitalize border"
                      style={
                        variant === v
                          ? {
                              backgroundColor: "var(--accent)",
                              color: "var(--accent-fg)",
                              borderColor: "var(--accent)",
                            }
                          : { backgroundColor: "var(--surface-2)" }
                      }
                    >
                      {v}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setQuantityInput(String(Math.max(1, parsedQuantity - 1)))
                    }
                    className="w-7 h-7 rounded-lg border flex items-center justify-center"
                    style={{ backgroundColor: "var(--surface-2)" }}
                    aria-label="Decrease quantity"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-7 text-center font-bold">
                    {parsedQuantity}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setQuantityInput(String(Math.min(99, parsedQuantity + 1)))
                    }
                    className="w-7 h-7 rounded-lg border flex items-center justify-center"
                    style={{ backgroundColor: "var(--surface-2)" }}
                    aria-label="Increase quantity"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    addCandidateToCollection(overlayCandidate, {
                      keepLive: true,
                    })
                  }
                  className="btn-primary flex-1 text-xs py-2 inline-flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>Add {parsedQuantity}× &amp; Scan Next</span>
                </button>
                {liveOverlay.result.candidates.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setLiveOverlay((prev) =>
                        prev
                          ? {
                              ...prev,
                              candidateIdx:
                                (prev.candidateIdx + 1) %
                                prev.result.candidates.length,
                            }
                          : null
                      )
                    }
                    className="btn-secondary text-[11px] px-2.5 py-2 shrink-0"
                    title="Cycle to next candidate match"
                  >
                    Next ({liveOverlay.candidateIdx + 1}/
                    {liveOverlay.result.candidates.length})
                  </button>
                )}
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() =>
                    submitSingleScan(liveOverlay.blob, true, {
                      intoOverlay: true,
                      skipAutoCrop: true,
                    })
                  }
                  className="btn-secondary text-[11px] px-2.5 py-2 shrink-0 inline-flex items-center gap-1"
                  title="Use AI Vision for glare/holo"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>AI</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Hardware Zoom Slider (massive focus upgrade for Xiaomi 14 / flagship cameras!) */}
        {zoomRange && !previewUrl && (
          <div
            className="px-4 py-2.5 border-t flex items-center gap-3 text-xs"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <ZoomIn className="w-4 h-4 opacity-75 shrink-0" />
            <span className="font-semibold shrink-0 w-14">
              {zoomValue.toFixed(1)}× Zoom
            </span>
            <input
              type="range"
              min={zoomRange.min}
              max={zoomRange.max}
              step={zoomRange.step || 0.1}
              value={zoomValue}
              onChange={(e) => applyCameraZoom(Number(e.target.value))}
              className="flex-1 accent-current"
              aria-label="Camera Zoom"
            />
            <div className="flex gap-1 shrink-0">
              {[1, 1.5, 2, 3]
                .filter((z) => z >= zoomRange.min && z <= zoomRange.max)
                .map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => applyCameraZoom(z)}
                    className="px-2 py-0.5 rounded text-[10px] font-bold border"
                    style={
                      Math.abs(zoomValue - z) < 0.18
                        ? {
                            backgroundColor: "var(--accent)",
                            color: "var(--accent-fg)",
                            borderColor: "var(--accent)",
                          }
                        : { backgroundColor: "var(--surface)" }
                    }
                  >
                    {z}×
                  </button>
                ))}
            </div>
          </div>
        )}

        {/* Camera Action Buttons */}
        <div className="p-4 space-y-3">
          {cameraError && (
            <p className="text-xs" style={{ color: "var(--warning)" }}>
              {cameraError}
            </p>
          )}

          {scanMode === "single" ? (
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
                  onClick={handleManualSingleCapture}
                  disabled={!cameraReady || scanning}
                  className="btn-primary flex items-center justify-center gap-2 text-sm disabled:opacity-45"
                >
                  <Camera className="w-4 h-4" />
                  <span>{scanning ? "Matching..." : "Scan Card (HD)"}</span>
                </button>
              )}

              <label className="btn-secondary flex items-center justify-center gap-2 text-sm cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>Native Camera / Upload</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleSingleFileUpload}
                  className="hidden"
                />
              </label>
            </div>
          ) : scanMode === "binder" ? (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={handleBinderCapture}
                disabled={!cameraReady || binderScanning}
                className="btn-primary flex items-center justify-center gap-2 text-sm disabled:opacity-45"
              >
                <Grid3X3 className="w-4 h-4" />
                <span>
                  {binderScanning
                    ? "Slicing & Matching..."
                    : `Capture ${activeLayoutMeta.label.split(" ")[0]} (HD)`}
                </span>
              </button>

              <label className="btn-secondary flex items-center justify-center gap-2 text-sm cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>Native Camera / Upload</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleBinderUpload}
                  className="hidden"
                />
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={handlePreGradeCapture}
                disabled={!cameraReady || preGradeScanning}
                className="btn-primary flex items-center justify-center gap-2 text-sm disabled:opacity-45"
              >
                <Award className="w-4 h-4" />
                <span>
                  {preGradeScanning
                    ? "Analyzing Card..."
                    : preGradeSide === "front"
                      ? "Check Front (HD)"
                      : "Check Back (HD)"}
                </span>
              </button>

              <label className="btn-secondary flex items-center justify-center gap-2 text-sm cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>
                  {preGradeSide === "front"
                    ? "Upload Front"
                    : "Upload Back"}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handlePreGradeUpload}
                  className="hidden"
                />
              </label>
            </div>
          )}

          {/* Optional destination Custom Collection + Collector-Only toggle */}
          {scanMode !== "pregrade" && customCollections.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs pt-1 border-t">
              <div className="flex items-center gap-1.5 flex-1 min-w-[180px]">
                <FolderHeart className="w-3.5 h-3.5 opacity-70 shrink-0" />
                <select
                  value={selectedCustomColId}
                  onChange={(e) => setSelectedCustomColId(e.target.value)}
                  className="input-field text-xs py-1.5"
                >
                  <option value="">Save to: Main Binder Only</option>
                  {customCollections.map((c) => (
                    <option key={c.id} value={c.id}>
                      Also assign to: {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-1.5 cursor-pointer text-[11px]">
                <input
                  type="checkbox"
                  checked={collectorOnly}
                  onChange={(e) => setCollectorOnly(e.target.checked)}
                  className="w-3.5 h-3.5"
                />
                <Lock className="w-3 h-3" />
                <span>Collector Only</span>
              </label>
            </div>
          )}
        </div>
      </div>
      )}

      {/* PRE-GRADING CHECKER REPORT */}
      {scanMode === "pregrade" && preGradeError && (
        <div
          className="card-surface p-3 text-xs font-semibold"
          style={{ color: "var(--danger)" }}
        >
          {preGradeError}
        </div>
      )}

      {scanMode === "pregrade" && preGradeResult && (
        <PreGradePanel
          key={`${preGradeResult.analysis.frontCroppedPreview.slice(-24)}-${preGradeResult.analysis.backCroppedPreview ? "back" : "front"}`}
          data={preGradeResult}
          onReset={resetPreGrade}
          onAddBackPhoto={() => {
            setPreGradeSide("back");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      )}

      {/* BINDER PAGE REVIEW GRID */}
      {scanMode === "binder" && binderMsg && (
        <div
          className="card-surface p-3 text-xs font-semibold"
          style={{ color: "var(--success)" }}
        >
          {binderMsg}
        </div>
      )}

      {scanMode === "binder" && binderSummary && binderSlots.length > 0 && (
        <div className="card-surface p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold">
                {binderSummary.layoutLabel} Page Review
              </h2>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Matched {binderSummary.detectedCount} pockets ·{" "}
                {binderSummary.emptyCount} empty skipped · 0 AI credits used
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setBinderSlots([]);
                setBinderSummary(null);
              }}
              className="btn-secondary text-xs px-3 py-1.5 inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Clear Page</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {binderSlots.map((slot) => {
              if (slot.isEmpty) {
                return (
                  <div
                    key={slot.slotIndex}
                    className="p-2.5 rounded-xl border text-xs opacity-55 flex items-center gap-2.5"
                    style={{ backgroundColor: "var(--surface-2)" }}
                  >
                    <img
                      src={slot.previewDataUrl}
                      alt={`Pocket ${slot.slotIndex + 1}`}
                      className="w-10 aspect-[245/342] rounded object-cover"
                    />
                    <span>
                      Pocket #{slot.slotIndex + 1} — Empty sleeve skipped
                    </span>
                  </div>
                );
              }

              const activeCand = slot.candidates[slot.selectedCandidateIdx];

              return (
                <div
                  key={slot.slotIndex}
                  className="p-3 rounded-xl border space-y-2.5"
                  style={{
                    backgroundColor: "var(--surface-2)",
                    borderColor: slot.included ? "var(--accent)" : undefined,
                  }}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={slot.included}
                      disabled={!activeCand}
                      onChange={(e) =>
                        setBinderSlots((prev) =>
                          prev.map((s) =>
                            s.slotIndex === slot.slotIndex
                              ? { ...s, included: e.target.checked }
                              : s
                          )
                        )
                      }
                      className="w-4 h-4 mt-1 shrink-0"
                    />
                    <img
                      src={slot.previewDataUrl}
                      alt={`Pocket ${slot.slotIndex + 1}`}
                      className="w-12 aspect-[245/342] rounded object-cover shrink-0 border"
                      title="Your binder pocket crop"
                    />
                    {activeCand ? (
                      <img
                        src={activeCand.thumbUrl}
                        alt={activeCand.name}
                        className="w-12 aspect-[245/342] rounded object-cover shrink-0 shadow"
                        title="Matched UK card"
                      />
                    ) : (
                      <div className="w-12 aspect-[245/342] rounded bg-black/30 flex items-center justify-center text-[10px] opacity-60 shrink-0">
                        ?
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-bold opacity-70">
                          Pocket #{slot.slotIndex + 1}
                        </span>
                        {activeCand && (
                          <span
                            className="text-[10px] font-extrabold"
                            style={{
                              color:
                                activeCand.confidence >= 75
                                  ? "var(--success)"
                                  : "#f59e0b",
                            }}
                          >
                            {activeCand.confidence}%
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-bold truncate">
                        {activeCand ? activeCand.name : "No strong local match"}
                      </div>
                      <div className="text-[10px] opacity-70 truncate">
                        {activeCand
                          ? `${activeCand.setName} · #${activeCand.localId}`
                          : slot.ocrSummary.name
                            ? `OCR saw: ${slot.ocrSummary.name}`
                            : "Sleeve glare? Tap AI Rescue"}
                      </div>
                    </div>
                  </div>

                  {slot.candidates.length > 1 && (
                    <select
                      value={slot.selectedCandidateIdx}
                      onChange={(e) =>
                        setBinderSlots((prev) =>
                          prev.map((s) =>
                            s.slotIndex === slot.slotIndex
                              ? {
                                  ...s,
                                  selectedCandidateIdx: Number(e.target.value),
                                }
                              : s
                          )
                        )
                      }
                      className="input-field text-[11px] py-1"
                    >
                      {slot.candidates.map((c, idx) => (
                        <option key={c.cardId} value={idx}>
                          {c.name} ({c.setName} #{c.localId} · {c.confidence}%)
                        </option>
                      ))}
                    </select>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                    <select
                      value={slot.variant}
                      onChange={(e) =>
                        setBinderSlots((prev) =>
                          prev.map((s) =>
                            s.slotIndex === slot.slotIndex
                              ? {
                                  ...s,
                                  variant: e.target
                                    .value as BinderSlot["variant"],
                                }
                              : s
                          )
                        )
                      }
                      className="input-field text-[11px] py-1 w-24"
                    >
                      <option value="normal">Normal</option>
                      <option value="reverse">Reverse</option>
                      <option value="holo">Holo</option>
                      <option value="promo">Promo</option>
                      <option value="firstEdition">1st Ed</option>
                    </select>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setBinderSlots((prev) =>
                            prev.map((s) =>
                              s.slotIndex === slot.slotIndex
                                ? {
                                    ...s,
                                    quantity: Math.max(1, s.quantity - 1),
                                  }
                                : s
                            )
                          )
                        }
                        className="w-6 h-6 rounded border flex items-center justify-center"
                        style={{ backgroundColor: "var(--surface)" }}
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-5 text-center font-bold">
                        {slot.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setBinderSlots((prev) =>
                            prev.map((s) =>
                              s.slotIndex === slot.slotIndex
                                ? {
                                    ...s,
                                    quantity: Math.min(99, s.quantity + 1),
                                  }
                                : s
                            )
                          )
                        }
                        className="w-6 h-6 rounded border flex items-center justify-center"
                        style={{ backgroundColor: "var(--surface)" }}
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={slot.rescuingAi}
                      onClick={() => rescueBinderSlotWithAi(slot.slotIndex)}
                      className="btn-secondary text-[10px] px-2 py-1 inline-flex items-center gap-1"
                      title="Use AI Vision on just this pocket"
                    >
                      {slot.rescuingAi ? (
                        <RefreshCw className="w-3 h-3 animate-spin" />
                      ) : (
                        <Sparkles className="w-3 h-3" />
                      )}
                      <span>AI Rescue</span>
                    </button>
                  </div>

                  {slot.aiNote && (
                    <div
                      className="text-[10px]"
                      style={{ color: "var(--accent)" }}
                    >
                      {slot.aiNote}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <button
            type="button"
            disabled={
              binderSaving ||
              binderSlots.filter(
                (s) => s.included && s.candidates[s.selectedCandidateIdx]
              ).length === 0
            }
            onClick={addAllBinderSlots}
            className="btn-primary w-full py-2.5 text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-45"
          >
            <Check className="w-4 h-4" />
            <span>
              {binderSaving
                ? "Adding Page to Collection..."
                : `Add All ${
                    binderSlots.filter(
                      (s) => s.included && s.candidates[s.selectedCandidateIdx]
                    ).length
                  } Selected Pockets to Collection`}
            </span>
          </button>
        </div>
      )}

      {/* MANUAL SINGLE-SHOT CONFIRMATION SHEET */}
      {scanMode === "single" && result && (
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
                onClick={() => submitSingleScan(lastBlob, true)}
                disabled={scanning}
                className="btn-secondary text-xs px-3 py-1.5 inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Glare / Holo? Try AI Vision</span>
              </button>
            )}
          </div>

          {(result.ocrSummary.name ||
            result.ocrSummary.hp ||
            result.ocrSummary.number) && (
            <div className="text-[11px] opacity-75">
              Local OCR read:{" "}
              <strong>
                {[
                  result.ocrSummary.name,
                  result.ocrSummary.hp ? `HP ${result.ocrSummary.hp}` : null,
                  result.ocrSummary.number
                    ? `#${result.ocrSummary.number}`
                    : null,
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
              <div className="text-[11px]" style={{ color: "var(--accent)" }}>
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
              <p className="text-sm font-semibold">
                No strong local match found
              </p>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Try 2× Zoom from ~25cm away so text is razor-sharp, tap the screen to refocus, or tap &ldquo;Try AI Vision&rdquo;.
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
                  onClick={() => addCandidateToCollection(cand)}
                  className="w-full p-2.5 rounded-xl border flex items-center gap-3 text-left hover:opacity-90 transition-opacity"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  <img
                    src={cand.thumbUrl}
                    alt={cand.name}
                    className="w-12 aspect-[245/342] rounded object-cover shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-sm truncate">
                      {cand.name}
                    </div>
                    <div
                      className="text-xs truncate"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {cand.setName} · #{cand.localId} · {cand.matchReason}
                      {cand.avgGbp !== null && cand.avgGbp !== undefined
                        ? ` · ${formatGbp(cand.avgGbp)}`
                        : ""}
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
                Search{" "}
                {result.searchPrefill ? `"${result.searchPrefill}"` : "Catalog"}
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
