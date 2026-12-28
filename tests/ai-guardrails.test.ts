import { describe, expect, it } from "vitest";
import {
  evaluateBudgetDecision,
  mergeAiLimitsWithOverrides,
} from "@/lib/ai/guardrails";

const SAFE_LIMITS = {
  burstPerMin: 6,
  userDailyLimit: 40,
  globalDailyLimit: 200,
  globalMonthlyTokenBudget: 5_000_000,
};

describe("AI Credit-Protection Guardrails", () => {
  it("falls back cleanly when no API key is set", () => {
    const res = evaluateBudgetDecision(
      { burstCountLastMin: 0, userDailyCount: 0, globalDailyCount: 0, globalMonthlyTokens: 0 },
      SAFE_LIMITS,
      { hasApiKey: false, usingPersonalKey: false }
    );
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain("offline");
  });

  it("blocks when per-user burst, per-user daily, server daily, or monthly token budget is hit", () => {
    expect(
      evaluateBudgetDecision(
        { burstCountLastMin: 6, userDailyCount: 0, globalDailyCount: 0, globalMonthlyTokens: 0 },
        SAFE_LIMITS,
        { hasApiKey: true, usingPersonalKey: false }
      ).allowed
    ).toBe(false);

    expect(
      evaluateBudgetDecision(
        { burstCountLastMin: 0, userDailyCount: 40, globalDailyCount: 40, globalMonthlyTokens: 1000 },
        SAFE_LIMITS,
        { hasApiKey: true, usingPersonalKey: false }
      ).allowed
    ).toBe(false);

    expect(
      evaluateBudgetDecision(
        { burstCountLastMin: 0, userDailyCount: 5, globalDailyCount: 200, globalMonthlyTokens: 1000 },
        SAFE_LIMITS,
        { hasApiKey: true, usingPersonalKey: false }
      ).allowed
    ).toBe(false);

    expect(
      evaluateBudgetDecision(
        { burstCountLastMin: 0, userDailyCount: 5, globalDailyCount: 10, globalMonthlyTokens: 5_000_000 },
        SAFE_LIMITS,
        { hasApiKey: true, usingPersonalKey: false }
      ).allowed
    ).toBe(false);
  });

  it("allows users with their own personal API key even if shared server monthly cap is reached", () => {
    const res = evaluateBudgetDecision(
      { burstCountLastMin: 1, userDailyCount: 99, globalDailyCount: 999, globalMonthlyTokens: 9_999_999 },
      SAFE_LIMITS,
      { hasApiKey: true, usingPersonalKey: true }
    );
    expect(res.allowed).toBe(true);
  });

  it("merges admin DB limit overrides cleanly over .env defaults and supports 0 as a kill-switch", () => {
    const defaults = {
      userDailyScanLimit: 40,
      userDailyDeckLimit: 10,
      userBurstScansPerMin: 8,
      userBurstDecksPerMin: 3,
      globalDailyScanLimit: 150,
      globalDailyDeckLimit: 40,
      globalMonthlyTokenBudget: 5_000_000,
    };

    const merged = mergeAiLimitsWithOverrides(defaults, {
      globalMonthlyTokenBudget: 12_000_000,
      userDailyScanLimit: 0,
      userBurstScansPerMin: 0, // clamped to min 1
    });

    expect(merged.globalMonthlyTokenBudget).toBe(12_000_000);
    expect(merged.userDailyScanLimit).toBe(0);
    expect(merged.userBurstScansPerMin).toBe(1);
    expect(merged.globalDailyScanLimit).toBe(150);
  });
});
