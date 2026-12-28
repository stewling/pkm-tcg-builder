export interface SimDeckCard {
  cardId: string;
  name: string;
  supertype: string;
  subtypes: string[];
  evolvesFrom?: string | null;
  roleTags?: string[];
  quantity: number;
}

export interface KeyPrizeRisk {
  cardId: string;
  name: string;
  copies: number;
  allPrizedPct: number;
}

export interface MonteCarloOpeningStats {
  iterations: number;
  deckSize: number;
  basicCount: number;
  supporterCount: number;
  searchTrainerCount: number;
  energyCount: number;
  basicOpeningPct: number;
  mulliganPct: number;
  avgBasicsInHand: number;
  supporterTurn1Pct: number;
  searchTurn1Pct: number;
  energyTurn1Pct: number;
  keyCardPrizeRisk: KeyPrizeRisk[];
}

export function isBasicPokemonSim(c: SimDeckCard): boolean {
  if (c.supertype.toLowerCase() !== "pokemon") return false;
  const subs = c.subtypes.map((s) => s.toLowerCase());
  if (subs.includes("basic")) return true;
  return (
    !c.evolvesFrom &&
    !subs.includes("stage 1") &&
    !subs.includes("stage 2") &&
    !subs.includes("vmax") &&
    !subs.includes("vstar") &&
    !subs.includes("mega")
  );
}

export function isSupporterSim(c: SimDeckCard): boolean {
  if (c.supertype.toLowerCase() !== "trainer") return false;
  return c.subtypes.some((s) => s.toLowerCase() === "supporter");
}

export function isSearchCardSim(c: SimDeckCard): boolean {
  if (c.supertype.toLowerCase() !== "trainer") return false;
  if ((c.roleTags ?? []).includes("search")) return true;
  return /\b(nest ball|ultra ball|poffin|level ball|quick ball|great ball|heavy ball|feather ball|master ball|vip pass|capturing aroma|artazon|call for family|earthen vessel|techno radar|bug catching set)\b/i.test(
    c.name
  );
}

export function isEnergySim(c: SimDeckCard): boolean {
  return c.supertype.toLowerCase() === "energy";
}

/**
 * Deterministic Fisher-Yates partial shuffle (only needs first k elements for speed).
 */
