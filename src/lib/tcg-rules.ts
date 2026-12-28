import type { CardAttack } from "@/db/schema";
import { hasRuleBox, isAceSpec, isBasicEnergy, isRadiant } from "./role-tagger";

export type DeckFormat = "unlimited" | "standard" | "expanded" | "glc";
export type OwnershipMode = "owned_only" | "near_complete";

export interface RuleCard {
  id: string;
  name: string;
  supertype: string; // Pokemon | Trainer | Energy
  subtypes: string[];
  types: string[];
  evolvesFrom?: string | null;
  regulationMark?: string | null;
  legalities?: { standard?: boolean; expanded?: boolean };
  roleTags?: string[];
  attacks?: CardAttack[];
  rulesText?: string | null;
}

export interface DeckEntry {
  card: RuleCard;
  quantity: number;
  isMissingSuggestion?: boolean;
}

export interface FormatRuleConfig {
  format: DeckFormat;
  allowedRegulationMarks: string[];
  bannedCardNames: string[];
  bannedCardIds: string[];
}

export interface ValidationIssue {
  code: string;
  severity: "error" | "warning";
  message: string;
  cardName?: string;
}

export interface DeckValidationResult {
  valid: boolean;
  totalCards: number;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface DeckConsistencyStats {
  totalCards: number;
  pokemonCount: number;
  trainerCount: number;
  energyCount: number;
  basicPokemonCount: number;
  drawAndSearchCount: number;
  mulliganChancePercent: number; // Exact hypergeometric P(0 Basics in 7 cards)
  averageAttackEnergyCost: number;
}

export interface PlayabilityIssue {
  code:
    | "UNPAYABLE_ATTACK"
    | "EXCESSIVE_ENERGY"
    | "TOO_LITTLE_ENERGY"
    | "LOW_POKEMON_COUNT"
    | "LOW_BASIC_COUNT"
    | "LOW_TRAINER_SUPPORT"
    | "LOW_DRAW_SEARCH"
    | "TOO_MANY_ENERGY_TYPES";
  severity: "blocker" | "warning";
  message: string;
}

export interface DeckPlayabilityReport {
  status: "strong" | "playable_with_caveats" | "unplayable";
  score: number; // 0..100
  providedEnergyTypes: string[];
  requiredEnergyTypes: string[];
  missingEnergyTypes: string[];
  issues: PlayabilityIssue[];
}

export interface CardOverlapAlert {
  cardId: string;
  cardName: string;
  ownedUngradedQty: number;
  totalUsedAcrossActiveDecks: number;
  shortageForSimultaneous: number;
  decksUsingCard: Array<{ deckId: string; deckName: string; quantity: number }>;
}

/**
 * Exact log-space binomial coefficient ratio: C(n - k, draw) / C(n, draw)
 * Calculates the exact probability of drawing ZERO Basic Pokemon in a 7-card opening hand.
 */
export function calculateMulliganProbability(
  deckSize: number,
  basicCount: number,
  handSize = 7
): number {
  if (deckSize <= 0 || handSize <= 0) return 100;
  if (basicCount <= 0) return 100;
  if (deckSize - basicCount < handSize) return 0;

  let prob = 1;
  for (let i = 0; i < handSize; i++) {
    prob *= (deckSize - basicCount - i) / (deckSize - i);
  }
  return Number((prob * 100).toFixed(1));
}

export function isBasicPokemon(card: RuleCard): boolean {
  if (card.supertype.toLowerCase() !== "pokemon") return false;
  const subs = card.subtypes.map((s) => s.toLowerCase());
  if (subs.includes("basic")) return true;
  if (!card.evolvesFrom && !subs.includes("stage 1") && !subs.includes("stage 2") && !subs.includes("vmax") && !subs.includes("vstar")) {
    return true;
  }
  return false;
}

export function isCardLegalInFormat(
  card: RuleCard,
  rules: FormatRuleConfig
): { legal: boolean; reason?: string } {
  const nameLower = card.name.toLowerCase();
  if (
    rules.bannedCardNames.some((b) => b.toLowerCase() === nameLower) ||
    rules.bannedCardIds.includes(card.id)
  ) {
    return { legal: false, reason: `${card.name} is banned in ${rules.format.toUpperCase()}.` };
  }

  if (rules.format === "unlimited") {
    return { legal: true };
  }

  if (rules.format === "glc") {
    if (hasRuleBox(card)) {
      return {
        legal: false,
        reason: `${card.name} has a Rule Box and is not allowed in Gym Leader Challenge (GLC).`,
      };
    }
    return { legal: true };
  }

  if (rules.format === "standard") {
    if (isBasicEnergy(card)) return { legal: true };
    if (card.legalities?.standard) return { legal: true };
    if (
      card.regulationMark &&
      rules.allowedRegulationMarks.includes(card.regulationMark.toUpperCase())
    ) {
      return { legal: true };
    }
    return {
      legal: false,
      reason: `${card.name} is not Standard-legal (Regulation Mark ${card.regulationMark ?? "none"}).`,
    };
  }

  if (rules.format === "expanded") {
    if (isBasicEnergy(card)) return { legal: true };
    if (card.legalities?.expanded === false) {
      return { legal: false, reason: `${card.name} is not Expanded-legal.` };
    }
    return { legal: true };
  }

  return { legal: true };
}

/**
 * Validates a 60-card Pokemon TCG deck against format rules, evolution lines,
 * copy limits (grouped by card name across variants), ACE SPEC/Radiant limits,
 * and strict UNGRADED ownership constraints.
 */
export function validateDeck(params: {
  entries: DeckEntry[];
  formatRules: FormatRuleConfig;
  ownershipMode: OwnershipMode;
  assumeUnlimitedBasicEnergy: boolean;
  /** Map of cardId -> playable UNGRADED owned quantity (graded slabs must already be excluded!) */
  ownedUngradedByCardId?: Map<string, number>;
  /** Optional map of lowercase card name -> total ungraded owned qty across all printings */
  ownedUngradedByName?: Map<string, number>;
  maxMissingAllowed?: number;
}): DeckValidationResult {
  const {
    entries,
    formatRules,
    ownershipMode,
    assumeUnlimitedBasicEnergy,
    ownedUngradedByCardId,
    ownedUngradedByName,
    maxMissingAllowed = 8,
  } = params;

  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  let totalCards = 0;
  let basicPokemonCount = 0;
  let aceSpecCount = 0;
  let radiantCount = 0;
  let missingCardsTotal = 0;

  const copyCountByName = new Map<string, { displayName: string; count: number; isBasicE: boolean }>();
  const pokemonNamesInDeck = new Set<string>();
  const pokemonTypesInDeck = new Set<string>();
  let hasRareCandy = false;

  for (const entry of entries) {
    const qty = entry.quantity;
    if (qty <= 0) continue;
    totalCards += qty;

    const card = entry.card;
    const nameKey = card.name.trim().toLowerCase();
    const basicE = isBasicEnergy(card);

    if (nameKey === "rare candy") hasRareCandy = true;

    const prev = copyCountByName.get(nameKey);
    copyCountByName.set(nameKey, {
      displayName: card.name,
      count: (prev?.count ?? 0) + qty,
      isBasicE: basicE,
    });

    if (card.supertype.toLowerCase() === "pokemon") {
      pokemonNamesInDeck.add(nameKey);
      for (const t of card.types) pokemonTypesInDeck.add(t);
      if (isBasicPokemon(card)) basicPokemonCount += qty;
    }

    if (isAceSpec(card)) aceSpecCount += qty;
    if (isRadiant(card)) radiantCount += qty;

    // Format legality check
    const legality = isCardLegalInFormat(card, formatRules);
    if (!legality.legal) {
      errors.push({
        code: "FORMAT_ILLEGAL",
        severity: "error",
        cardName: card.name,
        message: legality.reason ?? `${card.name} is not legal in ${formatRules.format}.`,
      });
    }

    // Ownership check (strictly UNGRADED copies!)
    if (ownedUngradedByCardId || ownedUngradedByName) {
      if (!(basicE && assumeUnlimitedBasicEnergy)) {
        const ownedExact = ownedUngradedByCardId?.get(card.id) ?? 0;
        const ownedByName = ownedUngradedByName?.get(nameKey) ?? 0;
        const available = Math.max(ownedExact, ownedByName);
        if (qty > available) {
          const shortfall = qty - available;
          missingCardsTotal += shortfall;
          if (ownershipMode === "owned_only") {
            errors.push({
              code: "NOT_OWNED",
              severity: "error",
              cardName: card.name,
              message: `Need ${qty}× ${card.name} (playable ungraded), but you only own ${available}.`,
            });
          }
        }
      }
    }
  }

  // Exact 60-card rule
  if (totalCards !== 60) {
    errors.push({
      code: "DECK_SIZE",
      severity: "error",
      message: `Deck has ${totalCards} cards; a legal Pokémon TCG deck must contain exactly 60 cards.`,
    });
  }

  // Max copies per card name (4 normal, 1 for GLC, unlimited for Basic Energy)
  const maxPerName = formatRules.format === "glc" ? 1 : 4;
  for (const [, info] of copyCountByName.entries()) {
    if (!info.isBasicE && info.count > maxPerName) {
      errors.push({
        code: "COPY_LIMIT",
        severity: "error",
        cardName: info.displayName,
        message: `${info.displayName} has ${info.count} copies across printings (max ${maxPerName} allowed in ${formatRules.format.toUpperCase()}).`,
      });
    }
  }

  // ACE SPEC & Radiant limits
  if (aceSpecCount > 1) {
    errors.push({
      code: "ACE_SPEC_LIMIT",
      severity: "error",
      message: `Deck contains ${aceSpecCount} ACE SPEC cards (maximum 1 allowed).`,
    });
  }
  if (radiantCount > 1) {
    errors.push({
      code: "RADIANT_LIMIT",
      severity: "error",
      message: `Deck contains ${radiantCount} Radiant Pokémon (maximum 1 allowed).`,
    });
  }

  // At least 1 Basic Pokemon
  if (basicPokemonCount < 1) {
    errors.push({
      code: "NO_BASIC_POKEMON",
      severity: "error",
      message: "Deck must contain at least 1 Basic Pokémon.",
    });
  } else if (basicPokemonCount < 8) {
    warnings.push({
      code: "LOW_BASIC_COUNT",
      severity: "warning",
      message: `Only ${basicPokemonCount} Basic Pokémon — mulligan rate will be high (${calculateMulliganProbability(totalCards || 60, basicPokemonCount)}%).`,
    });
  }

  // GLC Single-Type Rule
  if (formatRules.format === "glc" && pokemonTypesInDeck.size > 1) {
    errors.push({
      code: "GLC_MULTI_TYPE",
      severity: "error",
      message: `GLC decks may only contain Pokémon of 1 type (found: ${Array.from(pokemonTypesInDeck).join(", ")}).`,
    });
  }

  // Evolution line check
  for (const entry of entries) {
    const card = entry.card;
    if (card.supertype.toLowerCase() !== "pokemon" || !card.evolvesFrom) continue;
    const preEvoKey = card.evolvesFrom.trim().toLowerCase();
    const subs = card.subtypes.map((s) => s.toLowerCase());
    const isStage2 = subs.includes("stage 2");

    if (!pokemonNamesInDeck.has(preEvoKey)) {
      if (isStage2 && hasRareCandy) {
        warnings.push({
          code: "STAGE2_RARE_CANDY_ONLY",
          severity: "warning",
          cardName: card.name,
          message: `${card.name} evolves from ${card.evolvesFrom} (not in deck) — relying solely on Rare Candy.`,
        });
      } else {
        errors.push({
          code: "BROKEN_EVOLUTION",
          severity: "error",
          cardName: card.name,
          message: `${card.name} evolves from ${card.evolvesFrom}, which is missing from the deck.`,
        });
      }
    }
  }

  // Near-Complete missing budget check
  if (ownershipMode === "near_complete" && missingCardsTotal > maxMissingAllowed) {
    errors.push({
      code: "MISSING_BUDGET_EXCEEDED",
      severity: "error",
      message: `Deck needs ${missingCardsTotal} unowned cards, exceeding your Near-Complete limit of ${maxMissingAllowed}.`,
    });
  }

  return {
    valid: errors.length === 0,
    totalCards,
    errors,
    warnings,
  };
}

/**
 * Calculates the live Deck Consistency Snapshot (Mulligan %, Basics, Draw/Search, Avg Energy Cost).
 */
export function computeDeckConsistency(entries: DeckEntry[]): DeckConsistencyStats {
  let totalCards = 0;
  let pokemonCount = 0;
  let trainerCount = 0;
  let energyCount = 0;
  let basicPokemonCount = 0;
  let drawAndSearchCount = 0;
  let attackCostSum = 0;
  let attackSamples = 0;

  for (const entry of entries) {
    const qty = entry.quantity;
    if (qty <= 0) continue;
    totalCards += qty;
    const c = entry.card;
    const st = c.supertype.toLowerCase();

    if (st === "pokemon") {
      pokemonCount += qty;
      if (isBasicPokemon(c)) basicPokemonCount += qty;
      for (const atk of c.attacks ?? []) {
        const costLen = (atk.cost ?? []).filter((x) => x && x.toLowerCase() !== "free").length;
        attackCostSum += costLen * qty;
        attackSamples += qty;
      }
    } else if (st === "trainer") {
      trainerCount += qty;
    } else if (st === "energy") {
      energyCount += qty;
    }

    const tags = c.roleTags ?? [];
    if (
      tags.includes("draw_supporter") ||
      tags.includes("draw_engine") ||
      tags.includes("pokemon_search")
    ) {
      drawAndSearchCount += qty;
    }
  }

  return {
    totalCards,
    pokemonCount,
    trainerCount,
    energyCount,
    basicPokemonCount,
    drawAndSearchCount,
    mulliganChancePercent: calculateMulliganProbability(
      totalCards || 60,
      basicPokemonCount
    ),
    averageAttackEnergyCost:
      attackSamples > 0 ? Number((attackCostSum / attackSamples).toFixed(2)) : 0,
  };
}

const COLORED_ENERGY_TYPES = [
  "Grass",
  "Fire",
  "Water",
  "Lightning",
  "Psychic",
  "Fighting",
  "Darkness",
  "Metal",
  "Fairy",
] as const;

/**
 * Infers which colored Energy types an Energy card provides (or "Any" for Rainbow/Luminous/Prism/etc.).
 */
export function getProvidedEnergyTypes(card: RuleCard): string[] {
  if (card.supertype.toLowerCase() !== "energy") return [];
  const nameL = card.name.toLowerCase();
  const textL = (card.rulesText ?? "").toLowerCase();

  if (
    /rainbow|luminous|aurora|prism|legacy|unit|reversal|neo upper|mist/.test(nameL) ||
    /every type of energy|any type of energy/.test(textL)
  ) {
    return ["Any"];
  }

  const found: string[] = [];
  for (const t of COLORED_ENERGY_TYPES) {
    if (nameL.includes(t.toLowerCase())) {
      found.push(t);
    }
  }
  if (found.length > 0) return found;
  return ["Colorless"];
}

/**
 * Evaluates whether a 60-card deck is actually PLAYABLE & WORKABLE (not just technically legal!).
 * Catches:
 *  - Pokemon whose attacks require Energy types absent from the deck (e.g. Fire/Water attackers with only Grass Energy)
 *  - Decks padded with excessive Basic Energy (> 22 Energy)
 *  - Decks with too few Pokemon, too few Basics, or virtually no Trainers/Draw support
 */
export function evaluateDeckPlayability(
  entries: DeckEntry[]
): DeckPlayabilityReport {
  const stats = computeDeckConsistency(entries);
  const issues: PlayabilityIssue[] = [];
  let score = 100;

  const providedSet = new Set<string>();
  let hasAnyTypeEnergy = false;
  for (const e of entries) {
    if (e.quantity <= 0) continue;
    for (const t of getProvidedEnergyTypes(e.card)) {
      if (t === "Any") hasAnyTypeEnergy = true;
      else providedSet.add(t);
    }
  }

  const requiredSet = new Set<string>();
  const unpayablePokemon: Array<{ name: string; neededTypes: string[] }> = [];

  for (const e of entries) {
    if (e.quantity <= 0 || e.card.supertype.toLowerCase() !== "pokemon") continue;
    const attacks = e.card.attacks ?? [];
    if (attacks.length === 0) continue;

    let hasAtLeastOnePayableAttack = false;
    const missingForThisPokemon = new Set<string>();

    for (const atk of attacks) {
      const coloredCosts = (atk.cost ?? []).filter((c) =>
        COLORED_ENERGY_TYPES.some((t) => t.toLowerCase() === c.toLowerCase())
      );
      for (const c of coloredCosts) {
        const canonical =
          COLORED_ENERGY_TYPES.find((t) => t.toLowerCase() === c.toLowerCase()) ?? c;
        requiredSet.add(canonical);
      }

      const canPay =
        hasAnyTypeEnergy ||
        coloredCosts.every((c) =>
          Array.from(providedSet).some((p) => p.toLowerCase() === c.toLowerCase())
        );

      if (canPay) {
        hasAtLeastOnePayableAttack = true;
      } else {
        for (const c of coloredCosts) {
          const canonical =
            COLORED_ENERGY_TYPES.find((t) => t.toLowerCase() === c.toLowerCase()) ?? c;
          if (!providedSet.has(canonical)) missingForThisPokemon.add(canonical);
        }
      }
    }

    if (!hasAtLeastOnePayableAttack && missingForThisPokemon.size > 0) {
      unpayablePokemon.push({
        name: e.card.name,
        neededTypes: Array.from(missingForThisPokemon),
      });
    }
  }

  const missingEnergyTypes = hasAnyTypeEnergy
    ? []
    : Array.from(requiredSet).filter((t) => !providedSet.has(t));

  if (unpayablePokemon.length > 0) {
    const sample = unpayablePokemon
      .slice(0, 4)
      .map((p) => `${p.name} (needs ${p.neededTypes.join("/")})`)
      .join(", ");
    issues.push({
      code: "UNPAYABLE_ATTACK",
      severity: "blocker",
      message: `Unusable attackers — ${sample} cannot pay for their attacks because this deck has no ${missingEnergyTypes.join(" / ")} Energy.`,
    });
    score -= 45;
  }

  // Excessive Basic/Total Energy padding check
  if (stats.energyCount > 24) {
    issues.push({
      code: "EXCESSIVE_ENERGY",
      severity: "blocker",
      message: `Deck is overloaded with ${stats.energyCount} Energy cards (healthy decks run 8–20). It would constantly draw dead hands.`,
    });
    score -= 40;
  } else if (stats.energyCount > 20) {
    issues.push({
      code: "EXCESSIVE_ENERGY",
      severity: "warning",
      message: `Deck runs ${stats.energyCount} Energy cards (most playable decks perform best around 8–18 Energy).`,
    });
    score -= 12;
  }

  if (stats.energyCount < 6 && stats.averageAttackEnergyCost > 0.5) {
    issues.push({
      code: "TOO_LITTLE_ENERGY",
      severity: "blocker",
      message: `Only ${stats.energyCount} Energy cards — not enough to power attacks reliably.`,
    });
    score -= 35;
  }

  // Minimum playable Pokemon & Basics
  if (stats.pokemonCount < 8) {
    issues.push({
      code: "LOW_POKEMON_COUNT",
      severity: "blocker",
      message: `Only ${stats.pokemonCount} Pokémon in the deck — too few attackers to survive a 6-Prize game.`,
    });
    score -= 35;
  }

  if (stats.basicPokemonCount < 5) {
    issues.push({
      code: "LOW_BASIC_COUNT",
      severity: "blocker",
      message: `Only ${stats.basicPokemonCount} Basic Pokémon (${stats.mulliganChancePercent}% mulligan chance) — too inconsistent to start games.`,
    });
    score -= 30;
  } else if (stats.basicPokemonCount < 8) {
    issues.push({
      code: "LOW_BASIC_COUNT",
      severity: "warning",
      message: `Only ${stats.basicPokemonCount} Basic Pokémon (${stats.mulliganChancePercent}% mulligan chance). Aim for 8–14 Basics.`,
    });
    score -= 10;
  }

  // Trainer & Draw/Search consistency check
  if (stats.trainerCount < 8) {
    issues.push({
      code: "LOW_TRAINER_SUPPORT",
      severity: "blocker",
      message: `Only ${stats.trainerCount} Trainer cards — a playable deck needs Trainers to search Pokémon, draw cards, and recover.`,
    });
    score -= 35;
  } else if (stats.trainerCount < 18) {
    issues.push({
      code: "LOW_TRAINER_SUPPORT",
      severity: "warning",
      message: `Light on Trainers (${stats.trainerCount}) — adding more draw & search Trainers will make this deck much smoother.`,
    });
    score -= 12;
  }

  if (stats.drawAndSearchCount < 4) {
    issues.push({
      code: "LOW_DRAW_SEARCH",
      severity: "warning",
      message: `Only ${stats.drawAndSearchCount} Draw/Search cards — hands may stall out mid-game.`,
    });
    score -= 15;
  }

  // Too many colored Energy types check
  const coloredProvided = Array.from(providedSet).filter((t) => t !== "Colorless");
  if (coloredProvided.length >= 3 && !hasAnyTypeEnergy) {
    issues.push({
      code: "TOO_MANY_ENERGY_TYPES",
      severity: "warning",
      message: `Deck splits across ${coloredProvided.length} Energy types (${coloredProvided.join(", ")}), which can make drawing the right Energy clunky.`,
    });
    score -= 15;
  }

  const clampedScore = Math.max(0, Math.min(100, score));
  const hasBlocker = issues.some((i) => i.severity === "blocker");
  const status: DeckPlayabilityReport["status"] = hasBlocker
    ? "unplayable"
    : issues.length > 0
      ? "playable_with_caveats"
      : "strong";

  return {
    status,
    score: clampedScore,
    providedEnergyTypes: hasAnyTypeEnergy
      ? ["Any", ...Array.from(providedSet)]
      : Array.from(providedSet),
    requiredEnergyTypes: Array.from(requiredSet),
    missingEnergyTypes,
    issues,
  };
}

/**
 * Computes physical card reuse overlaps across all ACTIVE saved decks.
 * Cards can freely appear in multiple saved decks — this alerts the user whenever
 * they don't own enough ungraded copies to keep all active decks built simultaneously.
 * Decks with status === 'saved_for_later' are intentionally excluded.
 */
export function computeCrossDeckOverlaps(params: {
  activeDecks: Array<{
    deckId: string;
    deckName: string;
    cards: Array<{
      cardId: string;
      cardName: string;
      quantity: number;
      isBasicEnergy: boolean;
    }>;
  }>;
  ownedUngradedByCardName: Map<string, number>;
  assumeUnlimitedBasicEnergy: boolean;
}): CardOverlapAlert[] {
  const usageByName = new Map<
    string,
    {
      cardId: string;
      cardName: string;
      totalUsed: number;
      decks: Array<{ deckId: string; deckName: string; quantity: number }>;
    }
  >();

  for (const deck of params.activeDecks) {
    // Aggregate copies of same card name within a single deck first
    const inThisDeck = new Map<string, { cardId: string; cardName: string; qty: number }>();
    for (const c of deck.cards) {
      if (c.isBasicEnergy && params.assumeUnlimitedBasicEnergy) continue;
      const key = c.cardName.trim().toLowerCase();
      const prev = inThisDeck.get(key);
      if (prev) prev.qty += c.quantity;
      else inThisDeck.set(key, { cardId: c.cardId, cardName: c.cardName, qty: c.quantity });
    }

    for (const [key, info] of inThisDeck.entries()) {
      const bucket = usageByName.get(key) ?? {
        cardId: info.cardId,
        cardName: info.cardName,
        totalUsed: 0,
        decks: [],
      };
      bucket.totalUsed += info.qty;
      bucket.decks.push({
        deckId: deck.deckId,
        deckName: deck.deckName,
        quantity: info.qty,
      });
      usageByName.set(key, bucket);
    }
  }

  const alerts: CardOverlapAlert[] = [];
  for (const [key, bucket] of usageByName.entries()) {
    // Only warn about cross-deck physical reuse when the card is shared across 2+ active decks
    if (bucket.decks.length < 2) continue;
    const owned = params.ownedUngradedByCardName.get(key) ?? 0;
    if (bucket.totalUsed > owned) {
      alerts.push({
        cardId: bucket.cardId,
        cardName: bucket.cardName,
        ownedUngradedQty: owned,
        totalUsedAcrossActiveDecks: bucket.totalUsed,
        shortageForSimultaneous: bucket.totalUsed - owned,
        decksUsingCard: bucket.decks,
      });
    }
  }

  return alerts.sort((a, b) => b.shortageForSimultaneous - a.shortageForSimultaneous);
}
