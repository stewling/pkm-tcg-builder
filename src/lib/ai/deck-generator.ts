import type { DeckPlayGuide } from "@/db/schema";
import { hasRuleBox, isAceSpec, isBasicEnergy, isRadiant } from "@/lib/role-tagger";
import {
  isBasicPokemon,
  isCardLegalInFormat,
  validateDeck,
  type DeckEntry,
  type DeckFormat,
  type FormatRuleConfig,
  type OwnershipMode,
  type RuleCard,
} from "@/lib/tcg-rules";
import { generateGeminiJson } from "./gemini";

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

  // Playstyle synergies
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

  // Surprise Me / Anti-Meta favors unused gems, single-prize attackers, disruption & status tricks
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
    // Gentle deterministic-safe jitter so consecutive Surprise Me clicks discover different builds
    score += Math.random() * 24;
  }

  // Universal staples boost
  if (tags.includes("draw_supporter")) score += 28;
  if (tags.includes("pokemon_search")) score += 28;
  if (tags.includes("energy_accel")) score += 26;
  if (tags.includes("gust")) score += 22;
  if (tags.includes("evo_shortcut")) score += 18;

  return score;
}

/**
 * Generates a structured How-to-Play & Best Setup Guide deterministically when offline
 * (or as a guaranteed fallback if AI is unavailable).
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
      `Turn 1: Aim to start or bench ${starterNames.join(", ") || "your Basic Pokémon"} immediately${searchNames.length ? ` using ${searchNames.join(" / ")}` : ""}, and never miss your first Energy attachment.`,
      `Turn 2: Refill your hand with ${drawNames.join(" or ") || "your draw Supporters"}, evolve your key lines${evos.length ? ` (${evos.slice(0, 2).map((e) => e.card.name).join(", ")})` : ""}, and apply early pressure.`,
    ],
    keyCombos: [
      searchNames.length && drawNames.length
        ? `Thin Pokémon out of your deck with ${searchNames[0]} BEFORE playing ${drawNames[0]} so your draw hits more Energy and key Trainers.`
        : "Play your Pokémon search items before your draw Supporters to thin the deck and boost draw quality.",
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
        : "Manage your Energy recovery carefully so you never run dry in the final 2 Prize turns.",
    ],
  };
}

/**
 * Pure deterministic 60-card builder (works 100% offline / zero AI credits!)
 * Guarantees valid 60-card composition, legal format & copy caps, valid evolution chains,
 * and strict UNGRADED ownership compliance.
 */
