import type { DeckPlayGuide } from "@/db/schema";
import { hasRuleBox, isAceSpec, isBasicEnergy, isRadiant } from "@/lib/role-tagger";
import {
  evaluateDeckPlayability,
  getProvidedEnergyTypes,
  isBasicPokemon,
  isCardLegalInFormat,
  validateDeck,
  type DeckEntry,
  type DeckFormat,
  type DeckPlayabilityReport,
  type FormatRuleConfig,
  type OwnershipMode,
  type RuleCard,
} from "@/lib/tcg-rules";
import {
  buildTargetForProvider,
  generateAiJson,
  type ResolvedAiTarget,
} from "./providers";

export interface CandidatePoolCard extends RuleCard {
  ownedUngradedQty: number;
  alreadyUsedInActiveDecks: boolean;
}

export interface GeneratedDeckResult {
  name: string;
  cards: Array<{
    cardId: string;
    quantity: number;
    isMissingSuggestion: boolean;
    roleLabel: string;
  }>;
  playGuide: DeckPlayGuide;
  playability: DeckPlayabilityReport;
  engine: "hybrid_ai" | "offline_deterministic";
  aiNotice?: string;
  tokensUsed?: { input: number; output: number; model: string };
}

export interface DeckGenRequest {
  mode: "custom" | "surprise_me" | "adapt_meta";
  format: DeckFormat;
  ownershipMode: OwnershipMode;
  assumeUnlimitedBasicEnergy: boolean;
  maxMissingAllowed: number;
  // Custom prompt fields
  focusType?: string;
  focusPokemon?: string;
  focusMoveOrMechanic?: string;
  playstyle?: string;
  freePrompt?: string;
  // Surprise Me spice
  surpriseStyle?: "rogue" | "anti_meta" | "wildcard";
  // Adapt Meta base cards
  baseMetaDeckName?: string;
  baseMetaCardNames?: string[];
}

export class DeckUnviableError extends Error {
  public readonly reasons: string[];
  constructor(message: string, reasons: string[] = []) {
    super(message);
    this.name = "DeckUnviableError";
    this.reasons = reasons;
  }
}

const COLORED_TYPES = new Set([
  "grass",
  "fire",
  "water",
  "lightning",
  "psychic",
  "fighting",
  "darkness",
  "metal",
  "fairy",
]);

/**
 * Pre-flight readiness check: verifies the user's playable (ungraded) collection actually has
 * enough format-legal Pokemon, Trainers, and non-Energy cards to build a REAL workable 60-card deck
 * rather than padding 40+ Basic Energy onto a handful of random cards.
 */
export function checkCollectionReadiness(params: {
  pool: CandidatePoolCard[];
  formatRules: FormatRuleConfig;
  ownershipMode: OwnershipMode;
  maxMissingAllowed: number;
}): { ok: boolean; error?: string; reasons?: string[] } {
  const { pool, formatRules, ownershipMode, maxMissingAllowed } = params;
  const maxPerName = formatRules.format === "glc" ? 1 : 4;

  // Aggregate playable ungraded copies per card name (respecting copy cap!)
  const usableByName = new Map<
    string,
    { card: CandidatePoolCard; qty: number }
  >();

  for (const c of pool) {
    if (c.ownedUngradedQty <= 0) continue;
    if (!isCardLegalInFormat(c, formatRules).legal) continue;
    if (isBasicEnergy(c)) continue;

    const key = c.name.trim().toLowerCase();
    const prev = usableByName.get(key);
    const nextQty = Math.min(maxPerName, (prev?.qty ?? 0) + c.ownedUngradedQty);
    usableByName.set(key, { card: prev?.card ?? c, qty: nextQty });
  }

  let usableBasics = 0;
  let usablePokemon = 0;
  let usableTrainers = 0;
  let usableNonBasicEnergy = 0;

  for (const { card, qty } of usableByName.values()) {
    usableNonBasicEnergy += qty;
    const st = card.supertype.toLowerCase();
    if (st === "pokemon") {
      usablePokemon += qty;
      if (isBasicPokemon(card)) usableBasics += qty;
    } else if (st === "trainer") {
      usableTrainers += qty;
    }
  }

  const extraBudget = ownershipMode === "near_complete" ? maxMissingAllowed : 0;
  const reasons: string[] = [];

  if (usableBasics + extraBudget < 5) {
    reasons.push(
      `Only ${usableBasics} format-legal Basic Pokémon owned (need at least 5+ Basics to avoid constant mulligans).`
    );
  }
  if (usablePokemon + extraBudget < 8) {
    reasons.push(
      `Only ${usablePokemon} format-legal Pokémon owned (a workable deck needs at least 8–14 Pokémon).`
    );
  }
  if (usableTrainers + extraBudget < 8) {
    reasons.push(
      `Only ${usableTrainers} format-legal Trainer cards owned (a workable deck needs at least 8+ Trainers for draw, search & setup).`
    );
  }
  if (usableNonBasicEnergy + extraBudget < 36) {
    reasons.push(
      `Only ${usableNonBasicEnergy} usable non-Energy cards in ${formatRules.format.toUpperCase()} (need at least 36 so the deck isn't padded with 25+ Basic Energy).`
    );
  }

  if (reasons.length > 0) {
    const tip =
      ownershipMode === "owned_only"
        ? "Scan or add more ungraded Pokémon & Trainer cards, or switch to 'Near-Complete' mode to see which cards would complete a playable deck."
        : "Your collection needs more playable Pokémon & Trainer cards before a viable 60-card deck can be built even with missing card suggestions.";
    return {
      ok: false,
      error: `Cannot build a playable 60-card deck from your current ${formatRules.format.toUpperCase()} collection yet. ${tip}`,
      reasons,
    };
  }

  return { ok: true };
}

