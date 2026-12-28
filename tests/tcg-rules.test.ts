import { describe, expect, it } from "vitest";
import {
  calculateMulliganProbability,
  computeCrossDeckOverlaps,
  computeDeckConsistency,
  evaluateDeckPlayability,
  validateDeck,
  type DeckEntry,
  type FormatRuleConfig,
  type RuleCard,
} from "@/lib/tcg-rules";
import fallbackMetaDecks from "@/data/fallback-meta-decks.json";

const UNLIMITED_RULES: FormatRuleConfig = {
  format: "unlimited",
  allowedRegulationMarks: [],
  bannedCardNames: [],
  bannedCardIds: [],
};

const GLC_RULES: FormatRuleConfig = {
  format: "glc",
  allowedRegulationMarks: [],
  bannedCardNames: ["Lysandre's Trump Card"],
  bannedCardIds: [],
};

const STANDARD_RULES: FormatRuleConfig = {
  format: "standard",
  allowedRegulationMarks: ["H", "I", "J"],
  bannedCardNames: [],
  bannedCardIds: [],
};

function makeCard(overrides: Partial<RuleCard>): RuleCard {
  return {
    id: overrides.id ?? "sv03-1",
    name: overrides.name ?? "Charmander",
    supertype: overrides.supertype ?? "Pokemon",
    subtypes: overrides.subtypes ?? ["Basic"],
    types: overrides.types ?? ["Fire"],
    evolvesFrom: overrides.evolvesFrom ?? null,
    regulationMark: overrides.regulationMark ?? "H",
    legalities: overrides.legalities ?? { standard: true, expanded: true },
    roleTags: overrides.roleTags ?? [],
    attacks: overrides.attacks ?? [{ name: "Ember", cost: ["Fire"], damage: "30", effect: "" }],
    rulesText: overrides.rulesText ?? "",
  };
}

