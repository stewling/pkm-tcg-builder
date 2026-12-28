import { describe, expect, it } from "vitest";
import { runOpeningHandMonteCarlo } from "@/lib/deck-simulator";

describe("Monte Carlo Opening Hand & Mulligan Simulator", () => {
  it("reports 100% mulligan when a deck has 0 Basic Pokemon", () => {
    const res = runOpeningHandMonteCarlo(
      [
        {
          cardId: "t-1",
          name: "Professor's Research",
          supertype: "Trainer",
          subtypes: ["Supporter"],
          quantity: 30,
        },
        {
          cardId: "e-1",
          name: "Basic Fire Energy",
          supertype: "Energy",
          subtypes: ["Basic"],
          quantity: 30,
        },
      ],
      200
    );
    expect(res.mulliganPct).toBe(100);
    expect(res.basicOpeningPct).toBe(0);
    expect(res.supporterTurn1Pct).toBeGreaterThan(95);
  });

  it("reports 0% mulligan when every card is a Basic Pokemon", () => {
    const res = runOpeningHandMonteCarlo(
      [
        {
          cardId: "p-1",
          name: "Charmander",
          supertype: "Pokemon",
          subtypes: ["Basic"],
          quantity: 60,
        },
      ],
      200
    );
    expect(res.mulliganPct).toBe(0);
    expect(res.basicOpeningPct).toBe(100);
    expect(res.avgBasicsInHand).toBe(7);
  });

  it("produces realistic opening odds and 1-of prize risk for a 60-card deck", () => {
    const res = runOpeningHandMonteCarlo(
      [
        {
          cardId: "p-1",
          name: "Charmander",
          supertype: "Pokemon",
          subtypes: ["Basic"],
          quantity: 12,
        },
        {
          cardId: "p-2",
          name: "Radiant Charizard",
          supertype: "Pokemon",
          subtypes: ["Basic"],
          quantity: 1,
        },
        {
          cardId: "t-1",
          name: "Iono",
          supertype: "Trainer",
          subtypes: ["Supporter"],
          quantity: 10,
        },
        {
          cardId: "t-2",
          name: "Nest Ball",
          supertype: "Trainer",
          subtypes: ["Item"],
          quantity: 8,
        },
        {
          cardId: "t-3",
          name: "Rare Candy",
          supertype: "Trainer",
          subtypes: ["Item"],
          quantity: 17,
        },
        {
          cardId: "e-1",
          name: "Basic Fire Energy",
          supertype: "Energy",
          subtypes: ["Basic"],
          quantity: 12,
        },
      ],
      1000
    );
    // Theoretical basic opening odds for 13 basics in 60 cards ~= 82.8%
    expect(res.basicOpeningPct).toBeGreaterThan(75);
    expect(res.basicOpeningPct).toBeLessThan(91);
    expect(res.supporterTurn1Pct).toBeGreaterThan(65);
    expect(res.searchTurn1Pct).toBeGreaterThan(55);
    expect(res.energyTurn1Pct).toBeGreaterThan(70);
    // 1-of Radiant Charizard prized odds ~= 10%
    const prized = res.keyCardPrizeRisk.find(
      (k) => k.cardId === "p-2"
    );
    expect(prized).toBeDefined();
    expect(prized!.allPrizedPct).toBeGreaterThan(4);
    expect(prized!.allPrizedPct).toBeLessThan(18);
  });
});