function getRequiredAttackEnergyTypes(card: RuleCard): string[] {
  const req = new Set<string>();
  for (const atk of card.attacks ?? []) {
    for (const cost of atk.cost ?? []) {
      if (COLORED_TYPES.has(cost.toLowerCase())) {
        req.add(cost[0].toUpperCase() + cost.slice(1).toLowerCase());
      }
    }
  }
  return Array.from(req);
}

function scoreCardForGoal(card: CandidatePoolCard, req: DeckGenRequest): number {
  let score = 10;
  const nameL = card.name.toLowerCase();
  const tags = card.roleTags ?? [];
  const typesL = card.types.map((t) => t.toLowerCase());
  const textL = [
    nameL,
    card.rulesText ?? "",
    ...(card.attacks ?? []).map((a) => `${a.name} ${a.effect}`),
  ]
    .join(" ")
    .toLowerCase();

  if (req.focusType && typesL.includes(req.focusType.toLowerCase())) {
    score += 45;
  }
  if (req.focusPokemon && nameL.includes(req.focusPokemon.toLowerCase())) {
    score += 80;
  }
  if (req.focusMoveOrMechanic) {
    const kw = req.focusMoveOrMechanic.toLowerCase();
    if (textL.includes(kw) || tags.some((t) => t.includes(kw))) {
      score += 55;
    }
  }
  if (req.freePrompt) {
    const tokens = req.freePrompt
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 3);
    for (const tok of tokens) {
      if (textL.includes(tok)) score += 18;
    }
  }

  const style = (req.playstyle ?? "").toLowerCase();
  if (style.includes("aggro") && isBasicPokemon(card) && !card.evolvesFrom) {
    score += 18;
  }
  if (
    (style.includes("control") || style.includes("stall")) &&
    (tags.includes("hand_disruption") ||
      tags.includes("mill_control") ||
      tags.includes("status_control") ||
      tags.includes("heal_tank"))
  ) {
    score += 32;
  }
  if (
    style.includes("spread") &&
    (tags.includes("spread_damage") || tags.includes("bench_snipe"))
  ) {
    score += 40;
  }

  if (req.mode === "surprise_me") {
    if (!card.alreadyUsedInActiveDecks) score += 25;
    if (req.surpriseStyle === "anti_meta") {
      if (!hasRuleBox(card) && card.supertype.toLowerCase() === "pokemon") {
        score += 30;
      }
      if (
        tags.includes("hand_disruption") ||
        tags.includes("mill_control") ||
        tags.includes("spread_damage") ||
        tags.includes("status_poison") ||
        tags.includes("status_control")
      ) {
        score += 35;
      }
    }
    score += Math.random() * 24;
  }

  if (tags.includes("draw_supporter")) score += 28;
  if (tags.includes("pokemon_search")) score += 28;
  if (tags.includes("energy_accel")) score += 26;
  if (tags.includes("gust")) score += 22;
  if (tags.includes("evo_shortcut")) score += 18;

  return score;
}

/**
 * Generates a structured How-to-Play & Best Setup Guide deterministically when offline.
 */
