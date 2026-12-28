"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Coins,
  Info,
  RotateCcw,
  Ruler,
  ShieldCheck,
} from "lucide-react";
import { formatGbp } from "@/lib/pricing";
import {
  calculateGradingRoi,
  computeCenteringFromBorders,
  UK_GRADING_SERVICES,
  type PreGradeAnalysis,
} from "@/lib/scanner/pregrade-math";

export interface PreGradeCandidate {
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

export interface PreGradeResponseData {
  analysis: PreGradeAnalysis;
  candidates: PreGradeCandidate[];
  ocrSummary: { name: string | null; number: string | null; hp: number | null };
}

interface PreGradePanelProps {
  data: PreGradeResponseData;
  onReset: () => void;
  onAddBackPhoto?: () => void;
}

export function PreGradePanel({
  data,
  onReset,
  onAddBackPhoto,
}: PreGradePanelProps) {
  const { analysis, candidates } = data;

  // Allow users to fine-tune the 4 detected border lines right over the card preview
  const [leftPct, setLeftPct] = useState(analysis.centering.leftBorderPct);
  const [rightPct, setRightPct] = useState(analysis.centering.rightBorderPct);
  const [topPct, setTopPct] = useState(analysis.centering.topBorderPct);
  const [bottomPct, setBottomPct] = useState(
    analysis.centering.bottomBorderPct
  );
  const [showBackView, setShowBackView] = useState(false);

  // Matched card & UK Grading ROI calculator state
  const [selectedCandIdx, setSelectedCandIdx] = useState(0);
  const activeCand = candidates[selectedCandIdx] ?? null;
  const [selectedServiceId, setSelectedServiceId] = useState("ACE");
  const [feeInput, setFeeInput] = useState("15");
  const [rawPriceInput, setRawPriceInput] = useState(() =>
    activeCand?.avgGbp !== null && activeCand?.avgGbp !== undefined
      ? activeCand.avgGbp.toFixed(2)
      : ""
  );

  const handleCandidateChange = (idx: number) => {
    setSelectedCandIdx(idx);
    const next = candidates[idx];
    if (next?.avgGbp !== null && next?.avgGbp !== undefined) {
      setRawPriceInput(next.avgGbp.toFixed(2));
    }
  };

  const handleServiceSelect = (serviceId: string) => {
    setSelectedServiceId(serviceId);
    const svc = UK_GRADING_SERVICES.find((s) => s.id === serviceId);
    if (svc) setFeeInput(String(svc.defaultFeeGbp));
  };

  const liveCentering = useMemo(
    () => computeCenteringFromBorders(leftPct, rightPct, topPct, bottomPct),
    [leftPct, rightPct, topPct, bottomPct]
  );

  const liveOverallScore = useMemo(() => {
    const minSub = Math.min(
      liveCentering.score,
      analysis.whitening.cornersScore,
      analysis.whitening.edgesScore
    );
    const avgSub =
      (liveCentering.score +
        analysis.whitening.cornersScore +
        analysis.whitening.edgesScore) /
      3;
    return Number(
      Math.min(10, Math.max(5, minSub * 0.65 + avgSub * 0.35)).toFixed(1)
    );
  }, [liveCentering.score, analysis.whitening]);

  const liveGradeBand =
    liveOverallScore >= 9.4
      ? "9 – 10 Candidate"
      : liveOverallScore >= 8.5
        ? "8 – 9 Candidate"
        : liveOverallScore >= 7.5
          ? "7 – 8 Candidate"
          : "Binder Copy (≤7)";

  const roi = useMemo(
    () =>
      calculateGradingRoi({
        rawGbp: Number.parseFloat(rawPriceInput) || 0,
        feeGbp: Number.parseFloat(feeInput) || 0,
        overallScore: liveOverallScore,
      }),
    [rawPriceInput, feeInput, liveOverallScore]
  );

  const statusBadgeColor = (status: string) => {
    if (status === "Clean") return { bg: "rgba(16,185,129,0.16)", fg: "#10b981" };
    if (status === "Minor Whitening")
      return { bg: "rgba(245,158,11,0.18)", fg: "#f59e0b" };
    return { bg: "rgba(239,68,68,0.18)", fg: "#ef4444" };
  };

  const verdictStyle =
    roi.verdict === "Worth Grading"
      ? { bg: "rgba(16,185,129,0.16)", border: "#10b981", fg: "#10b981" }
      : roi.verdict === "Grade Only If 10 / PC"
        ? { bg: "rgba(245,158,11,0.16)", border: "#f59e0b", fg: "#f59e0b" }
        : { bg: "rgba(148,163,184,0.15)", border: "var(--border)", fg: "var(--text)" };

  return (
    <div className="space-y-4">
      {/* Rough Estimate Disclaimer + Header */}
      <div className="card-surface p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Award className="w-5 h-5" style={{ color: "var(--accent)" }} />
              <h2 className="text-base font-bold">Rough Pre-Grading Report</h2>
            </div>
            <p className="text-[11px] mt-0.5" style={{ color: "var(--text-muted)" }}>
              Photo-only rough guide — always check holo surface, print lines &amp; micro-dents in person under bright light.
            </p>
          </div>
          <button
            type="button"
            onClick={onReset}
            className="btn-secondary text-xs px-3 py-1.5 inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Check Another Card</span>
          </button>
        </div>

        {/* Overall Rough Grade Strip */}
        <div
          className="p-3 rounded-xl border grid grid-cols-2 sm:grid-cols-4 gap-2 text-center"
          style={{ backgroundColor: "var(--surface-2)" }}
        >
          <div className="col-span-2 sm:col-span-1 flex flex-col justify-center">
            <div className="text-[10px] uppercase tracking-wide opacity-70">
              Rough Estimate
            </div>
            <div
              className="text-sm font-extrabold mt-0.5"
              style={{
                color:
                  liveOverallScore >= 9
                    ? "var(--success)"
                    : liveOverallScore >= 8
                      ? "#f59e0b"
                      : "var(--danger)",
              }}
            >
              {liveGradeBand}
            </div>
            <div className="text-[10px] opacity-70">
              Score ~{liveOverallScore.toFixed(1)}/10
            </div>
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-wide opacity-70">
              Centering
            </div>
            <div className="text-sm font-bold mt-0.5">
              {liveCentering.score}/10
            </div>
            <div className="text-[10px] opacity-75">
              L/R {liveCentering.lrLeftPct}/{liveCentering.lrRightPct} · T/B{" "}
              {liveCentering.tbTopPct}/{liveCentering.tbBottomPct}
            </div>
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-wide opacity-70">
              Corners
            </div>
            <div className="text-sm font-bold mt-0.5">
              {analysis.whitening.cornersScore}/10
            </div>
            <div className="text-[10px] opacity-75">
              {analysis.whitening.usedBackImage ? "Back checked" : "Front only"}
            </div>
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-wide opacity-70">
              Edges
            </div>
            <div className="text-sm font-bold mt-0.5">
              {analysis.whitening.edgesScore}/10
            </div>
            <div className="text-[10px] opacity-75">
              {analysis.whitening.usedBackImage ? "Blue border" : "Rough check"}
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Centering Loupe & Visual Overlay */}
      <div className="card-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-sm font-bold">
            <Ruler className="w-4 h-4" style={{ color: "var(--accent)" }} />
            <span>Centering Check ({liveCentering.gradeLabel})</span>
          </div>
          <div className="flex items-center gap-1.5">
            {analysis.backCroppedPreview && (
              <button
                type="button"
                onClick={() => setShowBackView((v) => !v)}
                className="btn-secondary text-[11px] px-2.5 py-1"
              >
                {showBackView ? "View Front Guide" : "View Back Photo"}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setLeftPct(analysis.centering.leftBorderPct);
                setRightPct(analysis.centering.rightBorderPct);
                setTopPct(analysis.centering.topBorderPct);
                setBottomPct(analysis.centering.bottomBorderPct);
              }}
              className="btn-secondary text-[11px] px-2.5 py-1"
              title="Reset border lines to automatic measurement"
            >
              Reset Auto
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
          {/* Cropped Card Preview with Live Centering Lines */}
          <div className="relative mx-auto w-56 aspect-[315/440] rounded-xl overflow-hidden border shadow-lg bg-black">
            <img
              src={
                showBackView && analysis.backCroppedPreview
                  ? analysis.backCroppedPreview
                  : analysis.frontCroppedPreview
              }
              alt={showBackView ? "Card Back" : "Card Front Centering Guide"}
              className="w-full h-full object-fill"
            />
            {!showBackView && (
              <>
                {/* Left border guide */}
                <div
                  className="pointer-events-none absolute inset-y-0 border-r-2 border-cyan-400 bg-cyan-400/15"
                  style={{ left: 0, width: `${leftPct}%` }}
                />
                {/* Right border guide */}
                <div
                  className="pointer-events-none absolute inset-y-0 border-l-2 border-cyan-400 bg-cyan-400/15"
                  style={{ right: 0, width: `${rightPct}%` }}
                />
                {/* Top border guide */}
                <div
                  className="pointer-events-none absolute inset-x-0 border-b-2 border-emerald-400 bg-emerald-400/15"
                  style={{ top: 0, height: `${topPct}%` }}
                />
                {/* Bottom border guide */}
                <div
                  className="pointer-events-none absolute inset-x-0 border-t-2 border-emerald-400 bg-emerald-400/15"
                  style={{ bottom: 0, height: `${bottomPct}%` }}
                />
              </>
            )}
          </div>

          {/* Fine-Tune Sliders for Full-Art / Glare Cards */}
          <div className="space-y-2.5 text-xs">
            <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              Auto-measured from the card edges. Nudge the sliders to line the cyan/green bars right up to the inner border for an exact centering ratio:
            </p>

            <div className="space-y-2">
              <label className="block">
                <div className="flex justify-between text-[11px] font-semibold">
                  <span className="text-cyan-400">Left Border</span>
                  <span>{leftPct.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min={1.5}
                  max={14}
                  step={0.1}
                  value={leftPct}
                  onChange={(e) => setLeftPct(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-[11px] font-semibold">
                  <span className="text-cyan-400">Right Border</span>
                  <span>{rightPct.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min={1.5}
                  max={14}
                  step={0.1}
                  value={rightPct}
                  onChange={(e) => setRightPct(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-[11px] font-semibold">
                  <span className="text-emerald-400">Top Border</span>
                  <span>{topPct.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min={1.5}
                  max={14}
                  step={0.1}
                  value={topPct}
                  onChange={(e) => setTopPct(Number(e.target.value))}
                  className="w-full accent-emerald-400"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-[11px] font-semibold">
                  <span className="text-emerald-400">Bottom Border</span>
                  <span>{bottomPct.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min={1.5}
                  max={14}
                  step={0.1}
                  value={bottomPct}
                  onChange={(e) => setBottomPct(Number(e.target.value))}
                  className="w-full accent-emerald-400"
                />
              </label>
            </div>

            <div
              className="p-2.5 rounded-lg border text-[11px] flex justify-between font-semibold"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              <span>
                L/R: <strong>{liveCentering.lrLeftPct} / {liveCentering.lrRightPct}</strong>
              </span>
              <span>
                T/B: <strong>{liveCentering.tbTopPct} / {liveCentering.tbBottomPct}</strong>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Corners & Edges Whitening Breakdown */}
      <div className="card-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-sm font-bold">
            <ShieldCheck className="w-4 h-4" style={{ color: "var(--accent)" }} />
            <span>
              Whitening &amp; Edge Wear (
              {analysis.whitening.usedBackImage
                ? "Back Blue Border"
                : "Front Only"}
              )
            </span>
          </div>
          {!analysis.whitening.usedBackImage && onAddBackPhoto && (
            <button
              type="button"
              onClick={onAddBackPhoto}
              className="btn-secondary text-[11px] px-2.5 py-1"
            >
              + Scan Back for Better Whitening Check
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold opacity-75">
              4 Corners ({analysis.whitening.cornersScore}/10)
            </div>
            {analysis.whitening.corners.map((c) => {
              const badge = statusBadgeColor(c.status);
              return (
                <div
                  key={c.corner}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  <span className="font-medium">{c.corner}</span>
                  <span
                    className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                    style={{ backgroundColor: badge.bg, color: badge.fg }}
                  >
                    {c.status}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-bold opacity-75">
              4 Edges ({analysis.whitening.edgesScore}/10)
            </div>
            {analysis.whitening.edges.map((e) => {
              const badge = statusBadgeColor(e.status);
              return (
                <div
                  key={e.edge}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg border"
                  style={{ backgroundColor: "var(--surface-2)" }}
                >
                  <span className="font-medium">{e.edge} Edge</span>
                  <span
                    className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                    style={{ backgroundColor: badge.bg, color: badge.fg }}
                  >
                    {e.status}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* UK Grading Submission Value & ROI Estimator */}
      <div className="card-surface p-4 space-y-3">
        <div className="flex items-center gap-1.5 text-sm font-bold">
          <Coins className="w-4 h-4" style={{ color: "var(--accent)" }} />
          <span>UK Grading Value &amp; ROI Estimator</span>
        </div>

        {/* Matched Card Banner (or selector if multiple matches) */}
        {activeCand ? (
          <div
            className="p-2.5 rounded-xl border flex items-center gap-3"
            style={{ backgroundColor: "var(--surface-2)" }}
          >
            <img
              src={activeCand.thumbUrl}
              alt={activeCand.name}
              className="w-11 aspect-[245/342] rounded object-cover shrink-0 shadow"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-xs font-bold truncate">
                {activeCand.name}{" "}
                <span className="font-normal opacity-75">
                  ({activeCand.setName} #{activeCand.localId})
                </span>
              </div>
              <div className="text-[11px] opacity-80">
                UK Raw Avg:{" "}
                <strong>
                  {activeCand.avgGbp !== null && activeCand.avgGbp !== undefined
                    ? formatGbp(activeCand.avgGbp)
                    : "Not priced yet — enter manually below"}
                </strong>
              </div>
              {candidates.length > 1 && (
                <select
                  value={selectedCandIdx}
                  onChange={(e) => handleCandidateChange(Number(e.target.value))}
                  className="input-field text-[11px] py-1 mt-1"
                >
                  {candidates.map((c, idx) => (
                    <option key={c.cardId} value={idx}>
                      {c.name} ({c.setName} #{c.localId}
                      {c.avgGbp != null ? ` · ${formatGbp(c.avgGbp)}` : ""})
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        ) : (
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Card not auto-matched — type its rough UK Raw £ value below to estimate grading ROI.
          </p>
        )}

        {/* UK Grading Company Fee Presets */}
        <div className="space-y-2 text-xs">
          <div className="flex flex-wrap gap-1.5">
            {UK_GRADING_SERVICES.map((svc) => (
              <button
                key={svc.id}
                type="button"
                onClick={() => handleServiceSelect(svc.id)}
                className="px-2.5 py-1 rounded-lg border text-[11px] font-semibold"
                style={
                  selectedServiceId === svc.id
                    ? {
                        backgroundColor: "var(--accent)",
                        color: "var(--accent-fg)",
                        borderColor: "var(--accent)",
                      }
                    : { backgroundColor: "var(--surface-2)" }
                }
              >
                {svc.name} (£{svc.defaultFeeGbp})
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-[11px] opacity-75">UK Raw Value (£)</span>
              <input
                type="text"
                inputMode="decimal"
                placeholder="e.g. 25.00"
                value={rawPriceInput}
                onChange={(e) =>
                  setRawPriceInput(
                    e.target.value.replace(/[^0-9.]/g, "").slice(0, 8)
                  )
                }
                className="input-field text-xs mt-0.5 font-semibold"
              />
            </label>
            <label className="block">
              <span className="text-[11px] opacity-75">
                Grading + Post Fee (£)
              </span>
              <input
                type="text"
                inputMode="decimal"
                placeholder="e.g. 15"
                value={feeInput}
                onChange={(e) =>
                  setFeeInput(
                    e.target.value.replace(/[^0-9.]/g, "").slice(0, 6)
                  )
                }
                className="input-field text-xs mt-0.5 font-semibold"
              />
            </label>
          </div>
        </div>

        {/* Rough Grade 10 / 9 / 8 Estimated Values */}
        {roi.rawGbp > 0 && (
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div
              className="p-2.5 rounded-xl border"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              <div className="text-[10px] opacity-70 font-semibold">
                Est. Grade 10 (~3×)
              </div>
              <div className="text-sm font-extrabold mt-0.5">
                {formatGbp(roi.estGrade10Gbp)}
              </div>
              <div
                className="text-[10px] font-bold mt-0.5"
                style={{
                  color: roi.profitAt10Gbp >= 0 ? "var(--success)" : "var(--danger)",
                }}
              >
                {roi.profitAt10Gbp >= 0 ? "+" : "-"}
                {formatGbp(Math.abs(roi.profitAt10Gbp))} net
              </div>
            </div>

            <div
              className="p-2.5 rounded-xl border"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              <div className="text-[10px] opacity-70 font-semibold">
                Est. Grade 9 (~1.25×)
              </div>
              <div className="text-sm font-extrabold mt-0.5">
                {formatGbp(roi.estGrade9Gbp)}
              </div>
              <div
                className="text-[10px] font-bold mt-0.5"
                style={{
                  color: roi.profitAt9Gbp >= 0 ? "var(--success)" : "#f59e0b",
                }}
              >
                {roi.profitAt9Gbp >= 0 ? "+" : "-"}
                {formatGbp(Math.abs(roi.profitAt9Gbp))} net
              </div>
            </div>

            <div
              className="p-2.5 rounded-xl border"
              style={{ backgroundColor: "var(--surface-2)" }}
            >
              <div className="text-[10px] opacity-70 font-semibold">
                Est. Grade 8 (~0.9×)
              </div>
              <div className="text-sm font-extrabold mt-0.5">
                {formatGbp(roi.estGrade8Gbp)}
              </div>
              <div className="text-[10px] opacity-70 mt-0.5">Raw/Below</div>
            </div>
          </div>
        )}

        {/* Verdict Banner */}
        <div
          className="p-3 rounded-xl border space-y-1 text-xs"
          style={{
            backgroundColor: verdictStyle.bg,
            borderColor: verdictStyle.border,
          }}
        >
          <div
            className="font-extrabold flex items-center gap-1.5"
            style={{ color: verdictStyle.fg }}
          >
            {roi.verdict === "Worth Grading" ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <AlertTriangle className="w-4 h-4" />
            )}
            <span>Verdict: {roi.verdict}</span>
          </div>
          <p className="text-[11px] opacity-90">{roi.verdictDetail}</p>
        </div>
      </div>

      {/* Inspector Notes */}
      <div className="card-surface p-3.5 space-y-1.5 text-[11px]">
        <div className="font-bold flex items-center gap-1.5 text-xs">
          <Info className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
          <span>Pre-Submission Checklist &amp; Notes</span>
        </div>
        <ul className="list-disc pl-4 space-y-1 opacity-85">
          {analysis.notes.map((n, idx) => (
            <li key={idx}>{n}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
