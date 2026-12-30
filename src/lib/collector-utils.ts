import { round2 } from "./pricing";

export const CARD_LANGUAGES = [
  { code: "EN", label: "English (UK / EN)", short: "EN" },
  { code: "JP", label: "Japanese (JP)", short: "JP" },
  { code: "KR", label: "Korean (KR)", short: "KR" },
  { code: "ZH", label: "Chinese (ZH)", short: "ZH" },
  { code: "FR", label: "French (FR)", short: "FR" },
  { code: "DE", label: "German (DE)", short: "DE" },
  { code: "ES", label: "Spanish (ES)", short: "ES" },
  { code: "IT", label: "Italian (IT)", short: "IT" },
] as const;

export type CardLanguageCode = (typeof CARD_LANGUAGES)[number]["code"];

export const CARD_LANGUAGE_CODES = CARD_LANGUAGES.map((l) => l.code) as [
  CardLanguageCode,
  ...CardLanguageCode[],
];

/**
 * Returns a direct verification URL for ACE Grading, PSA, CGC, or BGS given a cert number.
 * Returns null if certNumber is empty or company has no public lookup URL.
 */
export function getGradingVerifyUrl(
  company: string | null | undefined,
  certNumber: string | null | undefined
): string | null {
  const cleanCert = (certNumber ?? "").trim().replace(/[^a-zA-Z0-9-]/g, "");
  if (!cleanCert) return null;
  const co = (company ?? "").trim().toUpperCase();
  switch (co) {
    case "ACE":
      return `https://acegrading.com/cert/${encodeURIComponent(cleanCert)}`;
    case "PSA":
      return `https://www.psacard.com/cert/${encodeURIComponent(cleanCert)}`;
    case "CGC":
      return `https://www.cgccards.com/certlookup/${encodeURIComponent(cleanCert)}/`;
    case "BGS":
      return `https://www.beckett.com/grading/card-lookup?item_type=BGS&item_id=${encodeURIComponent(cleanCert)}`;
    default:
      return null;
  }
}

export interface LedgerCalcRow {
  disposition: string;
  quantity: number;
  paidPence: number | null;
  proceedsPence: number;
  feesPence: number;
}

export interface RealisedLedgerSummary {
  totalEntries: number;
  soldCards: number;
  tradedCards: number;
  totalProceedsGbp: number;
  totalFeesGbp: number;
  totalNetProceedsGbp: number;
  totalCostBasisGbp: number;
  costTrackedEntries: number;
  realisedProfitGbp: number | null;
}

/**
 * Aggregates Sold / Traded ledger rows into UK GBP proceeds, fees, cost basis, and realised P&L.
 */
export function summarizeSoldLedger(rows: LedgerCalcRow[]): RealisedLedgerSummary {
  let soldCards = 0;
  let tradedCards = 0;
  let totalProceedsPence = 0;
  let totalFeesPence = 0;
  let totalCostBasisPence = 0;
  let trackedNetProceedsPence = 0;
  let costTrackedEntries = 0;

  for (const r of rows) {
    if (r.disposition === "traded") tradedCards += r.quantity;
    else soldCards += r.quantity;
    totalProceedsPence += r.proceedsPence;
    totalFeesPence += r.feesPence;
    if (r.paidPence !== null && r.paidPence !== undefined) {
      costTrackedEntries += 1;
      totalCostBasisPence += r.paidPence;
      trackedNetProceedsPence += r.proceedsPence - r.feesPence;
    }
  }

  const netProceedsPence = totalProceedsPence - totalFeesPence;
  return {
    totalEntries: rows.length,
    soldCards,
    tradedCards,
    totalProceedsGbp: round2(totalProceedsPence / 100),
    totalFeesGbp: round2(totalFeesPence / 100),
    totalNetProceedsGbp: round2(netProceedsPence / 100),
    totalCostBasisGbp: round2(totalCostBasisPence / 100),
    costTrackedEntries,
    realisedProfitGbp:
      costTrackedEntries > 0
        ? round2((trackedNetProceedsPence - totalCostBasisPence) / 100)
        : null,
  };
}