export function buildDeterministicPlayGuide(
  deckName: string,
  entries: DeckEntry[],
  req?: Partial<DeckGenRequest>
): DeckPlayGuide {
  const pokemon = entries.filter((e) => e.card.supertype.toLowerCase() === "pokemon");
  const basics = pokemon.filter((e) => isBasicPokemon(e.card));
  const evos = pokemon.filter((e) => !isBasicPokemon(e.card));
  const trainers = entries.filter((e) => e.card.supertype.toLowerCase() === "trainer");
  const drawCards = trainers.filter(
    (e) =>
      (e.card.roleTags ?? []).includes("draw_supporter") ||
      (e.card.roleTags ?? []).includes("draw_engine")
  );
  const searchCards = trainers.filter((e) =>
    (e.card.roleTags ?? []).includes("pokemon_search")
  );
  const gustCards = trainers.filter((e) =>
    (e.card.roleTags ?? []).includes("gust")
  );

  const mainAttackers = (evos.length > 0 ? evos : basics)
    .slice(0, 2)
    .map((e) => e.card.name);
  const starterNames = basics.slice(0, 3).map((e) => e.card.name);
  const searchNames = searchCards.slice(0, 2).map((e) => e.card.name);
  const drawNames = drawCards.slice(0, 2).map((e) => e.card.name);

  return {
    winCondition: `Power up ${mainAttackers.join(" & ") || "your primary attackers"} consistently${req?.playstyle ? ` using a ${req.playstyle} game plan` : ""} to control the Prize race and close out 6 Prize cards cleanly.`,
    setupTurns: [
      `Turn 1: Aim to start or bench ${starterNames.join(", ") || "your Basic Pokémon"} immediately${searchNames.length ? ` using ${searchNames.join(" / ")}` : ""}, and attach your first Energy to an attacker whose move cost matches.`,
      `Turn 2: Refill your hand with ${drawNames.join(" or ") || "your draw Trainers"}, evolve your key lines${evos.length ? ` (${evos.slice(0, 2).map((e) => e.card.name).join(", ")})` : ""}, and apply early pressure.`,
    ],
    keyCombos: [
      searchNames.length && drawNames.length
        ? `Thin Pokémon out of your deck with ${searchNames[0]} BEFORE playing ${drawNames[0]} so your draw hits more Energy and key Trainers.`
        : "Play your Pokémon search items before draw Supporters to thin the deck and improve draw quality.",
      gustCards.length
        ? `Hold ${gustCards[0].card.name} for high-value benched targets (2-Prize Pokémon ex/V or opposing draw engines) to swing the Prize race.`
        : "Keep backup attackers energized on the bench so a single knockout never leaves you stranded.",
    ],
    proTips: [
      "Attach Energy onto a benched attacker whenever your Active Pokémon is likely to be knocked out next turn.",
      `This deck runs ${basics.reduce((s, b) => s + b.quantity, 0)} Basic Pokémon — check your prized cards on your very first deck search.`,
    ],
    watchOuts: [
      "Avoid over-benching low-HP liabilities against spread or bench-sniping opponents.",
      req?.mode === "surprise_me"
        ? "Because this is an off-beat / anti-meta rogue list, lean into disrupting your opponent's rhythm rather than racing straightforward damage."
        : "Manage your Energy attachments carefully so every attacker in play has the exact Energy types needed to attack.",
    ],
  };
}

/**
 * Pure deterministic 60-card builder (works 100% offline / zero AI credits!).
 * Strictly matches Energy types to the chosen Pokemon's ACTUAL attack costs, caps Energy
 * to playable levels (never 30+ Basic Energy padding!), and throws DeckUnviableError
 * if the user's collection cannot produce a workable deck.
 */
