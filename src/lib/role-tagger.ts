import type { CardAbility, CardAttack } from "@/db/schema";

export interface TaggableCard {
  name: string;
  supertype: string;
  subtypes?: string[];
  abilities?: CardAbility[];
  attacks?: CardAttack[];
  rulesText?: string | null;
}

const RULE_BOX_SUBTYPES = new Set([
  "ex",
  "EX",
  "GX",
  "V",
  "VMAX",
  "VSTAR",
  "V-UNION",
  "Radiant",
  "ACE SPEC",
  "Prism Star",
  "Tag Team",
  "BREAK",
  "MEGA",
  "LEGEND",
  "lv.X",
  "Prime",
  "Star",
]);

export function hasRuleBox(card: Pick<TaggableCard, "name" | "subtypes" | "rulesText">): boolean {
  const subs = card.subtypes ?? [];
  if (subs.some((s) => RULE_BOX_SUBTYPES.has(s))) return true;
  if (/\b(ex|EX|GX|VMAX|VSTAR|V)\b$/.test(card.name.trim())) return true;
  if (card.name.startsWith("Radiant ")) return true;
  if (card.rulesText && /Rule Box|2 Prize cards|3 Prize cards/i.test(card.rulesText)) {
    return true;
  }
  return false;
}

export function isAceSpec(card: Pick<TaggableCard, "subtypes" | "rulesText">): boolean {
  const subs = (card.subtypes ?? []).map((s) => s.toLowerCase());
  if (subs.includes("ace spec")) return true;
  return Boolean(card.rulesText && /ACE SPEC/i.test(card.rulesText));
}

export function isRadiant(card: Pick<TaggableCard, "name" | "subtypes">): boolean {
  const subs = (card.subtypes ?? []).map((s) => s.toLowerCase());
  return subs.includes("radiant") || card.name.startsWith("Radiant ");
}

export function isBasicEnergy(card: Pick<TaggableCard, "name" | "supertype" | "subtypes">): boolean {
  if (card.supertype.toLowerCase() !== "energy") return false;
  const subs = (card.subtypes ?? []).map((s) => s.toLowerCase());
  if (subs.includes("basic")) return true;
  return /^Basic\s+\w+\s+Energy$/i.test(card.name) ||
    /^(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy)\s+Energy$/i.test(
      card.name.trim()
    );
}

/**
 * Deterministically inspects card subtypes, attacks, abilities, and rules text
 * to assign structured mechanical & synergy tags used by the AI and offline deck builders.
 */
export function computeRoleTags(card: TaggableCard): string[] {
  const tags = new Set<string>();
  const subs = (card.subtypes ?? []).map((s) => s.toLowerCase());
  const supertype = card.supertype.toLowerCase();

  const textCorpus = [
    card.name,
    card.rulesText ?? "",
    ...(card.abilities ?? []).map((a) => `${a.name} ${a.effect}`),
    ...(card.attacks ?? []).map((a) => `${a.name} ${a.effect}`),
  ]
    .join(" ")
    .toLowerCase();

  if (hasRuleBox(card)) tags.add("rule_box");
  if (isAceSpec(card)) tags.add("ace_spec");
  if (isRadiant(card)) tags.add("radiant");

  if (supertype === "energy") {
    if (isBasicEnergy(card)) {
      tags.add("basic_energy");
    } else {
      tags.add("special_energy");
    }
  }

  if (supertype === "pokemon") {
    if (!hasRuleBox(card)) tags.add("single_prize_attacker");
    if (subs.includes("basic")) tags.add("basic_pokemon");
    if (subs.includes("stage 1")) tags.add("stage_1");
    if (subs.includes("stage 2")) tags.add("stage_2");
    if ((card.abilities ?? []).length > 0) tags.add("has_ability");
  }

  if (supertype === "trainer") {
    if (subs.includes("supporter")) tags.add("supporter");
    if (subs.includes("item")) tags.add("item");
    if (subs.includes("pokémon tool") || subs.includes("pokemon tool") || subs.includes("tool")) {
      tags.add("tool");
    }
    if (subs.includes("stadium")) tags.add("stadium");
  }

  // Draw & consistency
  if (/draw \d+ cards|draws? a card|draw cards equal|shuffle.*hand.*draw|discard your hand.*draw|draw cards until you have/.test(textCorpus)) {
    tags.add(supertype === "trainer" && subs.includes("supporter") ? "draw_supporter" : "draw_engine");
  }

  // Pokemon search
  if (/search your deck for.*(pok[eé]mon|basic pok[eé]mon|evolution)/.test(textCorpus)) {
    tags.add("pokemon_search");
  }

  // Energy search & acceleration
  if (/search your deck for.*energy/.test(textCorpus)) {
    tags.add("energy_search");
  }
  if (
    /attach.*energy.*from your (deck|discard pile|hand)|search your deck for.*energy.*attach|attach.*(energy|them).*to your pok[eé]mon/.test(
      textCorpus
    )
  ) {
    tags.add("energy_accel");
  }

  // Evolution shortcut (Rare Candy, Technical Machine: Evolution, etc.)
  if (/stage 2.*onto.*basic|rare candy|search your deck for a card that evolves/.test(textCorpus)) {
    tags.add("evo_shortcut");
  }

  // Gust / Bench manipulation
  if (/switch.*opponent'?s.*benched pok[eé]mon.*active/.test(textCorpus)) {
    tags.add("gust");
  }

  // Switching / Mobility
  if (/switch your active pok[eé]mon|retreat cost.*is.*less|no retreat cost/.test(textCorpus)) {
    tags.add("switch");
  }

  // Recovery
  if (/put.*from your discard pile into your (hand|deck)/.test(textCorpus)) {
    tags.add("recovery");
  }

  // Hand disruption / Control
  if (/(opponent|each player).*shuffles? their hand|opponent reveals their hand|opponent discards/.test(textCorpus)) {
    tags.add("hand_disruption");
  }

  // Spread & Bench snipe
  if (/damage counter.*opponent'?s.*(pok[eé]mon|benched)|to each of your opponent'?s/.test(textCorpus)) {
    tags.add("spread_damage");
  }
  if (/damage to 1 of your opponent'?s benched/.test(textCorpus)) {
    tags.add("bench_snipe");
  }

  // Special Conditions
  if (/poisoned/.test(textCorpus)) tags.add("status_poison");
  if (/burned/.test(textCorpus)) tags.add("status_burn");
  if (/asleep|paralyzed|confused/.test(textCorpus)) tags.add("status_control");

  // Healing & Tanking
  if (/heal \d+ damage|takes \d+ less damage|prevent all damage/.test(textCorpus)) {
    tags.add("heal_tank");
  }

  // Mill / Stall / Lock
  if (/discard the top \d+ cards of your opponent'?s deck|can'?t retreat|can'?t play any item|can'?t use abilities/.test(textCorpus)) {
    tags.add("mill_control");
  }

  return Array.from(tags).sort();
}
