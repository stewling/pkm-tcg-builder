import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  cardFingerprints,
  cards,
  cardSets,
  type CardAbility,
  type CardAttack,
  type CardWeakness,
} from "@/db/schema";
import { env } from "@/lib/env";
import { computeRoleTags } from "@/lib/role-tagger";
import {
  downloadAndCacheImage,
  getCardThumbRelativePath,
  getSetAssetRelativePath,
} from "@/lib/media-cache";
import { computeVisualFingerprint } from "@/lib/scanner/fingerprint";

const TCGDEX_BASE = "https://api.tcgdex.net/v2/en";

interface TcgdexSetBrief {
  id: string;
  name: string;
  logo?: string;
  symbol?: string;
  cardCount?: { official?: number; total?: number };
}

interface TcgdexSetDetail extends TcgdexSetBrief {
  releaseDate?: string;
  serie?: { id: string; name: string };
  tcgOnline?: string;
  cards?: Array<{
    id: string;
    localId: string;
    name: string;
    image?: string;
  }>;
}

interface TcgdexCardDetail {
  id: string;
  localId: string;
  name: string;
  image?: string;
  category?: string; // Pokemon | Trainer | Energy
  stage?: string;
  suffix?: string;
  trainerType?: string;
  energyType?: string;
  hp?: number;
  types?: string[];
  evolveFrom?: string;
  abilities?: Array<{ name?: string; type?: string; effect?: string }>;
  attacks?: Array<{
    name?: string;
    cost?: string[];
    damage?: string | number;
    effect?: string;
  }>;
  weaknesses?: Array<{ type?: string; value?: string }>;
  resistances?: Array<{ type?: string; value?: string }>;
  retreat?: number;
  regulationMark?: string;
  legal?: { standard?: boolean; expanded?: boolean };
  rarity?: string;
  variants?: {
    normal?: boolean;
    reverse?: boolean;
    holo?: boolean;
    firstEdition?: boolean;
    wPromo?: boolean;
  };
  effect?: string;
  description?: string;
}

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "PKM-TCG-Builder/1.0" },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function normalizeSupertype(category?: string): string {
  const c = (category ?? "").toLowerCase();
  if (c.includes("trainer")) return "Trainer";
  if (c.includes("energy")) return "Energy";
  return "Pokemon";
}

function buildSubtypes(card: TcgdexCardDetail): string[] {
  const subs = new Set<string>();
  if (card.stage) subs.add(card.stage);
  if (card.suffix) subs.add(card.suffix);
  if (card.trainerType) subs.add(card.trainerType);
  if (card.energyType) subs.add(card.energyType);
  if (/\bex\b$/.test(card.name)) subs.add("ex");
  if (/\bVMAX\b$/.test(card.name)) subs.add("VMAX");
  if (/\bVSTAR\b$/.test(card.name)) subs.add("VSTAR");
  if (/\bV\b$/.test(card.name)) subs.add("V");
  if (/\bGX\b$/.test(card.name)) subs.add("GX");
  if (card.name.startsWith("Radiant ")) subs.add("Radiant");
  return Array.from(subs);
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const current = items[idx++];
      await fn(current);
    }
  });
  await Promise.all(workers);
}

export interface CatalogSyncStats {
  newSetsCount: number;
  newCardsCount: number;
  fingerprintsIndexed: number;
}

/**
 * Incrementally syncs the full UK/English TCGdex catalog into PostgreSQL,
 * caches card thumbnails & set logos locally, computes mechanical role tags,
 * and builds local visual fingerprints for Tier 1 offline scanning.
 */