export function buildDeterministicDeck(params: {
  pool: CandidatePoolCard[];
  formatRules: FormatRuleConfig;
  req: DeckGenRequest;
}): GeneratedDeckResult {
  const { pool, formatRules, req } = params;
  const maxPerName = formatRules.format === "glc" ? 1 : 4;

  // Pre-flight readiness check
  const readiness = checkCollectionReadiness({
    pool,
    formatRules,
    ownershipMode: req.ownershipMode,
    maxMissingAllowed: req.maxMissingAllowed,
  });
  if (!readiness.ok) {
    throw new DeckUnviableError(
      readiness.error ?? "Not enough playable cards to build a working deck.",
      readiness.reasons ?? []
    );
  }

  const legalPool = pool.filter(
    (c) =>
      isCardLegalInFormat(c, formatRules).legal &&
      (req.ownershipMode === "near_complete" ||
        c.ownedUngradedQty > 0 ||
        (isBasicEnergy(c) && req.assumeUnlimitedBasicEnergy))
  );

  // Determine which Energy types are actually available in the pool
  const energyPool = legalPool.filter((c) => c.supertype.toLowerCase() === "energy");
  const availableEnergyByType = new Map<string, CandidatePoolCard>();
  for (const e of energyPool) {
    for (const t of getProvidedEnergyTypes(e)) {
      if (t !== "Colorless" && !availableEnergyByType.has(t)) {
        availableEnergyByType.set(t, e);
      } else if (
        t !== "Colorless" &&
        isBasicEnergy(e) &&
        !isBasicEnergy(availableEnergyByType.get(t)!)
      ) {
        availableEnergyByType.set(t, e);
      }
    }
  }

  // Determine primary type (preferring types with both owned Pokemon AND available Energy!)
  let targetType = req.focusType?.trim() || "";
  if (!targetType && req.focusPokemon) {
    const match = legalPool.find((c) =>
      c.name.toLowerCase().includes(req.focusPokemon!.toLowerCase())
    );
    if (match?.types[0]) targetType = match.types[0];
  }
  if (!targetType) {
    const typeCounts = new Map<string, number>();
    for (const c of legalPool) {
      if (c.supertype.toLowerCase() !== "pokemon" || c.ownedUngradedQty <= 0) continue;
      for (const t of c.types) {
        if (t === "Colorless") continue;
        typeCounts.set(t, (typeCounts.get(t) ?? 0) + Math.min(maxPerName, c.ownedUngradedQty));
      }
    }
    const rankedTypes = Array.from(typeCounts.entries()).sort((a, b) => b[1] - a[1]);
    if (req.mode === "surprise_me" && rankedTypes.length > 1) {
      const viable = rankedTypes.slice(0, Math.min(4, rankedTypes.length));
      targetType = viable[Math.floor(Math.random() * viable.length)][0];
    } else {
      targetType = rankedTypes[0]?.[0] ?? "Fire";
    }
  }

  // Pick optional secondary type ONLY if primary + Colorless doesn't have enough Pokemon (never for GLC)
  let secondaryType: string | null = null;
  if (formatRules.format !== "glc") {
    const primaryCount = legalPool
      .filter(
        (c) =>
          c.supertype.toLowerCase() === "pokemon" &&
          c.ownedUngradedQty > 0 &&
          (c.types.some((t) => t.toLowerCase() === targetType.toLowerCase()) ||
            c.types.includes("Colorless"))
      )
      .reduce((s, c) => s + Math.min(maxPerName, c.ownedUngradedQty), 0);

    if (primaryCount < 14) {
      const otherCounts = new Map<string, number>();
      for (const c of legalPool) {
        if (c.supertype.toLowerCase() !== "pokemon" || c.ownedUngradedQty <= 0) continue;
        for (const t of c.types) {
          if (t === "Colorless" || t.toLowerCase() === targetType.toLowerCase()) continue;
          if (!availableEnergyByType.has(t) && !availableEnergyByType.has("Any")) continue;
          otherCounts.set(t, (otherCounts.get(t) ?? 0) + Math.min(maxPerName, c.ownedUngradedQty));
        }
      }
      const bestSecondary = Array.from(otherCounts.entries()).sort((a, b) => b[1] - a[1])[0];
      if (bestSecondary) secondaryType = bestSecondary[0];
    }
  }

  const allowedPokemonTypes = new Set<string>(
    [targetType, secondaryType, "Colorless"]
      .filter((x): x is string => Boolean(x))
      .map((x) => x.toLowerCase())
  );

  const adjustedReq: DeckGenRequest = { ...req, focusType: targetType };

  const selected = new Map<
    string,
    { card: CandidatePoolCard; qty: number; missing: boolean; role: string }
  >();
  const usedByName = new Map<string, number>();
  let total = 0;
  let missingUsed = 0;
  let hasAceSpec = false;
  let hasRadiant = false;

  const canAdd = (
    card: CandidatePoolCard,
    wantQty: number
  ): { allowedQty: number; missingCount: number } => {
    const basicE = isBasicEnergy(card);
    if (isAceSpec(card) && hasAceSpec) return { allowedQty: 0, missingCount: 0 };
    if (isRadiant(card) && hasRadiant) return { allowedQty: 0, missingCount: 0 };

    const nameKey = card.name.trim().toLowerCase();
    const alreadyName = usedByName.get(nameKey) ?? 0;
    const capByRule = basicE ? 60 : Math.max(0, maxPerName - alreadyName);
    const capByDeck = Math.max(0, 60 - total);
    let maxPossible = Math.min(wantQty, capByRule, capByDeck);
    if (isAceSpec(card) || isRadiant(card)) maxPossible = Math.min(1, maxPossible);
    if (maxPossible <= 0) return { allowedQty: 0, missingCount: 0 };

    if (basicE && req.assumeUnlimitedBasicEnergy) {
      return { allowedQty: maxPossible, missingCount: 0 };
    }

    const ownedAvail = Math.max(
      0,
      card.ownedUngradedQty - (selected.get(card.id)?.qty ?? 0)
    );
    if (req.ownershipMode === "owned_only") {
      return { allowedQty: Math.min(maxPossible, ownedAvail), missingCount: 0 };
    }

    const ownedPart = Math.min(maxPossible, ownedAvail);
    const needMissing = Math.max(0, maxPossible - ownedPart);
    const missingAllowed = Math.min(
      needMissing,
      Math.max(0, req.maxMissingAllowed - missingUsed)
    );
    return {
      allowedQty: ownedPart + missingAllowed,
      missingCount: missingAllowed,
    };
  };

  const addCard = (card: CandidatePoolCard, wantQty: number, role: string): number => {
    const { allowedQty, missingCount } = canAdd(card, wantQty);
    if (allowedQty <= 0) return 0;

    const prev = selected.get(card.id);
    if (prev) {
      prev.qty += allowedQty;
      if (missingCount > 0) prev.missing = true;
    } else {
      selected.set(card.id, {
        card,
        qty: allowedQty,
        missing: missingCount > 0,
        role,
      });
    }

    const nameKey = card.name.trim().toLowerCase();
    usedByName.set(nameKey, (usedByName.get(nameKey) ?? 0) + allowedQty);
    total += allowedQty;
    missingUsed += missingCount;
    if (isAceSpec(card)) hasAceSpec = true;
    if (isRadiant(card)) hasRadiant = true;
    return allowedQty;
  };

  // Helper: only include a Pokemon if all colored Energy types needed for at least one of its attacks are available!
  const canPowerPokemon = (c: CandidatePoolCard): boolean => {
    const reqTypes = getRequiredAttackEnergyTypes(c);
    if (reqTypes.length === 0) return true; // Colorless-only or free attacks!
    if (availableEnergyByType.has("Any")) return true;
    return reqTypes.every(
      (t) =>
        allowedPokemonTypes.has(t.toLowerCase()) && availableEnergyByType.has(t)
    );
  };

  // 1) Pick type-coherent, attack-payable Pokemon (target 14-20 cards)
  const pokemonPool = legalPool
    .filter((c) => {
      if (c.supertype.toLowerCase() !== "pokemon") return false;
      if (formatRules.format === "glc") {
        return (
          c.types.some((t) => t.toLowerCase() === targetType.toLowerCase()) &&
          canPowerPokemon(c)
        );
      }
      const typeMatch = c.types.some((t) => allowedPokemonTypes.has(t.toLowerCase()));
      return typeMatch && canPowerPokemon(c);
    })
    .sort((a, b) => scoreCardForGoal(b, adjustedReq) - scoreCardForGoal(a, adjustedReq));

  const basicsPool = pokemonPool.filter((c) => isBasicPokemon(c));
  const evoPool = pokemonPool.filter((c) => !isBasicPokemon(c));

  const includedBasicNames = new Set<string>();
  for (const b of basicsPool) {
    if (total >= 13) break;
    const want =
      formatRules.format === "glc" ? 1 : Math.min(4, Math.max(2, b.ownedUngradedQty));
    const added = addCard(b, want, "Basic Pokémon");
    if (added > 0) includedBasicNames.add(b.name.trim().toLowerCase());
  }

  const includedAllPokemonNames = new Set(includedBasicNames);
  for (let pass = 0; pass < 2; pass++) {
    for (const evo of evoPool) {
      if (total >= 20) break;
      const pre = evo.evolvesFrom?.trim().toLowerCase();
      if (!pre || !includedAllPokemonNames.has(pre)) continue;
      const want =
        formatRules.format === "glc" ? 1 : Math.min(3, Math.max(1, evo.ownedUngradedQty));
      const added = addCard(evo, want, "Evolution Attacker");
      if (added > 0) includedAllPokemonNames.add(evo.name.trim().toLowerCase());
    }
  }

  // 2) Pick Trainers (target up to 46-48 cards total before Energy)
  const trainerPool = legalPool
    .filter((c) => c.supertype.toLowerCase() === "trainer")
    .sort((a, b) => scoreCardForGoal(b, adjustedReq) - scoreCardForGoal(a, adjustedReq));

  for (const tr of trainerPool) {
    if (total >= 46) break;
    const tags = tr.roleTags ?? [];
    const role = tags.includes("draw_supporter")
      ? "Draw Supporter"
      : tags.includes("pokemon_search")
        ? "Pokémon Search"
        : tags.includes("gust")
          ? "Gust / Disruption"
          : tags.includes("energy_accel")
            ? "Energy Acceleration"
            : "Trainer Support";
    const want =
      formatRules.format === "glc" ? 1 : Math.min(4, Math.max(2, tr.ownedUngradedQty));
    addCard(tr, want, role);
  }

  // 3) Compute EXACT Energy types required by the selected Pokemon's attacks!
  const requiredEnergyWeights = new Map<string, number>();
  for (const s of selected.values()) {
    if (s.card.supertype.toLowerCase() !== "pokemon") continue;
    for (const reqT of getRequiredAttackEnergyTypes(s.card)) {
      requiredEnergyWeights.set(
        reqT,
        (requiredEnergyWeights.get(reqT) ?? 0) + s.qty
      );
    }
  }
  if (requiredEnergyWeights.size === 0 && availableEnergyByType.has(targetType)) {
    requiredEnergyWeights.set(targetType, 1);
  }

  // Reserve a healthy Energy budget (12-18 cards, NEVER > 20 Energy padding!)
  const MAX_ENERGY_BUDGET = 20;
  let energyAdded = 0;

  // First fill additional Trainers/Pokemon if we're below 42 non-Energy cards so Energy stays realistic
  if (total < 42) {
    for (const tr of trainerPool) {
      if (total >= 46) break;
      addCard(tr, 46 - total, "Flex Trainer");
    }
  }
  if (total < 42) {
    for (const b of basicsPool) {
      if (total >= 46) break;
      addCard(b, 46 - total, "Flex Basic");
    }
  }

  // Allocate Energy proportionally across EVERY colored Energy type required by attacks
  const targetEnergySlots = Math.min(MAX_ENERGY_BUDGET, Math.max(0, 60 - total));
  const totalWeight = Array.from(requiredEnergyWeights.values()).reduce(
    (a, b) => a + b,
    0
  );

  if (targetEnergySlots > 0 && totalWeight > 0) {
    const entriesWeight = Array.from(requiredEnergyWeights.entries()).sort(
      (a, b) => b[1] - a[1]
    );
    for (const [eType, weight] of entriesWeight) {
      const eCard =
        availableEnergyByType.get(eType) ?? availableEnergyByType.get("Any");
      if (!eCard) continue;
      const share = Math.max(
        3,
        Math.round((weight / totalWeight) * targetEnergySlots)
      );
      const remainingEnergyBudget = Math.max(0, MAX_ENERGY_BUDGET - energyAdded);
      const added = addCard(
        eCard,
        Math.min(share, remainingEnergyBudget, 60 - total),
        `${eType} Energy`
      );
      energyAdded += added;
    }
  }

  // Top up any final 1–4 slots cleanly using remaining Trainers or matching Energy (still <= 22 Energy max!)
  if (total < 60) {
    for (const tr of trainerPool) {
      if (total >= 60) break;
      addCard(tr, 60 - total, "Flex Trainer");
    }
  }
  if (total < 60 && energyAdded < 22) {
    const topEnergyType = Array.from(requiredEnergyWeights.entries()).sort(
      (a, b) => b[1] - a[1]
    )[0]?.[0];
    const primaryEnergy =
      (topEnergyType ? availableEnergyByType.get(topEnergyType) : null) ??
      availableEnergyByType.get(targetType) ??
      energyPool.find((e) => isBasicEnergy(e));
    if (primaryEnergy) {
      const added = addCard(
        primaryEnergy,
        Math.min(22 - energyAdded, 60 - total),
        "Energy"
      );
      energyAdded += added;
    }
  }

  const finalEntries: DeckEntry[] = Array.from(selected.values()).map((s) => ({
    card: s.card,
    quantity: s.qty,
    isMissingSuggestion: s.missing,
  }));

  const playability = evaluateDeckPlayability(finalEntries);

  // HARD STOP: Refuse to save a broken/unplayable deck (e.g. <60 cards without energy padding, or unpayable attacks!)
  if (total < 60 || playability.status === "unplayable") {
    const blockerReasons = playability.issues
      .filter((i) => i.severity === "blocker")
      .map((i) => i.message);
    if (total < 60) {
      blockerReasons.unshift(
        `Could only assemble ${total}/60 workable cards matching ${targetType}${secondaryType ? ` / ${secondaryType}` : ""} without over-padding with dead Energy.`
      );
    }
    throw new DeckUnviableError(
      `Your current playable (ungraded) cards can't form a working ${targetType} deck in ${formatRules.format.toUpperCase()} yet.`,
      blockerReasons
    );
  }

  const deckName =
    req.mode === "surprise_me"
      ? `${targetType} ${req.surpriseStyle === "anti_meta" ? "Anti-Meta Disruptor" : "Surprise Rogue"}`
      : req.focusPokemon
        ? `${req.focusPokemon} ${req.playstyle || "Custom"} Deck`
        : `${targetType}${secondaryType ? `/${secondaryType}` : ""} ${req.playstyle || req.focusMoveOrMechanic || "Custom"} Deck`;

  return {
    name: deckName.trim().slice(0, 75),
    cards: Array.from(selected.values()).map((s) => ({
      cardId: s.card.id,
      quantity: s.qty,
      isMissingSuggestion: s.missing,
      roleLabel: s.role,
    })),
    playGuide: buildDeterministicPlayGuide(deckName, finalEntries, adjustedReq),
    playability,
    engine: "offline_deterministic",
  };
}