describe("TCG Rule Validator & Consistency Math", () => {
  it("validates a legal 60-card deck with Basic Energy unlimited", () => {
    const charmander = makeCard({ id: "c1", name: "Charmander", subtypes: ["Basic"] });
    const charmeleon = makeCard({
      id: "c2",
      name: "Charmeleon",
      subtypes: ["Stage 1"],
      evolvesFrom: "Charmander",
    });
    const charizardEx = makeCard({
      id: "c3",
      name: "Charizard ex",
      subtypes: ["Stage 2", "ex"],
      evolvesFrom: "Charmeleon",
    });
    const iono = makeCard({
      id: "t1",
      name: "Iono",
      supertype: "Trainer",
      subtypes: ["Supporter"],
      types: [],
      roleTags: ["draw_supporter"],
    });
    const fireEnergy = makeCard({
      id: "e1",
      name: "Basic Fire Energy",
      supertype: "Energy",
      subtypes: ["Basic"],
      types: [],
    });

    const entries: DeckEntry[] = [
      { card: charmander, quantity: 4 },
      { card: charmeleon, quantity: 2 },
      { card: charizardEx, quantity: 3 },
      { card: iono, quantity: 4 },
      { card: fireEnergy, quantity: 47 },
    ];

    const ownedUngraded = new Map<string, number>([
      ["charmander", 4],
      ["charmeleon", 2],
      ["charizard ex", 3],
      ["iono", 4],
    ]);

    const res = validateDeck({
      entries,
      formatRules: STANDARD_RULES,
      ownershipMode: "owned_only",
      assumeUnlimitedBasicEnergy: true,
      ownedUngradedByName: ownedUngraded,
    });

    expect(res.valid).toBe(true);
    expect(res.totalCards).toBe(60);
    expect(res.errors).toHaveLength(0);
  });

  it("enforces 4-of-name limit across different printings of the same card", () => {
    const ionoA = makeCard({ id: "pal-185", name: "Iono", supertype: "Trainer", subtypes: ["Supporter"] });
    const ionoB = makeCard({ id: "paf-80", name: "Iono", supertype: "Trainer", subtypes: ["Supporter"] });
    const basic = makeCard({ id: "b1", name: "Pikachu", subtypes: ["Basic"], types: ["Lightning"] });
    const energy = makeCard({ id: "e1", name: "Basic Lightning Energy", supertype: "Energy", subtypes: ["Basic"] });

    const res = validateDeck({
      entries: [
        { card: ionoA, quantity: 3 },
        { card: ionoB, quantity: 2 },
        { card: basic, quantity: 4 },
        { card: energy, quantity: 51 },
      ],
      formatRules: UNLIMITED_RULES,
      ownershipMode: "owned_only",
      assumeUnlimitedBasicEnergy: true,
    });

    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "COPY_LIMIT")).toBe(true);
  });

  it("rejects decks using cards only owned as graded slabs (0 ungraded playable)", () => {
    const pika = makeCard({ id: "p1", name: "Pikachu", subtypes: ["Basic"] });
    const energy = makeCard({ id: "e1", name: "Basic Lightning Energy", supertype: "Energy", subtypes: ["Basic"] });

    // User owns 0 ungraded Pikachu (even if they own an ACE 10 slab, it's excluded from ownedUngraded)
    const ownedUngraded = new Map<string, number>([["pikachu", 0]]);

    const res = validateDeck({
      entries: [
        { card: pika, quantity: 4 },
        { card: energy, quantity: 56 },
      ],
      formatRules: UNLIMITED_RULES,
      ownershipMode: "owned_only",
      assumeUnlimitedBasicEnergy: true,
      ownedUngradedByName: ownedUngraded,
    });

    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "NOT_OWNED")).toBe(true);
  });

  it("enforces GLC singleton, single-type, and no-Rule-Box rules", () => {
    const charizardEx = makeCard({ id: "c1", name: "Charizard ex", subtypes: ["Basic", "ex"], types: ["Fire"] });
    const squirtle = makeCard({ id: "w1", name: "Squirtle", subtypes: ["Basic"], types: ["Water"] });
    const energy = makeCard({ id: "e1", name: "Basic Water Energy", supertype: "Energy", subtypes: ["Basic"] });

    const res = validateDeck({
      entries: [
        { card: charizardEx, quantity: 1 },
        { card: squirtle, quantity: 2 },
        { card: energy, quantity: 57 },
      ],
      formatRules: GLC_RULES,
      ownershipMode: "owned_only",
      assumeUnlimitedBasicEnergy: true,
    });

    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "FORMAT_ILLEGAL")).toBe(true);
    expect(res.errors.some((e) => e.code === "GLC_MULTI_TYPE")).toBe(true);
    expect(res.errors.some((e) => e.code === "COPY_LIMIT")).toBe(true);
  });

  it("enforces max 1 ACE SPEC and broken evolution lines", () => {
    const primeCatcher = makeCard({ id: "a1", name: "Prime Catcher", supertype: "Trainer", subtypes: ["Item", "ACE SPEC"] });
    const unfairStamp = makeCard({ id: "a2", name: "Unfair Stamp", supertype: "Trainer", subtypes: ["Item", "ACE SPEC"] });
    const stage1Orphan = makeCard({ id: "s1", name: "Charmeleon", subtypes: ["Stage 1"], evolvesFrom: "Charmander" });
    const basic = makeCard({ id: "b1", name: "Pidgey", subtypes: ["Basic"], types: ["Colorless"] });
    const energy = makeCard({ id: "e1", name: "Basic Fire Energy", supertype: "Energy", subtypes: ["Basic"] });

    const res = validateDeck({
      entries: [
        { card: primeCatcher, quantity: 1 },
        { card: unfairStamp, quantity: 1 },
        { card: stage1Orphan, quantity: 2 },
        { card: basic, quantity: 4 },
        { card: energy, quantity: 52 },
      ],
      formatRules: UNLIMITED_RULES,
      ownershipMode: "owned_only",
      assumeUnlimitedBasicEnergy: true,
    });

    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "ACE_SPEC_LIMIT")).toBe(true);
    expect(res.errors.some((e) => e.code === "BROKEN_EVOLUTION")).toBe(true);
  });

  it("calculates exact hypergeometric Mulligan probability and Consistency Snapshot", () => {
    // Exact hypergeometric math: 10 Basics in 60 cards => C(50,7)/C(60,7) = 25.87% -> 25.9%
    const mulligan10 = calculateMulliganProbability(60, 10, 7);
    expect(mulligan10).toBeCloseTo(25.9, 1);

    const basic = makeCard({ id: "b1", name: "Charmander", subtypes: ["Basic"] });
    const iono = makeCard({
      id: "t1",
      name: "Iono",
      supertype: "Trainer",
      subtypes: ["Supporter"],
      roleTags: ["draw_supporter"],
    });
    const energy = makeCard({ id: "e1", name: "Basic Fire Energy", supertype: "Energy", subtypes: ["Basic"] });

    const stats = computeDeckConsistency([
      { card: basic, quantity: 10 },
      { card: iono, quantity: 4 },
      { card: energy, quantity: 46 },
    ]);

    expect(stats.basicPokemonCount).toBe(10);
    expect(stats.drawAndSearchCount).toBe(4);
    expect(stats.mulliganChancePercent).toBeCloseTo(25.9, 1);
    expect(stats.averageAttackEnergyCost).toBe(1);
  });

  it("detects cross-deck physical card reuse overlaps across active decks", () => {
    const overlaps = computeCrossDeckOverlaps({
      activeDecks: [
        {
          deckId: "d1",
          deckName: "Charizard ex",
          cards: [
            { cardId: "t1", cardName: "Iono", quantity: 4, isBasicEnergy: false },
            { cardId: "e1", cardName: "Basic Fire Energy", quantity: 8, isBasicEnergy: true },
          ],
        },
        {
          deckId: "d2",
          deckName: "Gardevoir ex",
          cards: [
            { cardId: "t1", cardName: "Iono", quantity: 3, isBasicEnergy: false },
          ],
        },
      ],
      ownedUngradedByCardName: new Map([["iono", 4]]),
      assumeUnlimitedBasicEnergy: true,
    });

    expect(overlaps).toHaveLength(1);
    expect(overlaps[0].cardName).toBe("Iono");
    expect(overlaps[0].ownedUngradedQty).toBe(4);
    expect(overlaps[0].totalUsedAcrossActiveDecks).toBe(7);
    expect(overlaps[0].shortageForSimultaneous).toBe(3);
    expect(overlaps[0].decksUsingCard).toHaveLength(2);
  });

  it("flags Fire & Water attackers with only Grass Energy as UNPLAYABLE (legal != playable)", () => {
    const fireMon = makeCard({
      id: "f1",
      name: "Charmander",
      types: ["Fire"],
      attacks: [{ name: "Ember", cost: ["Fire"], damage: "30", effect: "" }],
    });
    const waterMon = makeCard({
      id: "w1",
      name: "Squirtle",
      types: ["Water"],
      attacks: [{ name: "Water Gun", cost: ["Water"], damage: "20", effect: "" }],
    });
    const grassEnergy = makeCard({
      id: "e-grass",
      name: "Basic Grass Energy",
      supertype: "Energy",
      subtypes: ["Basic"],
      types: [],
    });

    const report = evaluateDeckPlayability([
      { card: fireMon, quantity: 4 },
      { card: waterMon, quantity: 4 },
      { card: grassEnergy, quantity: 52 },
    ]);

    expect(report.status).toBe("unplayable");
    expect(report.missingEnergyTypes).toContain("Fire");
    expect(report.missingEnergyTypes).toContain("Water");
    expect(report.issues.some((i) => i.code === "UNPAYABLE_ATTACK")).toBe(true);
    expect(report.issues.some((i) => i.code === "EXCESSIVE_ENERGY")).toBe(true);
  });

  it("ships 10 complete 60-card Popular & Meta decks with play guides", () => {
    expect(fallbackMetaDecks).toHaveLength(10);
    for (const d of fallbackMetaDecks) {
      const total = d.cards.reduce((sum, c) => sum + c.quantity, 0);
      expect(total).toBe(60);
      expect(d.playGuide.winCondition.length).toBeGreaterThan(10);
    }
  });
});