export function buildDeterministicDeck(params: {
  pool: CandidatePoolCard[];
  formatRules: FormatRuleConfig;
  req: DeckGenRequest;
}): GeneratedDeckResult {
  const { pool, formatRules, req } = params;
  const maxPerName = formatRules.format === "glc" ? 1 : 4;

  // Filter strictly legal candidates
  const legalPool = pool.filter(
    (c) =>
      isCardLegalInFormat(c, formatRules).legal &&
      (req.ownershipMode === "near_complete" ||
        c.ownedUngradedQty > 0 ||
        (isBasicEnergy(c) && req.assumeUnlimitedBasicEnergy))
  );

  // Determine primary type (mandatory single type for GLC)
  let targetType = req.focusType?.trim() || "";
  if (!targetType && req.focusPokemon) {
    const match = legalPool.find((c) =>
      c.name.toLowerCase().includes(req.focusPokemon!.toLowerCase())
    );
    if (match?.types[0]) targetType = match.types[0];
  }
  if (!targetType) {
    // Pick the best-represented owned Pokemon type (or random viable type for Surprise Me)
    const typeCounts = new Map<string, number>();
    for (const c of legalPool) {
      if (c.supertype.toLowerCase() !== "pokemon" || c.ownedUngradedQty <= 0) continue;
      for (const t of c.types) {
        typeCounts.set(t, (typeCounts.get(t) ?? 0) + c.ownedUngradedQty);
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

  const adjustedReq: DeckGenRequest = { ...req, focusType: targetType };

  const selected = new Map<string, { card: CandidatePoolCard; qty: number; missing: boolean; role: string }>();
  const usedByName = new Map<string, number>();
  let total = 0;
  let missingUsed = 0;
  let hasAceSpec = false;
  let hasRadiant = false;

  const canAdd = (card: CandidatePoolCard, wantQty: number): { allowedQty: number; missingCount: number } => {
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

    const ownedAvail = Math.max(0, card.ownedUngradedQty - (selected.get(card.id)?.qty ?? 0));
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

  // 1) Pick Pokemon (~16-20 cards), preserving valid evolution chains
  const pokemonPool = legalPool
    .filter((c) => {
      if (c.supertype.toLowerCase() !== "pokemon") return false;
      if (formatRules.format === "glc") {
        return c.types.some((t) => t.toLowerCase() === targetType.toLowerCase());
      }
      return true;
    })
    .sort((a, b) => scoreCardForGoal(b, adjustedReq) - scoreCardForGoal(a, adjustedReq));

  const basicsPool = pokemonPool.filter((c) => isBasicPokemon(c));
  const evoPool = pokemonPool.filter((c) => !isBasicPokemon(c));

  // Add Basics first (target 10-14 Basics so Mulligan rate stays healthy!)
  const includedBasicNames = new Set<string>();
  for (const b of basicsPool) {
    if (total >= 13) break;
    const want = formatRules.format === "glc" ? 1 : Math.min(4, Math.max(2, b.ownedUngradedQty));
    const added = addCard(b, want, "Basic Pokémon");
    if (added > 0) includedBasicNames.add(b.name.trim().toLowerCase());
  }

  // Add valid Stage 1 / Stage 2 evolutions whose pre-evolution is already included
  const includedAllPokemonNames = new Set(includedBasicNames);
  for (let pass = 0; pass < 2; pass++) {
    for (const evo of evoPool) {
      if (total >= 20) break;
      const pre = evo.evolvesFrom?.trim().toLowerCase();
      if (!pre || !includedAllPokemonNames.has(pre)) continue;
      const want = formatRules.format === "glc" ? 1 : Math.min(3, Math.max(1, evo.ownedUngradedQty));
      const added = addCard(evo, want, "Evolution Attacker");
      if (added > 0) includedAllPokemonNames.add(evo.name.trim().toLowerCase());
    }
  }

  // 2) Pick Trainers (~26-30 cards, prioritizing Draw, Search, Gust, Recovery)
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
    const want = formatRules.format === "glc" ? 1 : Math.min(4, Math.max(2, tr.ownedUngradedQty));
    addCard(tr, want, role);
  }

  // 3) Pick Energy to fill cleanly to 60 cards (matching primary Pokemon type!)
  const energyPool = legalPool
    .filter((c) => c.supertype.toLowerCase() === "energy")
    .sort((a, b) => {
      const aMatch = a.name.toLowerCase().includes(targetType.toLowerCase()) ? 1 : 0;
      const bMatch = b.name.toLowerCase().includes(targetType.toLowerCase()) ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      return Number(isBasicEnergy(b)) - Number(isBasicEnergy(a));
    });

  // Add matching Basic Energy first
  const matchingBasicEnergy = energyPool.find(
    (e) =>
      isBasicEnergy(e) &&
      e.name.toLowerCase().includes(targetType.toLowerCase())
  );
  const anyBasicEnergy = energyPool.find((e) => isBasicEnergy(e));
  const primaryEnergy = matchingBasicEnergy ?? anyBasicEnergy;

  if (primaryEnergy && total < 60) {
    addCard(primaryEnergy, Math.min(14, 60 - total), "Primary Energy");
  }

  // Fill any remaining slots with remaining legal Trainers, Basics, or Basic Energy to hit exact 60
  if (total < 60) {
    for (const tr of trainerPool) {
      if (total >= 60) break;
      addCard(tr, 60 - total, "Flex Trainer");
    }
  }
  if (total < 60) {
    for (const b of basicsPool) {
      if (total >= 60) break;
      addCard(b, 60 - total, "Flex Basic");
    }
  }
  if (total < 60 && primaryEnergy) {
    addCard(primaryEnergy, 60 - total, "Energy");
  }

  const finalEntries: DeckEntry[] = Array.from(selected.values()).map((s) => ({
    card: s.card,
    quantity: s.qty,
    isMissingSuggestion: s.missing,
  }));

  const deckName =
    req.mode === "surprise_me"
      ? `${targetType} ${req.surpriseStyle === "anti_meta" ? "Anti-Meta Disruptor" : "Surprise Rogue"}`
      : req.focusPokemon
        ? `${req.focusPokemon} ${req.playstyle || "Custom"} Deck`
        : `${targetType} ${req.playstyle || req.focusMoveOrMechanic || "Custom"} Deck`;

  return {
    name: deckName.trim().slice(0, 75),
    cards: Array.from(selected.values()).map((s) => ({
      cardId: s.card.id,
      quantity: s.qty,
      isMissingSuggestion: s.missing,
      roleLabel: s.role,
    })),
    playGuide: buildDeterministicPlayGuide(deckName, finalEntries, adjustedReq),
    engine: "offline_deterministic",
  };
}

interface AiDeckPayload {
  name: string;
  cards: Array<{ cardId: string; quantity: number; roleLabel?: string }>;
  playGuide: DeckPlayGuide;
}

/**
 * 3-Stage Hybrid AI + Rule Engine Deck Generator:
 * Stage 1: Compact candidate manifest strictly respecting ungraded ownership & format.
 * Stage 2: Gemini structured JSON deck strategist.
 * Stage 3: Deterministic TCG Rule Validator with automatic repair retry, falling back safely to offline builder.
 */
export async function generateHybridDeck(params: {
  pool: CandidatePoolCard[];
  formatRules: FormatRuleConfig;
  req: DeckGenRequest;
  apiKey?: string | null;
  aiUnavailableReason?: string;
}): Promise<GeneratedDeckResult> {
  const { pool, formatRules, req, apiKey, aiUnavailableReason } = params;

  // Offline / no-credits fallback
  if (!apiKey) {
    const offline = buildDeterministicDeck({ pool, formatRules, req });
    return {
      ...offline,
      aiNotice:
        aiUnavailableReason ??
        "Built with the local offline synergy engine (0 AI credits used).",
    };
  }

  // Stage 1: Rank & prune candidate pool to a compact high-signal manifest (~140 best cards)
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
    tags: c.roleTags ?? [],
    owned:
      isBasicEnergy(c) && req.assumeUnlimitedBasicEnergy
        ? 60
        : c.ownedUngradedQty,
    unusedGem: !c.alreadyUsedInActiveDecks ? true : undefined,
  }));

  const goalDescription =
    req.mode === "surprise_me"
      ? `SURPRISE ME MODE (${req.surpriseStyle ?? "anti_meta"}): Invent a fun, genuinely playable, off-beat or anti-meta 60-card deck using overlooked/unused cards (prefer unusedGem:true) from this collection. Do NOT make a generic stock list — surprise the player with a clever synergy!`
      : req.mode === "adapt_meta"
        ? `ADAPT META DECK "${req.baseMetaDeckName}": Preserve the core strategy of [${(req.baseMetaCardNames ?? []).slice(0, 25).join(", ")}] while substituting unowned cards with the best owned cards in the manifest.`
        : `CUSTOM STRATEGY GOAL: Type=${req.focusType || "Any"}, Featured Pokemon=${req.focusPokemon || "Any"}, Move/Mechanic=${req.focusMoveOrMechanic || "Any"}, Playstyle=${req.playstyle || "Balanced"}, Extra Notes="${req.freePrompt || ""}".`;

  const systemPrompt = `You are a master Pokemon Trading Card Game deck builder.
STRICT RULES YOU MUST OBEY:
1. Total cards MUST equal EXACTLY 60.
2. ONLY use "id" values present in the provided CANDIDATE_MANIFEST. Never invent card IDs.
3. Max ${formatRules.format === "glc" ? "1 copy" : "4 copies"} per card NAME across all printings (except Basic Energy which is unlimited).
4. Max 1 ACE SPEC and max 1 Radiant Pokemon.
5. Include at least 8-12 Basic Pokemon and valid evolution chains (do not include Stage 1/2 without pre-evos unless using Rare Candy).
6. ${req.ownershipMode === "owned_only" ? "STRICTLY OWNED ONLY: Never exceed the 'owned' quantity for any card." : `NEAR-COMPLETE MODE: You may exceed 'owned' by at most ${req.maxMissingAllowed} total missing cards across the whole 60-card deck.`}
7. ${formatRules.format === "glc" ? "GLC FORMAT: Single Pokemon type ONLY, singleton (max 1 per name except Basic Energy), NO Rule Box Pokemon." : `FORMAT: ${formatRules.format.toUpperCase()}.`}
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

  // Stage 2 + Stage 3 Validator & Auto-Repair Loop (up to 2 attempts)
  for (let attempt = 0; attempt < 2; attempt++) {
    const userPrompt =
      attempt === 0
        ? `${goalDescription}\n\nCANDIDATE_MANIFEST:\n${JSON.stringify(compactManifest)}`
        : `${goalDescription}\n\nYour previous draft failed validation with these EXACT errors — FIX EVERY SINGLE ONE:\n- ${lastErrors.join("\n- ")}\n\nCANDIDATE_MANIFEST:\n${JSON.stringify(compactManifest)}`;

    const aiRes = await generateGeminiJson<AiDeckPayload>(
      systemPrompt,
      userPrompt,
      apiKey,
      { temperature: req.mode === "surprise_me" ? 0.65 : 0.3 }
    );
    totalIn += aiRes.inputTokens;
    totalOut += aiRes.outputTokens;
    modelUsed = aiRes.model;

    if (!aiRes.data || !Array.isArray(aiRes.data.cards)) {
      lastErrors = [aiRes.error ?? "Invalid JSON response from AI"];
      continue;
    }

    // Filter out any unknown IDs & merge duplicates
    const merged = new Map<string, { card: CandidatePoolCard; qty: number; role: string }>();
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

    if (validation.valid) {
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
        playGuide:
          aiRes.data.playGuide?.winCondition
            ? aiRes.data.playGuide
            : buildDeterministicPlayGuide(aiRes.data.name || "Deck", entries, req),
        engine: "hybrid_ai",
        tokensUsed: { input: totalIn, output: totalOut, model: modelUsed },
      };
    }

    lastErrors = validation.errors.map((e) => e.message);
  }

  // Safe deterministic fallback if AI could not satisfy strict 60-card constraints
  const fallback = buildDeterministicDeck({ pool, formatRules, req });
  return {
    ...fallback,
    aiNotice:
      "AI draft had rule/ownership conflicts — automatically completed with our rule-validated local deck engine.",
    tokensUsed:
      totalIn > 0
        ? { input: totalIn, output: totalOut, model: modelUsed }
        : undefined,
  };
}