interface AiDeckPayload {
  name: string;
  cards: Array<{ cardId: string; quantity: number; roleLabel?: string }>;
  playGuide: DeckPlayGuide;
}

/**
 * 3-Stage Hybrid AI + Rule Engine + Playability Gate:
 * Stage 0: Pre-flight collection readiness check (refuses tiny/unworkable collections).
 * Stage 1: Compact candidate manifest strictly respecting ungraded ownership & format.
 * Stage 2: Gemini structured JSON deck strategist.
 * Stage 3: Deterministic TCG Rule Validator + Playability Evaluator (checks attack energy compatibility
 *          & healthy ratios!) with automatic repair loop and safe offline fallback.
 */
export async function generateHybridDeck(params: {
  pool: CandidatePoolCard[];
  formatRules: FormatRuleConfig;
  req: DeckGenRequest;
  apiKey?: string | null;
  aiTargets?: ResolvedAiTarget[];
  aiUnavailableReason?: string;
}): Promise<GeneratedDeckResult> {
  const { pool, formatRules, req, apiKey, aiTargets, aiUnavailableReason } = params;
  const resolvedTargets: ResolvedAiTarget[] =
    aiTargets && aiTargets.length > 0
      ? aiTargets
      : apiKey
        ? [buildTargetForProvider("gemini", apiKey)]
        : [];

  // Stage 0: Pre-flight check so we never burn AI credits or build junk decks on tiny collections
  const readiness = checkCollectionReadiness({
    pool,
    formatRules,
    ownershipMode: req.ownershipMode,
    maxMissingAllowed: req.maxMissingAllowed,
  });
  if (!readiness.ok) {
    throw new DeckUnviableError(
      readiness.error ?? "Not enough playable cards to build a workable deck.",
      readiness.reasons ?? []
    );
  }

  if (resolvedTargets.length === 0) {
    const offline = buildDeterministicDeck({ pool, formatRules, req });
    return {
      ...offline,
      aiNotice:
        aiUnavailableReason ??
        "Built with the local offline synergy engine (0 AI credits used).",
    };
  }

  const legalPool = pool
    .filter(
      (c) =>
        isCardLegalInFormat(c, formatRules).legal &&
        (req.ownershipMode === "near_complete" ||
          c.ownedUngradedQty > 0 ||
          (isBasicEnergy(c) && req.assumeUnlimitedBasicEnergy))
    )
    .sort((a, b) => scoreCardForGoal(b, req) - scoreCardForGoal(a, req));

  const manifestCards = legalPool.slice(0, 140);
  const byId = new Map(manifestCards.map((c) => [c.id, c]));
  const ownedUngradedByCardId = new Map(
    manifestCards.map((c) => [c.id, c.ownedUngradedQty])
  );
  const ownedUngradedByName = new Map<string, number>();
  for (const c of manifestCards) {
    const k = c.name.trim().toLowerCase();
    ownedUngradedByName.set(k, (ownedUngradedByName.get(k) ?? 0) + c.ownedUngradedQty);
  }

  const compactManifest = manifestCards.map((c) => ({
    id: c.id,
    name: c.name,
    supertype: c.supertype,
    subtypes: c.subtypes,
    types: c.types,
    evolvesFrom: c.evolvesFrom ?? undefined,
    attackCosts: (c.attacks ?? []).map((a) => a.cost),
    tags: c.roleTags ?? [],
    owned:
      isBasicEnergy(c) && req.assumeUnlimitedBasicEnergy
        ? 60
        : c.ownedUngradedQty,
    unusedGem: !c.alreadyUsedInActiveDecks ? true : undefined,
  }));

  const goalDescription =
    req.mode === "surprise_me"
      ? `SURPRISE ME MODE (${req.surpriseStyle ?? "anti_meta"}): Invent a fun, genuinely playable, off-beat or anti-meta 60-card deck using overlooked/unused cards (prefer unusedGem:true) from this collection.`
      : req.mode === "adapt_meta"
        ? `ADAPT META DECK "${req.baseMetaDeckName}": Preserve the core strategy of [${(req.baseMetaCardNames ?? []).slice(0, 25).join(", ")}] while substituting unowned cards with the best owned cards in the manifest.`
        : `CUSTOM STRATEGY GOAL: Type=${req.focusType || "Any"}, Featured Pokemon=${req.focusPokemon || "Any"}, Move/Mechanic=${req.focusMoveOrMechanic || "Any"}, Playstyle=${req.playstyle || "Balanced"}, Extra Notes="${req.freePrompt || ""}".`;

  const systemPrompt = `You are a master Pokemon Trading Card Game deck builder.
STRICT LEGALITY & PLAYABILITY RULES YOU MUST OBEY:
1. Total cards MUST equal EXACTLY 60.
2. ONLY use "id" values present in CANDIDATE_MANIFEST. Never invent card IDs.
3. Max ${formatRules.format === "glc" ? "1 copy" : "4 copies"} per card NAME across all printings (except Basic Energy).
4. Max 1 ACE SPEC and max 1 Radiant Pokemon.
5. EVERY Pokemon included MUST be able to pay its attack Energy costs using Energy cards included in the deck! Never mix Fire/Water attackers with only Grass Energy. Stick to 1–2 Energy types max.
6. Healthy ratio: 10–22 Pokemon (at least 8 Basics), 22–36 Trainers, and 8–18 Energy (NEVER exceed 22 Energy!).
7. ${req.ownershipMode === "owned_only" ? "STRICTLY OWNED ONLY: Never exceed 'owned' quantity for any card." : `NEAR-COMPLETE MODE: Exceed 'owned' by at most ${req.maxMissingAllowed} total missing cards across the entire deck.`}
8. ${formatRules.format === "glc" ? "GLC FORMAT: Single Pokemon type ONLY, singleton, NO Rule Box Pokemon." : `FORMAT: ${formatRules.format.toUpperCase()}.`}
Return ONLY valid JSON:
{
  "name": "Creative Deck Name",
  "cards": [{ "cardId": "exact_id_from_manifest", "quantity": 2, "roleLabel": "Main Attacker" }],
  "playGuide": {
    "winCondition": "1-2 sentence win condition",
    "setupTurns": ["Turn 1 priority...", "Turn 2 priority..."],
    "keyCombos": ["Card A + Card B combo..."],
    "proTips": ["Sequencing tip 1...", "Tip 2..."],
    "watchOuts": ["Weakness or matchup note..."]
  }
}`;

  let lastErrors: string[] = [];
  let totalIn = 0;
  let totalOut = 0;
  let modelUsed = "";

  for (let attempt = 0; attempt < 2; attempt++) {
    const userPrompt =
      attempt === 0
        ? `${goalDescription}\n\nCANDIDATE_MANIFEST:\n${JSON.stringify(compactManifest)}`
        : `${goalDescription}\n\nYour previous draft failed validation/playability with these EXACT issues — FIX EVERY SINGLE ONE:\n- ${lastErrors.join("\n- ")}\n\nCANDIDATE_MANIFEST:\n${JSON.stringify(compactManifest)}`;

    const aiRes = await generateAiJson<AiDeckPayload>(
      systemPrompt,
      userPrompt,
      resolvedTargets,
      { temperature: req.mode === "surprise_me" ? 0.65 : 0.3 }
    );
    totalIn += aiRes.inputTokens;
    totalOut += aiRes.outputTokens;
    modelUsed = `${aiRes.provider}:${aiRes.model}`;

    if (!aiRes.data || !Array.isArray(aiRes.data.cards)) {
      lastErrors = [aiRes.error ?? "Invalid JSON response from AI"];
      continue;
    }

    const merged = new Map<
      string,
      { card: CandidatePoolCard; qty: number; role: string }
    >();
    for (const item of aiRes.data.cards) {
      const card = byId.get(item.cardId);
      const qty = Math.max(0, Math.floor(Number(item.quantity) || 0));
      if (!card || qty <= 0) continue;
      const prev = merged.get(card.id);
      if (prev) prev.qty += qty;
      else merged.set(card.id, { card, qty, role: item.roleLabel ?? "" });
    }

    const entries: DeckEntry[] = Array.from(merged.values()).map((m) => ({
      card: m.card,
      quantity: m.qty,
    }));

    const validation = validateDeck({
      entries,
      formatRules,
      ownershipMode: req.ownershipMode,
      assumeUnlimitedBasicEnergy: req.assumeUnlimitedBasicEnergy,
      ownedUngradedByCardId,
      ownedUngradedByName,
      maxMissingAllowed: req.maxMissingAllowed,
    });

    const playability = evaluateDeckPlayability(entries);
    const playBlockers = playability.issues
      .filter((i) => i.severity === "blocker")
      .map((i) => i.message);

    if (validation.valid && playability.status !== "unplayable") {
      return {
        name: (aiRes.data.name || "Custom Strategy Deck").slice(0, 75),
        cards: Array.from(merged.values()).map((m) => {
          const basicE = isBasicEnergy(m.card);
          const avail =
            basicE && req.assumeUnlimitedBasicEnergy
              ? m.qty
              : ownedUngradedByName.get(m.card.name.trim().toLowerCase()) ?? 0;
          return {
            cardId: m.card.id,
            quantity: m.qty,
            isMissingSuggestion: m.qty > avail,
            roleLabel: m.role,
          };
        }),
        playGuide: aiRes.data.playGuide?.winCondition
          ? aiRes.data.playGuide
          : buildDeterministicPlayGuide(aiRes.data.name || "Deck", entries, req),
        playability,
        engine: "hybrid_ai",
        tokensUsed: { input: totalIn, output: totalOut, model: modelUsed },
      };
    }

    lastErrors = [...validation.errors.map((e) => e.message), ...playBlockers];
  }

  // Deterministic fallback (will ALSO throw DeckUnviableError if collection can't build a playable deck!)
  const fallback = buildDeterministicDeck({ pool, formatRules, req });
  return {
    ...fallback,
    aiNotice:
      "AI draft had rule/energy conflicts — automatically rebuilt with our playability-checked local engine.",
    tokensUsed:
      totalIn > 0
        ? { input: totalIn, output: totalOut, model: modelUsed }
        : undefined,
  };
}