export async function syncUkCatalog(options?: {
  maxNewSets?: number;
  maxFingerprintsPerRun?: number;
}): Promise<CatalogSyncStats> {
  const stats: CatalogSyncStats = {
    newSetsCount: 0,
    newCardsCount: 0,
    fingerprintsIndexed: 0,
  };

  const allSets = await fetchJson<TcgdexSetBrief[]>(`${TCGDEX_BASE}/sets`);
  if (!allSets || allSets.length === 0) {
    console.warn("[sync:catalog] Upstream TCGdex unreachable; keeping local cache intact.");
    return stats;
  }

  const existingSetRows = await db
    .select({ id: cardSets.id, totalCount: cardSets.totalCount })
    .from(cardSets);
  const existingSets = new Map(existingSetRows.map((s) => [s.id, s.totalCount]));

  const existingCardRows = await db.select({ id: cards.id }).from(cards);
  const existingCardIds = new Set(existingCardRows.map((c) => c.id));

  // Sync newest UK sets first so modern cards & Meta decks appear within seconds on first boot
  const orderedSets = [...allSets].reverse();
  const targetSets = options?.maxNewSets
    ? orderedSets.slice(0, options.maxNewSets)
    : orderedSets;

  let processedSets = 0;
  for (const brief of targetSets) {
    processedSets += 1;
    const knownTotal = existingSets.get(brief.id);
    const remoteTotal = brief.cardCount?.total ?? 0;

    // Skip already-synced sets with unchanged card counts for fast weekly incremental runs
    if (knownTotal !== undefined && knownTotal >= remoteTotal && remoteTotal > 0) {
      continue;
    }

    const detail = await fetchJson<TcgdexSetDetail>(
      `${TCGDEX_BASE}/sets/${encodeURIComponent(brief.id)}`
    );
    if (!detail) continue;

    // Skip digital-only Pokemon TCG Pocket mobile sets (not physical UK paper TCG sets)
    if (detail.serie?.id === "tcgp") {
      continue;
    }

    const logoRemote = detail.logo ? `${detail.logo}.webp` : "";
    const symbolRemote = detail.symbol ? `${detail.symbol}.webp` : "";

    let localLogoPath = "";
    let localSymbolPath = "";
    if (env.cacheCardImages) {
      if (logoRemote) {
        const rel = getSetAssetRelativePath(detail.id, "logo");
        const res = await downloadAndCacheImage(logoRemote, rel, { width: 240 });
        if (res.saved) localLogoPath = rel;
      }
      if (symbolRemote) {
        const rel = getSetAssetRelativePath(detail.id, "symbol");
        const res = await downloadAndCacheImage(symbolRemote, rel, { width: 80 });
        if (res.saved) localSymbolPath = rel;
      }
    }

    await db
      .insert(cardSets)
      .values({
        id: detail.id,
        name: detail.name,
        series: detail.serie?.name ?? "",
        releaseDate: detail.releaseDate ?? "",
        officialCount: detail.cardCount?.official ?? 0,
        totalCount: detail.cardCount?.total ?? detail.cards?.length ?? 0,
        logoUrl: logoRemote,
        symbolUrl: symbolRemote,
        localLogoPath,
        localSymbolPath,
        ptcgoCode: detail.tcgOnline ?? "",
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: cardSets.id,
        set: {
          name: detail.name,
          series: detail.serie?.name ?? "",
          releaseDate: detail.releaseDate ?? "",
          officialCount: detail.cardCount?.official ?? 0,
          totalCount: detail.cardCount?.total ?? detail.cards?.length ?? 0,
          logoUrl: logoRemote,
          symbolUrl: symbolRemote,
          localLogoPath: localLogoPath || sql`${cardSets.localLogoPath}`,
          localSymbolPath: localSymbolPath || sql`${cardSets.localSymbolPath}`,
          ptcgoCode: detail.tcgOnline ?? "",
          updatedAt: new Date(),
        },
      });

    if (knownTotal === undefined) stats.newSetsCount += 1;

    const newCardsInSet = (detail.cards ?? []).filter(
      (c) => !existingCardIds.has(c.id)
    );

    await runWithConcurrency(newCardsInSet, 6, async (cardBrief) => {
      const cardDetail = await fetchJson<TcgdexCardDetail>(
        `${TCGDEX_BASE}/cards/${encodeURIComponent(cardBrief.id)}`
      );
      if (!cardDetail) return;

      const supertype = normalizeSupertype(cardDetail.category);
      const subtypes = buildSubtypes(cardDetail);
      const abilities: CardAbility[] = (cardDetail.abilities ?? []).map((a) => ({
        name: a.name ?? "",
        type: a.type ?? "Ability",
        effect: a.effect ?? "",
      }));
      const attacks: CardAttack[] = (cardDetail.attacks ?? []).map((a) => ({
        name: a.name ?? "",
        cost: a.cost ?? [],
        damage: a.damage !== undefined ? String(a.damage) : "",
        effect: a.effect ?? "",
      }));
      const weaknesses: CardWeakness[] = (cardDetail.weaknesses ?? []).map((w) => ({
        type: w.type ?? "",
        value: w.value ?? "",
      }));
      const resistances: CardWeakness[] = (cardDetail.resistances ?? []).map((r) => ({
        type: r.type ?? "",
        value: r.value ?? "",
      }));

      const rulesText = [cardDetail.effect, cardDetail.description]
        .filter(Boolean)
        .join("\n");

      const roleTags = computeRoleTags({
        name: cardDetail.name,
        supertype,
        subtypes,
        abilities,
        attacks,
        rulesText,
      });

      const imageSmall = cardDetail.image ? `${cardDetail.image}/low.webp` : "";
      const imageLarge = cardDetail.image ? `${cardDetail.image}/high.webp` : "";

      // Always download thumbnail & compute visual fingerprint when artwork URL exists
      let localThumbPath = "";
      let thumbBuffer: Buffer | null = null;
      if (imageSmall) {
        const rel = getCardThumbRelativePath(detail.id, cardDetail.id);
        let dl = await downloadAndCacheImage(imageSmall, rel, {
          width: 252,
          quality: 80,
        });
        // Some older TCGdex sets only serve .png rather than .webp
        if (!dl.buffer && cardDetail.image) {
          dl = await downloadAndCacheImage(`${cardDetail.image}/low.png`, rel, {
            width: 252,
            quality: 80,
          });
        }
        if (dl.saved) {
          localThumbPath = rel;
        }
        if (dl.buffer) {
          thumbBuffer = dl.buffer;
        }
      }

      await db
        .insert(cards)
        .values({
          id: cardDetail.id,
          setId: detail.id,
          localId: cardDetail.localId,
          name: cardDetail.name,
          supertype,
          subtypes,
          hp: cardDetail.hp ?? null,
          types: cardDetail.types ?? [],
          evolvesFrom: cardDetail.evolveFrom ?? null,
          abilities,
          attacks,
          weaknesses,
          resistances,
          retreatCost: cardDetail.retreat ?? null,
          regulationMark: cardDetail.regulationMark ?? null,
          legalities: {
            standard: Boolean(cardDetail.legal?.standard),
            expanded: Boolean(cardDetail.legal?.expanded),
          },
          rarity: cardDetail.rarity ?? "",
          variants: cardDetail.variants ?? { normal: true },
          roleTags,
          rulesText,
          imageSmall,
          imageLarge,
          localThumbPath,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: cards.id,
          set: {
            name: cardDetail.name,
            supertype,
            subtypes,
            hp: cardDetail.hp ?? null,
            types: cardDetail.types ?? [],
            evolvesFrom: cardDetail.evolveFrom ?? null,
            abilities,
            attacks,
            weaknesses,
            resistances,
            retreatCost: cardDetail.retreat ?? null,
            regulationMark: cardDetail.regulationMark ?? null,
            legalities: {
              standard: Boolean(cardDetail.legal?.standard),
              expanded: Boolean(cardDetail.legal?.expanded),
            },
            rarity: cardDetail.rarity ?? "",
            variants: cardDetail.variants ?? { normal: true },
            roleTags,
            rulesText,
            imageSmall,
            imageLarge,
            localThumbPath: localThumbPath || sql`${cards.localThumbPath}`,
            updatedAt: new Date(),
          },
        });

      existingCardIds.add(cardDetail.id);
      stats.newCardsCount += 1;

      // Immediately compute local visual fingerprint using the downloaded buffer (zero double fetch!)
      if (thumbBuffer) {
        try {
          const fp = await computeVisualFingerprint(thumbBuffer);
          await db
            .insert(cardFingerprints)
            .values({
              cardId: cardDetail.id,
              fullPhash: fp.fullPhash,
              artPhash: fp.artPhash,
              colorHistogram: fp.colorHistogram,
              updatedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: cardFingerprints.cardId,
              set: {
                fullPhash: fp.fullPhash,
                artPhash: fp.artPhash,
                colorHistogram: fp.colorHistogram,
                updatedAt: new Date(),
              },
            });
          stats.fingerprintsIndexed += 1;
        } catch {
          // Non-fatal if a promo image is corrupted
        }
      }
    });

    if (newCardsInSet.length > 0) {
      console.log(
        `[sync:catalog] (${processedSets}/${targetSets.length}) ${detail.name} [${detail.id}]: synced ${newCardsInSet.length} cards`
      );
    }
  }

  // Backfill visual fingerprints & local cached thumbnails for existing cards (newest UK sets first!)
  const backfillLimit = options?.maxFingerprintsPerRun ?? 5000;
  const missingFp = await db
    .select({
      id: cards.id,
      setId: cards.setId,
      imageSmall: cards.imageSmall,
      localThumbPath: cards.localThumbPath,
    })
    .from(cards)
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .leftJoin(cardFingerprints, eq(cards.id, cardFingerprints.cardId))
    .where(sql`${cardFingerprints.cardId} IS NULL AND ${cards.imageSmall} <> ''`)
    .orderBy(sql`${cardSets.releaseDate} DESC`)
    .limit(backfillLimit);

  if (missingFp.length > 0) {
    console.log(
      `[sync:fingerprints] Backfilling visual fingerprints & local thumbnails for ${missingFp.length} cards...`
    );
  }

  let fpDone = 0;
  await runWithConcurrency(missingFp, 8, async (row) => {
    if (!row.imageSmall) return;
    const rel = row.localThumbPath || getCardThumbRelativePath(row.setId, row.id);
    let dl = await downloadAndCacheImage(row.imageSmall, rel, {
      width: 252,
      quality: 80,
    });
    if (!dl.buffer && row.imageSmall.endsWith(".webp")) {
      dl = await downloadAndCacheImage(
        row.imageSmall.replace(/\.webp$/, ".png"),
        rel,
        {
          width: 252,
          quality: 80,
        }
      );
    }
    if (!dl.buffer) return;
    if (dl.saved && !row.localThumbPath) {
      await db
        .update(cards)
        .set({ localThumbPath: rel })
        .where(eq(cards.id, row.id));
    }
    try {
      const fp = await computeVisualFingerprint(dl.buffer);
      await db
        .insert(cardFingerprints)
        .values({
          cardId: row.id,
          fullPhash: fp.fullPhash,
          artPhash: fp.artPhash,
          colorHistogram: fp.colorHistogram,
          updatedAt: new Date(),
        })
        .onConflictDoNothing();
      stats.fingerprintsIndexed += 1;
      fpDone += 1;
      if (fpDone % 250 === 0) {
        console.log(
          `[sync:fingerprints] Indexed ${fpDone}/${missingFp.length} visual fingerprints...`
        );
      }
    } catch {
      // Ignore individual malformed artwork
    }
  });

  return stats;
}