function partialShuffle<T>(arr: T[], k: number): void {
  const n = arr.length;
  const limit = Math.min(k, n);
  for (let i = 0; i < limit; i++) {
    const j = i + Math.floor(Math.random() * (n - i));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
}

export function runOpeningHandMonteCarlo(
  cards: SimDeckCard[],
  iterations = 1000
): MonteCarloOpeningStats {
  const flat: number[] = [];
  const isBasicArr: boolean[] = [];
  const isSuppArr: boolean[] = [];
  const isSearchArr: boolean[] = [];
  const isEnergyArr: boolean[] = [];

  let basicCount = 0;
  let supporterCount = 0;
  let searchTrainerCount = 0;
  let energyCount = 0;

  cards.forEach((c, idx) => {
    const basic = isBasicPokemonSim(c);
    const supp = isSupporterSim(c);
    const search = isSearchCardSim(c);
    const energy = isEnergySim(c);

    isBasicArr.push(basic);
    isSuppArr.push(supp);
    isSearchArr.push(search);
    isEnergyArr.push(energy);

    if (basic) basicCount += c.quantity;
    if (supp) supporterCount += c.quantity;
    if (search) searchTrainerCount += c.quantity;
    if (energy) energyCount += c.quantity;

    for (let q = 0; q < c.quantity; q++) flat.push(idx);
  });

  const deckSize = flat.length;
  if (deckSize < 7 || iterations <= 0) {
    return {
      iterations: 0,
      deckSize,
      basicCount,
      supporterCount,
      searchTrainerCount,
      energyCount,
      basicOpeningPct: 0,
      mulliganPct: 100,
      avgBasicsInHand: 0,
      supporterTurn1Pct: 0,
      searchTurn1Pct: 0,
      energyTurn1Pct: 0,
      keyCardPrizeRisk: [],
    };
  }

  // Track prize risk for low-copy (1–2 count) non-Basic-Energy cards
  const trackedIndices: number[] = [];
  cards.forEach((c, idx) => {
    if (
      c.quantity >= 1 &&
      c.quantity <= 2 &&
      !isEnergySim(c)
    ) {
      trackedIndices.push(idx);
    }
  });
  const trackedSet = new Set(trackedIndices);
  const allPrizedHits = new Map<number, number>();
  for (const idx of trackedIndices) allPrizedHits.set(idx, 0);

  let basicHands = 0;
  let totalBasicsDrawn = 0;
  let suppTurn1 = 0;
  let searchTurn1 = 0;
  let energyTurn1 = 0;

  const drawCount = Math.min(deckSize, 14); // 7 opening + 6 prizes + 1 Turn-1 draw
  const working = [...flat];

  for (let run = 0; run < iterations; run++) {
    partialShuffle(working, drawCount);

    let basicsIn7 = 0;
    let hasSupp = false;
    let hasSearch = false;
    let hasEnergy = false;

    for (let i = 0; i < 7; i++) {
      const idx = working[i];
      if (isBasicArr[idx]) basicsIn7++;
      if (isSuppArr[idx]) hasSupp = true;
      if (isSearchArr[idx]) hasSearch = true;
      if (isEnergyArr[idx]) hasEnergy = true;
    }

    // Turn-1 draw (card #14 after 6 prizes are set, or index 13)
    if (drawCount >= 14) {
      const t1 = working[13];
      if (isSuppArr[t1]) hasSupp = true;
      if (isSearchArr[t1]) hasSearch = true;
      if (isEnergyArr[t1]) hasEnergy = true;
    }

    if (basicsIn7 > 0) basicHands++;
    totalBasicsDrawn += basicsIn7;
    if (hasSupp) suppTurn1++;
    if (hasSearch) searchTurn1++;
    if (hasEnergy) energyTurn1++;

    // Count prized copies among indices 7..12
    if (drawCount >= 13 && trackedIndices.length > 0) {
      const prizeCounts = new Map<number, number>();
      for (let p = 7; p < 13; p++) {
        const idx = working[p];
        if (trackedSet.has(idx)) {
          prizeCounts.set(idx, (prizeCounts.get(idx) ?? 0) + 1);
        }
      }
      for (const [idx, count] of prizeCounts.entries()) {
        if (count >= cards[idx].quantity) {
          allPrizedHits.set(idx, (allPrizedHits.get(idx) ?? 0) + 1);
        }
      }
    }
  }

  const pct = (hits: number) => Math.round((hits / iterations) * 1000) / 10;

  const keyCardPrizeRisk: KeyPrizeRisk[] = trackedIndices
    .map((idx) => ({
      cardId: cards[idx].cardId,
      name: cards[idx].name,
      copies: cards[idx].quantity,
      allPrizedPct: pct(allPrizedHits.get(idx) ?? 0),
    }))
    .filter((r) => r.allPrizedPct > 0)
    .sort((a, b) => b.allPrizedPct - a.allPrizedPct || a.copies - b.copies)
    .slice(0, 5);

  const basicOpeningPct = pct(basicHands);

  return {
    iterations,
    deckSize,
    basicCount,
    supporterCount,
    searchTrainerCount,
    energyCount,
    basicOpeningPct,
    mulliganPct: Math.round((100 - basicOpeningPct) * 10) / 10,
    avgBasicsInHand: Math.round((totalBasicsDrawn / iterations) * 100) / 100,
    supporterTurn1Pct: pct(suppTurn1),
    searchTurn1Pct: pct(searchTurn1),
    energyTurn1Pct: pct(energyTurn1),
    keyCardPrizeRisk,
  };
}
