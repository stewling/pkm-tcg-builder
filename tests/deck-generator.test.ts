import { describe, expect, it } from "vitest";
import {
  buildDeterministicDeck,
  DeckUnviableError,
  type CandidatePoolCard,
} from "@/lib/ai/deck-generator";
import { validateDeck, type FormatRuleConfig } from "@/lib/tcg-rules";

const UNLIMITED_RULES: FormatRuleConfig = {
  format: "unlimited",
  allowedRegulationMarks: [],
  bannedCardNames: [],
  bannedCardIds: [],
};

function createSamplePool(): CandidatePoolCard[] {
  return [
    {
      id: "c-charmander",
      name: "Charmander",
      supertype: "Pokemon",
      subtypes: ["Basic"],
      types: ["Fire"],
      attacks: [{ name: "Ember", cost: ["Fire"], damage: "30", effect: "" }],
      roleTags: ["basic_pokemon"],
      ownedUngradedQty: 4,
      alreadyUsedInActiveDecks: false,
    },
    {
      id: "c-charmeleon",
      name: "Charmeleon",
      supertype: "Pokemon",
      subtypes: ["Stage 1"],
      types: ["Fire"],
      evolvesFrom: "Charmander",
      roleTags: ["stage_1"],
      ownedUngradedQty: 3,
      alreadyUsedInActiveDecks: false,
    },
    {
      id: "c-vulpix",
      name: "Vulpix",
      supertype: "Pokemon",
      subtypes: ["Basic"],
      types: ["Fire"],
      attacks: [{ name: "Ember", cost: ["Fire"], damage: "30", effect: "" }],
      roleTags: ["basic_pokemon"],
      ownedUngradedQty: 4,
      alreadyUsedInActiveDecks: false,
    },
    {
      id: "c-growlithe",
      name: "Growlithe",
      supertype: "Pokemon",
      subtypes: ["Basic"],
      types: ["Fire"],
      attacks: [{ name: "Ember", cost: ["Fire"], damage: "30", effect: "" }],
      roleTags: ["basic_pokemon"],
      ownedUngradedQty: 4,
      alreadyUsedInActiveDecks: false,
    },
    {
      id: "t-iono",
      name: "Iono",
      supertype: "Trainer",
      subtypes: ["Supporter"],
      types: [],
      roleTags: ["draw_supporter", "hand_disruption"],
      ownedUngradedQty: 4,
      alreadyUsedInActiveDecks: false,
    },
    {
      id: "t-research",
      name: "Professor's Research",
      supertype: "Trainer",
      subtypes: ["Supporter"],
      types: [],
      roleTags: ["draw_supporter"],
      ownedUngradedQty: 4,
      alreadyUsedInActiveDecks: false,
    },
    {
      id: "t-ultraball",
      name: "Ultra Ball",
      supertype: "Trainer",
      subtypes: ["Item"],
      types: [],
      roleTags: ["pokemon_search"],
      ownedUngradedQty: 4,
      alreadyUsedInActiveDecks: false,
    },
    {
      id: "t-nestball",
      name: "Nest Ball",
      supertype: "Trainer",
      subtypes: ["Item"],
      types: [],
      roleTags: ["pokemon_search"],
      ownedUngradedQty: 4,
      alreadyUsedInActiveDecks: false,
    },
    {
      id: "t-boss",
      name: "Boss's Orders",
      supertype: "Trainer",
      subtypes: ["Supporter"],
      types: [],
      roleTags: ["gust"],
      ownedUngradedQty: 4,
      alreadyUsedInActiveDecks: false,
    },
    {
      id: "t-switch",
      name: "Switch",
      supertype: "Trainer",
      subtypes: ["Item"],
      types: [],
      roleTags: ["switch"],
      ownedUngradedQty: 4,
      alreadyUsedInActiveDecks: false,
    },
    {
      id: "t-rod",
      name: "Super Rod",
      supertype: "Trainer",
      subtypes: ["Item"],
      types: [],
      roleTags: ["recovery"],
      ownedUngradedQty: 4,
      alreadyUsedInActiveDecks: false,
    },
    {
      id: "t-arven",
      name: "Arven",
      supertype: "Trainer",
      subtypes: ["Supporter"],
      types: [],
      roleTags: ["pokemon_search"],
      ownedUngradedQty: 4,
      alreadyUsedInActiveDecks: false,
    },
    {
      id: "e-fire",
      name: "Basic Fire Energy",
      supertype: "Energy",
      subtypes: ["Basic"],
      types: [],
      roleTags: ["basic_energy"],
      ownedUngradedQty: 0, // Relies on Unlimited Basic Energy toggle
      alreadyUsedInActiveDecks: false,
    },
  ];
}

describe("Offline Deterministic Deck Builder & Surprise Me", () => {
  it("builds a legal 60-card deck strictly from owned ungraded cards with Play Guide", () => {
    const pool = createSamplePool();
    const res = buildDeterministicDeck({
      pool,
      formatRules: UNLIMITED_RULES,
      req: {
        mode: "surprise_me",
        surpriseStyle: "anti_meta",
        format: "unlimited",
        ownershipMode: "owned_only",
        assumeUnlimitedBasicEnergy: true,
        maxMissingAllowed: 0,
      },
    });

    const total = res.cards.reduce((s, c) => s + c.quantity, 0);
    expect(total).toBe(60);
    expect(res.playGuide.winCondition.length).toBeGreaterThan(10);
    expect(res.playGuide.setupTurns.length).toBeGreaterThan(0);

    const byId = new Map(pool.map((c) => [c.id, c]));
    const ownedMap = new Map(pool.map((c) => [c.name.toLowerCase(), c.ownedUngradedQty]));

    const validation = validateDeck({
      entries: res.cards.map((c) => ({ card: byId.get(c.cardId)!, quantity: c.quantity })),
      formatRules: UNLIMITED_RULES,
      ownershipMode: "owned_only",
      assumeUnlimitedBasicEnergy: true,
      ownedUngradedByName: ownedMap,
    });

    expect(validation.valid).toBe(true);
    expect(validation.errors).toHaveLength(0);
    expect(res.playability.status).not.toBe("unplayable");
  });

  it("refuses to generate a padded junk deck when user owns too few cards", () => {
    const tinyPool: CandidatePoolCard[] = [
      {
        id: "c1",
        name: "Charmander",
        supertype: "Pokemon",
        subtypes: ["Basic"],
        types: ["Fire"],
        attacks: [{ name: "Ember", cost: ["Fire"], damage: "30", effect: "" }],
        ownedUngradedQty: 2,
        alreadyUsedInActiveDecks: false,
      },
      {
        id: "c2",
        name: "Squirtle",
        supertype: "Pokemon",
        subtypes: ["Basic"],
        types: ["Water"],
        attacks: [{ name: "Water Gun", cost: ["Water"], damage: "20", effect: "" }],
        ownedUngradedQty: 2,
        alreadyUsedInActiveDecks: false,
      },
      {
        id: "e-grass",
        name: "Basic Grass Energy",
        supertype: "Energy",
        subtypes: ["Basic"],
        types: [],
        ownedUngradedQty: 0,
        alreadyUsedInActiveDecks: false,
      },
    ];

    expect(() =>
      buildDeterministicDeck({
        pool: tinyPool,
        formatRules: UNLIMITED_RULES,
        req: {
          mode: "custom",
          format: "unlimited",
          ownershipMode: "owned_only",
          assumeUnlimitedBasicEnergy: true,
          maxMissingAllowed: 0,
        },
      })
    ).toThrow(DeckUnviableError);
  });
});
