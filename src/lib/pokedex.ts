import nationalPokedexData from "@/data/national-pokedex.json";

export interface PokedexSpecies {
  dexId: number;
  name: string;
  generation: number;
}

export interface PokedexGenerationInfo {
  gen: number;
  name: string;
  region: string;
  startDex: number;
  endDex: number;
  total: number;
}

export const POKEDEX_GENERATIONS: PokedexGenerationInfo[] = [
  { gen: 1, name: "Gen 1", region: "Kanto", startDex: 1, endDex: 151, total: 151 },
  { gen: 2, name: "Gen 2", region: "Johto", startDex: 152, endDex: 251, total: 100 },
  { gen: 3, name: "Gen 3", region: "Hoenn", startDex: 252, endDex: 386, total: 135 },
  { gen: 4, name: "Gen 4", region: "Sinnoh", startDex: 387, endDex: 493, total: 107 },
  { gen: 5, name: "Gen 5", region: "Unova", startDex: 494, endDex: 649, total: 156 },
  { gen: 6, name: "Gen 6", region: "Kalos", startDex: 650, endDex: 721, total: 72 },
  { gen: 7, name: "Gen 7", region: "Alola", startDex: 722, endDex: 809, total: 88 },
  { gen: 8, name: "Gen 8", region: "Galar & Hisui", startDex: 810, endDex: 905, total: 96 },
  { gen: 9, name: "Gen 9", region: "Paldea", startDex: 906, endDex: 1025, total: 120 },
];

export const NATIONAL_POKEDEX: PokedexSpecies[] =
  nationalPokedexData as PokedexSpecies[];

/**
 * Normalizes a Pokemon species name or TCG card name for accurate boundary-safe matching.
 */
export function normalizeDexText(raw: string): string {
  let s = raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’`]/g, "'")
    .toLowerCase();

  // Handle Nidoran gender symbols & text variants explicitly
  s = s
    .replace(/nidoran\s*♀/g, "nidoran f")
    .replace(/nidoran\s*♂/g, "nidoran m")
    .replace(/nidoran\s*\(female\)/g, "nidoran f")
    .replace(/nidoran\s*\(male\)/g, "nidoran m")
    .replace(/nidoran\s+female\b/g, "nidoran f")
    .replace(/nidoran\s+male\b/g, "nidoran m");

  // Strip owner/trainer possessives (e.g., "Team Rocket's ", "Iono's ", "N's ", "Lt. Surge's ")
  s = s.replace(/\b[a-z0-9 .]+?'s\s+/g, " ");

  // Collapse apostrophe inside words like Farfetch'd / Sirfetch'd -> farfetchd / sirfetchd
  s = s.replace(/([a-z])'([a-z])/g, "$1$2");

  // Replace remaining non-alphanumeric separators with spaces
  s = s.replace(/[^a-z0-9]+/g, " ").trim();

  return s;
}

interface CompiledSpeciesMatcher {
  dexId: number;
  normalized: string;
  regex: RegExp;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Pre-compile matchers sorted longest-name-first so "Porygon-Z", "Porygon2", "Mewtwo",
// "Mime Jr.", "Mr. Mime", and Paradox 2-word names always match before shorter substrings.
const COMPILED_MATCHERS: CompiledSpeciesMatcher[] = NATIONAL_POKEDEX.map((sp) => {
  const normalized = normalizeDexText(sp.name);
  return {
    dexId: sp.dexId,
    normalized,
    regex: new RegExp(`(?<![a-z0-9])${escapeRegExp(normalized)}(?![a-z0-9])`, "g"),
  };
}).sort((a, b) => b.normalized.length - a.normalized.length);

/**
 * Matches a Pokemon TCG card name to one or more National Pokedex numbers (1..1025).
 * Supports Mega/ex/V/VMAX/VSTAR/GX/LV.X, regional forms (Alolan/Galarian/Hisuian/Paldean),
 * Trainer's Pokemon ("Iono's Bellibolt ex"), Paradox Pokemon, Nidoran genders,
 * and Tag Team / LEGEND duo cards (e.g. "Pikachu & Zekrom-GX" -> [25, 644]).
 *
 * Non-Pokemon cards (Trainers & Energy) return [].
 */
export function matchCardNameToDexIds(
  cardName: string,
  supertype?: string | null
): number[] {
  if (supertype && supertype.toLowerCase() !== "pokemon") {
    return [];
  }
  if (!cardName || !cardName.trim()) return [];

  let remaining = normalizeDexText(cardName);
  if (!remaining) return [];

  const matched = new Set<number>();

  for (const m of COMPILED_MATCHERS) {
    if (!remaining.includes(m.normalized)) continue;
    m.regex.lastIndex = 0;
    if (m.regex.test(remaining)) {
      matched.add(m.dexId);
      // Mask out matched span so shorter substrings (e.g. "Mew" inside "Mewtwo") never double-match
      m.regex.lastIndex = 0;
      remaining = remaining.replace(m.regex, " ").replace(/\s+/g, " ").trim();
      if (!remaining) break;
    }
  }

  return Array.from(matched).sort((a, b) => a - b);
}

export function formatDexNumber(dexId: number): string {
  return `#${String(dexId).padStart(4, "0")}`;
}
