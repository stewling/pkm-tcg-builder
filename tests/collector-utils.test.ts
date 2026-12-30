import { describe, expect, it } from "vitest";
import {
  CARD_LANGUAGES,
  getGradingVerifyUrl,
  summarizeSoldLedger,
} from "@/lib/collector-utils";

describe("Collector Utilities (Grading Certs, Languages & Sold Ledger P&L)", () => {
  it("builds direct cert verification links for ACE, PSA, CGC, and BGS", () => {
    expect(getGradingVerifyUrl("ACE", "123456")).toBe(
      "https://acegrading.com/cert/123456"
    );
    expect(getGradingVerifyUrl("PSA", "88442211")).toBe(
      "https://www.psacard.com/cert/88442211"
    );
    expect(getGradingVerifyUrl("CGC", "40112233")).toBe(
      "https://www.cgccards.com/certlookup/40112233/"
    );
    expect(getGradingVerifyUrl("BGS", "001592231")).toContain("beckett.com");
    expect(getGradingVerifyUrl("Other", "123")).toBeNull();
    expect(getGradingVerifyUrl("ACE", "   ")).toBeNull();
  });

  it("includes UK English and major collector languages", () => {
    const codes = CARD_LANGUAGES.map((l) => l.code);
    expect(codes).toContain("EN");
    expect(codes).toContain("JP");
    expect(codes).toContain("KR");
  });

  it("computes realised proceeds, fees, cost basis, and net profit/loss accurately", () => {
    const summary = summarizeSoldLedger([
      {
        disposition: "sold",
        quantity: 1,
        paidPence: 1000, // £10.00 paid
        proceedsPence: 2500, // £25.00 sold
        feesPence: 250, // £2.50 eBay/postage
      },
      {
        disposition: "traded",
        quantity: 2,
        paidPence: 4000, // £40.00 paid
        proceedsPence: 3500, // £35.00 trade value
        feesPence: 0,
      },
      {
        disposition: "sold",
        quantity: 1,
        paidPence: null, // pack pull / untracked cost
        proceedsPence: 1500, // £15.00
        feesPence: 100, // £1.00
      },
    ]);

    expect(summary.totalEntries).toBe(3);
    expect(summary.soldCards).toBe(2);
    expect(summary.tradedCards).toBe(2);
    expect(summary.totalProceedsGbp).toBe(75);
    expect(summary.totalFeesGbp).toBe(3.5);
    expect(summary.totalNetProceedsGbp).toBe(71.5);
    expect(summary.totalCostBasisGbp).toBe(50);
    expect(summary.costTrackedEntries).toBe(2);
    // Tracked net proceeds = (25 - 2.5) + 35 = 57.50; cost basis = 50 -> +£7.50 profit
    expect(summary.realisedProfitGbp).toBe(7.5);
  });
});
