import fs from "node:fs/promises";
import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  cardFingerprints,
  cardPriceHistory,
  cards,
  cardSets,
  collectionItems,
  collectionValueSnapshots,
  type CardAbility,
  type CardAttack,
  type CardWeakness,
} from "@/db/schema";
import { env } from "@/lib/env";
import { computeRoleTags } from "@/lib/role-tagger";
import {
  downloadAndCacheImage,
  fileExists,
  getCardHighResRelativePath,
  getCardThumbRelativePath,
  getPokedexArtworkRelativePath,
  getPokedexRemoteArtworkUrl,
  getSetAssetRelativePath,
  resolveSafeMediaPath,
} from "@/lib/media-cache";
import { NATIONAL_POKEDEX } from "@/lib/pokedex";
import {
  fetchGbpFxRates,
  parsePtcgApiPricing,
  parseTcgdexPricing,
  resolveCardPriceRange,
  toPriceAvgPence,
  type FxRatesToGbp,
  type RawPtcgApiPricing,
  type RawTcgdexPricing,
} from "@/lib/pricing";
import { computeVisualFingerprint } from "@/lib/scanner/fingerprint";
import { invalidateFingerprintCache } from "@/lib/scanner/matcher";

const TCGDEX_BASE = "https://api.tcgdex.net/v2/en";
const POKEMON_TCG_API_BASE = "https://api.pokemontcg.io/v2";
const GITHUB_PTCG_DATA_BASE =
  "https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master";
const LIMITLESS_CDN_BASE =
  "https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci";

interface PtcgSetItem {
  id: string;
  name: string;
  ptcgoCode?: string;
  releaseDate?: string; // YYYY/MM/DD
  total?: number;
  printedTotal?: number;
  images?: { symbol?: string; logo?: string };
}

interface PtcgCardItem extends RawPtcgApiPricing {
  id: string;
  name: string;
  number: string;
  images?: { small?: string; large?: string };
}

function normalizeSetTitle(name: string): string {
  return name
    .toLowerCase()
    .replace(/pok[eé]mon/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function normalizeCardName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function normalizeDateYmd(d?: string | null): string {
  return (d ?? "").replace(/\//g, "-").slice(0, 10);
}

async function fetchPtcgJson<T>(url: string, retries = 1): Promise<T | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 22_000);
      const headers: Record<string, string> = {
        "User-Agent": "PKM-TCG-Builder/1.0",
      };
      if (env.pokemonTcgApiKey) {
        headers["X-Api-Key"] = env.pokemonTcgApiKey;
      }
      const res = await fetch(url, { signal: controller.signal, headers });
      clearTimeout(timer);
      if (res.ok) {
        return (await res.json()) as T;
      }
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      return null;
    } catch {
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
        continue;
      }
      return null;
    }
  }
  return null;
}

export function isSubsetOrPromoSetName(setName: string): boolean {
  return /gallery|vault|classic|shiny|promo|radiant|subset|mcdonald|celebration|pop\b/i.test(
    setName
  );
}

/**
 * Resolves official Limitless TCG CDN artwork URLs for dedicated English Black Star Promo series
 * (MEP Mega Evolution Promos, SVP Scarlet & Violet Promos, SWSH, SM, XY, BW).
 * Returns null for non-promo sets or non-numeric subset/gallery cards (GG22, TG05, SV042).
 */
export function resolveLimitlessPromoCdnUrls(params: {
  setId: string;
  setName: string;
  ptcgoCode?: string | null;
  localId: string;
}): { smallUrl: string; largeUrl: string; folder: string } | null {
  const sid = params.setId.trim().toLowerCase();
  const sname = params.setName.trim().toLowerCase();
  const code = (params.ptcgoCode ?? "").trim().toUpperCase();
  const rawLocal = params.localId.trim();

  let folder: string | null = null;
  if (
    sid === "mep" ||
    code === "MEP" ||
    /\bmep\b|mega evolution.*promo/i.test(sname)
  ) {
    folder = "MEP";
  } else if (
    sid === "svp" ||
    code === "SVP" ||
    code === "PR-SV" ||
    /\bsvp\b|scarlet\s*&\s*violet.*promo/i.test(sname)
  ) {
    folder = "SVP";
  } else if (
    sid === "swshp" ||
    code === "PR-SW" ||
    code === "SWSH" ||
    /sword\s*&\s*shield.*promo/i.test(sname)
  ) {
    folder = "PR-SW";
  } else if (
    sid === "smp" ||
    code === "PR-SM" ||
    /sun\s*&\s*moon.*promo/i.test(sname)
  ) {
    folder = "PR-SM";
  } else if (
    sid === "xyp" ||
    code === "PR-XY" ||
    /\bxy\b.*promo/i.test(sname)
  ) {
    folder = "PR-XY";
  } else if (
    sid === "bwp" ||
    code === "PR-BLW" ||
    /black\s*&\s*white.*promo/i.test(sname)
  ) {
    folder = "PR-BLW";
  }

  if (!folder) return null;

  // Accept pure numeric ("001", "53") or promo-prefixed ("MEP053", "SVP044", "SWSH001", "SM01", "XY01", "BW01")
  const numMatch = rawLocal.match(
    /^(?:MEP|SVP|SWSH|SM|XY|BW|PR-SV|PR-SW|PR-SM|PR-XY|PR-BLW)?0*(\d{1,3})$/i
  );
  if (!numMatch) return null;

  const padded = numMatch[1].padStart(3, "0");
  return {
    folder,
    smallUrl: `${LIMITLESS_CDN_BASE}/${folder}/${folder}_${padded}_R_EN_SM.png`,
    largeUrl: `${LIMITLESS_CDN_BASE}/${folder}/${folder}_${padded}_R_EN_LG.png`,
  };
}

/**
 * Limitless TCG CDN uses strictly numeric main-set card numbers (e.g. CRZ_022_R_EN_SM.png).
 * Prefix-numbered cards like GG22 (Galarian Gallery), TG05 (Trainer Gallery), SV042 (Shiny Vault),
 * or RC10 (Radiant Collection) must NEVER have their prefix stripped for Limitless,
 * otherwise e.g. Ditto #GG22 would wrongly receive Simisear V #022!
 */
export function isSafeForLimitlessCdnFallback(
  setName: string,
  localId: string
): boolean {
  if (isSubsetOrPromoSetName(setName)) return false;
  return /^[0-9]+$/.test(localId.trim());
}

export function isMismatchedLimitlessUrl(
  imageUrl: string | null | undefined,
  setName: string,
  localId: string
): boolean {
  if (!imageUrl || !imageUrl.toLowerCase().includes("limitlesstcg")) {
    return false;
  }
  // Dedicated Black Star Promo Limitless CDN folders (MEP, SVP, PR-SW, PR-SM, PR-XY, PR-BLW) are exact 1:1 promo scans
  if (
    /\/tpci\/(MEP|SVP|PR-SW|PR-SM|PR-XY|PR-BLW)\//i.test(imageUrl) &&
    /promo|\bmep\b|\bsvp\b/i.test(setName)
  ) {
    return false;
  }
  return !isSafeForLimitlessCdnFallback(setName, localId);
}

/**
 * Self-healing cleanup: purges any card whose artwork was previously polluted by
 * stripping non-numeric prefixes (GG/TG/SV/RC/Promo) into a main-set Limitless CDN URL,
 * deleting its stale cached WebP files & fingerprint so Pass A/C restore the true artwork.
 */
async function purgeMismatchedLimitlessArtwork(): Promise<number> {
  const candidates = await db
    .select({
      id: cards.id,
      setId: cards.setId,
      localId: cards.localId,
      imageSmall: cards.imageSmall,
      imageLarge: cards.imageLarge,
      localThumbPath: cards.localThumbPath,
      localHighResPath: cards.localHighResPath,
      setName: cardSets.name,
    })
    .from(cards)
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(
      sql`${cards.imageSmall} ILIKE '%limitlesstcg%' OR ${cards.imageLarge} ILIKE '%limitlesstcg%'`
    );

  const polluted = candidates.filter(
    (c) =>
      isMismatchedLimitlessUrl(c.imageSmall, c.setName, c.localId) ||
      isMismatchedLimitlessUrl(c.imageLarge, c.setName, c.localId)
  );

  if (polluted.length === 0) return 0;

  console.log(
    `[sync:artwork-repair] Purging ${polluted.length} mismatched subset/prefix Limitless CDN artworks so true card scans can be restored...`
  );

  const ids = polluted.map((c) => c.id);
  await db
    .delete(cardFingerprints)
    .where(inArray(cardFingerprints.cardId, ids));

  for (const row of polluted) {
    const relPaths = new Set<string>([
      getCardThumbRelativePath(row.setId, row.id),
      getCardHighResRelativePath(row.setId, row.id),
    ]);
    if (row.localThumbPath) relPaths.add(row.localThumbPath);
    if (row.localHighResPath) relPaths.add(row.localHighResPath);

    for (const rel of relPaths) {
      const abs = resolveSafeMediaPath(rel.split("/"));
      if (abs) {
        await fs.unlink(abs).catch(() => {});
      }
    }
  }

  await db
    .update(cards)
    .set({
      imageSmall: "",
      imageLarge: "",
      localThumbPath: "",
      localHighResPath: "",
      updatedAt: new Date(),
    })
    .where(inArray(cards.id, ids));

  return polluted.length;
}

function setWordSimilarity(a: string, b: string): number {
  const wa = new Set(a.split(/\s+/).filter((w) => w.length >= 2));
  const wb = new Set(b.split(/\s+/).filter((w) => w.length >= 2));
  if (wa.size === 0 || wb.size === 0) return 0;
  let overlap = 0;
  for (const w of wa) if (wb.has(w)) overlap += 1;
  return overlap / Math.min(wa.size, wb.size);
}

/**
 * Re-checks already-synced UK sets on TCGdex whenever cards in that set still lack image URLs
 * (or the set lacks a logo). Catches newly uploaded TCGdex scans without changing cardCount.total.
 */
async function recheckTcgdexMissingArtwork(): Promise<number> {
  const setsToRecheck = await db
    .select({
      setId: cardSets.id,
      setName: cardSets.name,
      logoUrl: cardSets.logoUrl,
      symbolUrl: cardSets.symbolUrl,
    })
    .from(cardSets)
    .where(
      sql`EXISTS (
        SELECT 1 FROM cards
        WHERE cards.set_id = ${cardSets.id}
          AND (${cards.imageSmall} = '' OR ${cards.imageSmall} IS NULL)
      ) OR ${cardSets.logoUrl} = '' OR ${cardSets.logoUrl} IS NULL`
    );

  if (setsToRecheck.length === 0) return 0;

  let restored = 0;
  console.log(
    `[sync:tcgdex-recheck] Re-checking ${setsToRecheck.length} UK sets on TCGdex for newly uploaded artwork/logos...`
  );

  for (const s of setsToRecheck) {
    const detail = await fetchJson<TcgdexSetDetail>(
      `${TCGDEX_BASE}/sets/${encodeURIComponent(s.setId)}`
    );
    if (!detail) continue;

    // Backfill missing set logo/symbol URLs
    const newLogo = !s.logoUrl && detail.logo ? `${detail.logo}.webp` : null;
    const newSymbol = !s.symbolUrl && detail.symbol ? `${detail.symbol}.webp` : null;
    if (newLogo || newSymbol) {
      await db
        .update(cardSets)
        .set({
          ...(newLogo ? { logoUrl: newLogo } : {}),
          ...(newSymbol ? { symbolUrl: newSymbol } : {}),
          updatedAt: new Date(),
        })
        .where(eq(cardSets.id, s.setId));
    }

    if (!detail.cards || detail.cards.length === 0) continue;

    const missingCards = await db
      .select({ id: cards.id, localId: cards.localId })
      .from(cards)
      .where(
        sql`${cards.setId} = ${s.setId} AND (${cards.imageSmall} = '' OR ${cards.imageSmall} IS NULL)`
      );
    if (missingCards.length === 0) continue;

    const byId = new Map<string, string>();
    const byLocal = new Map<string, string>();
    for (const c of detail.cards) {
      if (!c.image) continue;
      byId.set(c.id, c.image);
      byLocal.set(c.localId.replace(/^0+(?=\d)/, "").toLowerCase(), c.image);
    }

    let setRestored = 0;
    for (const row of missingCards) {
      const imgBase =
        byId.get(row.id) ??
        byLocal.get(row.localId.replace(/^0+(?=\d)/, "").toLowerCase());
      if (!imgBase) continue;
      await db
        .update(cards)
        .set({
          imageSmall: `${imgBase}/low.webp`,
          imageLarge: `${imgBase}/high.webp`,
          updatedAt: new Date(),
        })
        .where(eq(cards.id, row.id));
      restored += 1;
      setRestored += 1;
    }

    if (setRestored > 0) {
      console.log(
        `[sync:tcgdex-recheck] Found ${setRestored} newly uploaded TCGdex scans for ${s.setName} [${s.setId}]`
      );
    }
  }

  return restored;
}

async function urlReturnsImage(url: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    const res = await fetch(url, {
      method: "HEAD",
      signal: controller.signal,
      headers: { "User-Agent": "PKM-TCG-Builder/1.0" },
    });
    clearTimeout(timer);
    const ct = res.headers.get("content-type") ?? "";
    return res.ok && ct.startsWith("image/");
  } catch {
    return false;
  }
}

/**
 * Queries the public Bulbagarden Archives MediaWiki API for an official transparent PNG logo
 * for any English Pokémon TCG set (including brand-new 2025/2026 sets like Delta Reign,
 * Temporal Forces, 30th Celebration, and MEP Black Star Promos).
 */
export async function fetchBulbagardenSetLogoUrl(
  setName: string
): Promise<string | null> {
  const clean = setName
    .replace(/^Pokémon\s+TCG[:\-—\s]+/i, "")
    .replace(/[—–]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length < 3) return null;

  const slug = clean.replace(/\s+/g, "_");
  const baseApi = "https://archives.bulbagarden.net/w/api.php";

  // 1) Direct exact-filename lookup across standard Bulbagarden naming patterns
  const candidateTitles = [
    `File:${slug}_Logo.png`,
    `File:${slug}_logo.png`,
    `File:${slug}_EN_Logo.png`,
    `File:Mega_Evolution_${slug}_Logo.png`,
    `File:Scarlet_&_Violet_${slug}_Logo.png`,
    `File:Sword_&_Shield_${slug}_Logo.png`,
    `File:TCG_${slug}_Logo.png`,
  ];

  type WikiImageInfoResponse = {
    query?: {
      pages?: Record<
        string,
        {
          title?: string;
          missing?: string;
          imageinfo?: Array<{ url?: string }>;
        }
      >;
    };
  };

  const direct = await fetchJson<WikiImageInfoResponse>(
    `${baseApi}?action=query&titles=${encodeURIComponent(candidateTitles.join("|"))}&prop=imageinfo&iiprop=url&format=json`
  );
  if (direct?.query?.pages) {
    for (const page of Object.values(direct.query.pages)) {
      const url = page.imageinfo?.[0]?.url;
      if (url && /\.(png|webp|svg)$/i.test(url)) {
        return url;
      }
    }
  }

  // 2) MediaWiki File-namespace search fallback (catches accented/alternate filenames)
  type WikiSearchResponse = {
    query?: {
      search?: Array<{ title?: string }>;
    };
  };
  const searchRes = await fetchJson<WikiSearchResponse>(
    `${baseApi}?action=query&list=search&srnamespace=6&srlimit=6&srsearch=${encodeURIComponent(`"${clean}" logo`)}&format=json`
  );
  const hits = searchRes?.query?.search ?? [];
  const preferredTitles = hits
    .map((h) => h.title ?? "")
    .filter(
      (t) =>
        /logo/i.test(t) &&
        /\.(png|webp)$/i.test(t) &&
        !/jp|japanese|ko|korean|zh|chinese|fr|de|es|it|pt|symbol/i.test(t)
    )
    .slice(0, 3);

  if (preferredTitles.length > 0) {
    const infoRes = await fetchJson<WikiImageInfoResponse>(
      `${baseApi}?action=query&titles=${encodeURIComponent(preferredTitles.join("|"))}&prop=imageinfo&iiprop=url&format=json`
    );
    if (infoRes?.query?.pages) {
      for (const page of Object.values(infoRes.query.pages)) {
        const url = page.imageinfo?.[0]?.url;
        if (url && /\.(png|webp)$/i.test(url)) {
          return url;
        }
      }
    }
  }

  return null;
}

/**
 * Dedicated set-logo repair pass: finds, downloads, and caches official logos locally
 * for EVERY UK set still missing a cached logo (even when its card scans are already present,
 * e.g. Temporal Forces, Delta Reign, 30th Celebration, MEP Promos).
 * Uses: existing URL -> TCGdex -> GitHub PokemonTCG/pokemon-tcg-data -> Bulbagarden Archives.
 */
async function enrichMissingSetLogos(): Promise<number> {
  const allSets = await db
    .select({
      id: cardSets.id,
      name: cardSets.name,
      ptcgoCode: cardSets.ptcgoCode,
      releaseDate: cardSets.releaseDate,
      totalCount: cardSets.totalCount,
      logoUrl: cardSets.logoUrl,
      symbolUrl: cardSets.symbolUrl,
      localLogoPath: cardSets.localLogoPath,
    })
    .from(cardSets)
    .orderBy(sql`${cardSets.releaseDate} DESC`);

  // Check which sets lack an actual cached logo file on disk
  const needingLogo: typeof allSets = [];
  for (const s of allSets) {
    if (s.localLogoPath) {
      const primary = resolveSafeMediaPath(s.localLogoPath.split("/"));
      const tmp = resolveSafeMediaPath(
        s.localLogoPath.split("/"),
        "/tmp/pkm-media-cache"
      );
      const ok =
        (primary ? await fileExists(primary) : false) ||
        (tmp ? await fileExists(tmp) : false);
      if (ok) continue;
    }
    needingLogo.push(s);
  }

  if (needingLogo.length === 0) return 0;

  console.log(
    `[sync:set-logos] Backfilling official set logos for ${needingLogo.length} UK sets...`
  );

  // Load GitHub pokemon-tcg-data set list once for fast batch logo matching
  const refSets =
    (await fetchJson<PtcgSetItem[]>(`${GITHUB_PTCG_DATA_BASE}/sets/en.json`)) ??
    [];

  let fixed = 0;

  await runWithConcurrency(needingLogo, 5, async (s) => {
    const rel = getSetAssetRelativePath(s.id, "logo");
    const candidateUrls: string[] = [];

    // Tier 1: Existing logoUrl (.webp and .png variants)
    if (s.logoUrl) {
      candidateUrls.push(s.logoUrl);
      if (s.logoUrl.endsWith(".webp")) {
        candidateUrls.push(s.logoUrl.replace(/\.webp$/, ".png"));
      }
    }

    // Tier 2: GitHub pokemon-tcg-data / images.pokemontcg.io (covers Temporal Forces & 140+ UK sets!)
    if (refSets.length > 0) {
      const targetCode = (s.ptcgoCode ?? "").trim().toLowerCase();
      const targetNorm = normalizeSetTitle(s.name);
      const targetDate = normalizeDateYmd(s.releaseDate);
      const matched =
        (targetCode
          ? refSets.find(
              (ps) => (ps.ptcgoCode ?? "").trim().toLowerCase() === targetCode
            )
          : undefined) ??
        refSets.find(
          (ps) =>
            targetDate &&
            normalizeDateYmd(ps.releaseDate) === targetDate &&
            (ps.total === s.totalCount || ps.printedTotal === s.totalCount)
        ) ??
        refSets.find((ps) => {
          const pNorm = normalizeSetTitle(ps.name);
          return (
            pNorm === targetNorm ||
            (targetNorm.length >= 5 &&
              (pNorm.includes(targetNorm) || targetNorm.includes(pNorm))) ||
            setWordSimilarity(pNorm, targetNorm) >= 0.78
          );
        });

      if (matched?.images?.logo) {
        candidateUrls.push(matched.images.logo);
      }
      // Also backfill missing symbol URL if found
      if (!s.symbolUrl && matched?.images?.symbol) {
        await db
          .update(cardSets)
          .set({ symbolUrl: matched.images.symbol, updatedAt: new Date() })
          .where(eq(cardSets.id, s.id))
          .catch(() => {});
      }
    }

    // Try Tier 1 & Tier 2 URLs first
    const seen = new Set<string>();
    for (const url of candidateUrls) {
      if (!url || seen.has(url)) continue;
      seen.add(url);
      const dl = await downloadAndCacheImage(url, rel, {
        width: 280,
        quality: 85,
      });
      if (dl.buffer) {
        await db
          .update(cardSets)
          .set({
            logoUrl: url,
            localLogoPath: dl.saved ? rel : s.localLogoPath,
            updatedAt: new Date(),
          })
          .where(eq(cardSets.id, s.id));
        fixed += 1;
        return;
      }
    }

    // Tier 3: Live TCGdex /sets/{id} check
    const tcgdexDetail = await fetchJson<TcgdexSetDetail>(
      `${TCGDEX_BASE}/sets/${encodeURIComponent(s.id)}`
    );
    if (tcgdexDetail?.logo) {
      for (const ext of [".webp", ".png"]) {
        const url = `${tcgdexDetail.logo}${ext}`;
        if (seen.has(url)) continue;
        seen.add(url);
        const dl = await downloadAndCacheImage(url, rel, {
          width: 280,
          quality: 85,
        });
        if (dl.buffer) {
          await db
            .update(cardSets)
            .set({
              logoUrl: url,
              localLogoPath: dl.saved ? rel : s.localLogoPath,
              updatedAt: new Date(),
            })
            .where(eq(cardSets.id, s.id));
          fixed += 1;
          return;
        }
      }
    }

    // Tier 4: Bulbagarden Archives official transparent PNG logos (Delta Reign, 30th Celebration, MEP, etc.)
    const bulbaUrl = await fetchBulbagardenSetLogoUrl(s.name);
    if (bulbaUrl) {
      const dl = await downloadAndCacheImage(bulbaUrl, rel, {
        width: 280,
        quality: 85,
      });
      if (dl.buffer) {
        await db
          .update(cardSets)
          .set({
            logoUrl: bulbaUrl,
            localLogoPath: dl.saved ? rel : s.localLogoPath,
            updatedAt: new Date(),
          })
          .where(eq(cardSets.id, s.id));
        fixed += 1;
      }
    }
  });

  if (fixed > 0) {
    console.log(`[sync:set-logos] Cached official logos locally for ${fixed} UK sets.`);
  }
  return fixed;
}

/**
 * Enriches sets whose cards are missing artwork OR had dead/404 TCGdex URLs
 * (local_thumb_path = '' and no visual fingerprint) using:
 *  1) Static GitHub archive `PokemonTCG/pokemon-tcg-data` (zero API key, zero rate limits,
 *     includes 30th Celebration Classic Collection `me55c`, Celebrations `cel25c`, McDonald's, Promos, etc.)
 *  2) Limitless TCG CDN fallback (`limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci/...`)
 *  3) Legacy `api.pokemontcg.io/v2` fallback if reachable.
 */
async function enrichMissingArtworkFromExternalSources(): Promise<number> {
  const setsMissingArt = await db
    .select({
      setId: cardSets.id,
      setName: cardSets.name,
      ptcgoCode: cardSets.ptcgoCode,
      releaseDate: cardSets.releaseDate,
      totalCount: cardSets.totalCount,
      logoUrl: cardSets.logoUrl,
      symbolUrl: cardSets.symbolUrl,
      missingCount: sql<number>`count(*)::int`,
    })
    .from(cards)
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .leftJoin(cardFingerprints, eq(cards.id, cardFingerprints.cardId))
    .where(
      sql`${cards.imageSmall} = '' OR ${cards.imageSmall} IS NULL OR (${cards.localThumbPath} = '' AND ${cardFingerprints.cardId} IS NULL)`
    )
    .groupBy(
      cardSets.id,
      cardSets.name,
      cardSets.ptcgoCode,
      cardSets.releaseDate,
      cardSets.totalCount,
      cardSets.logoUrl,
      cardSets.symbolUrl
    )
    .orderBy(sql`${cardSets.releaseDate} DESC`);

  if (setsMissingArt.length === 0) return 0;

  console.log(
    `[sync:artwork-fallback] Found ${setsMissingArt.length} UK sets with missing or broken artwork. Fetching PokemonTCG GitHub dataset...`
  );

  // 1) Load sets list from fast, reliable GitHub static archive first; fall back to pokemontcg.io API if needed
  let refSets =
    (await fetchJson<PtcgSetItem[]>(`${GITHUB_PTCG_DATA_BASE}/sets/en.json`)) ??
    [];
  let usingGithub = refSets.length > 0;

  if (!usingGithub) {
    const ptcgSetsRes = await fetchPtcgJson<{ data?: PtcgSetItem[] }>(
      `${POKEMON_TCG_API_BASE}/sets?pageSize=250`
    );
    refSets = ptcgSetsRes?.data ?? [];
  }

  let enrichedCards = 0;

  if (refSets.length > 0) {
    for (const target of setsMissingArt) {
      const targetCode = (target.ptcgoCode ?? "").trim().toLowerCase();
      const targetNorm = normalizeSetTitle(target.setName);
      const targetDate = normalizeDateYmd(target.releaseDate);

      // Match by ptcgoCode -> releaseDate + totalCount -> exact/substring/word-overlap name
      // Special check: don't match "30th Classic Collection" (30 cards) onto main "30th Celebration" (161 cards)
      const isSubsetTarget = /classic|shiny|gallery|vault|subset/i.test(
        target.setName
      );

      const matchedSet =
        (targetCode && !isSubsetTarget
          ? refSets.find(
              (ps) => (ps.ptcgoCode ?? "").trim().toLowerCase() === targetCode
            )
          : undefined) ??
        refSets.find(
          (ps) =>
            targetDate &&
            normalizeDateYmd(ps.releaseDate) === targetDate &&
            (ps.total === target.totalCount ||
              ps.printedTotal === target.totalCount)
        ) ??
        refSets.find((ps) => {
          const pNorm = normalizeSetTitle(ps.name);
          if (pNorm === targetNorm) return true;
          const pIsSubset = /classic|shiny|gallery|vault|subset/i.test(ps.name);
          if (isSubsetTarget !== pIsSubset) return false;
          return (
            (targetNorm.length >= 5 &&
              (pNorm.includes(targetNorm) || targetNorm.includes(pNorm))) ||
            setWordSimilarity(pNorm, targetNorm) >= 0.72
          );
        });

      if (!matchedSet) continue;

      // Backfill missing set logo/symbol URLs
      if (
        (!target.logoUrl && matchedSet.images?.logo) ||
        (!target.symbolUrl && matchedSet.images?.symbol)
      ) {
        await db
          .update(cardSets)
          .set({
            ...(!target.logoUrl && matchedSet.images?.logo
              ? { logoUrl: matchedSet.images.logo }
              : {}),
            ...(!target.symbolUrl && matchedSet.images?.symbol
              ? { symbolUrl: matchedSet.images.symbol }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(cardSets.id, target.setId));
      }

      let refCards: PtcgCardItem[] = [];
      if (usingGithub) {
        refCards =
          (await fetchJson<PtcgCardItem[]>(
            `${GITHUB_PTCG_DATA_BASE}/cards/en/${encodeURIComponent(matchedSet.id)}.json`
          )) ?? [];
      } else {
        for (let page = 1; page <= 4; page++) {
          await new Promise((r) =>
            setTimeout(r, env.pokemonTcgApiKey ? 120 : 400)
          );
          const cardsRes = await fetchPtcgJson<{ data?: PtcgCardItem[] }>(
            `${POKEMON_TCG_API_BASE}/cards?q=${encodeURIComponent(`set.id:${matchedSet.id}`)}&page=${page}&pageSize=250&select=id,name,number,images`
          );
          const chunk = cardsRes?.data ?? [];
          refCards.push(...chunk);
          if (chunk.length < 250) break;
        }
      }

      if (refCards.length === 0) continue;

      const dbCards = await db
        .select({
          id: cards.id,
          name: cards.name,
          localId: cards.localId,
          imageSmall: cards.imageSmall,
        })
        .from(cards)
        .leftJoin(cardFingerprints, eq(cards.id, cardFingerprints.cardId))
        .where(
          sql`${cards.setId} = ${target.setId} AND (${cards.imageSmall} = '' OR ${cards.imageSmall} IS NULL OR (${cards.localThumbPath} = '' AND ${cardFingerprints.cardId} IS NULL))`
        );

      const byNumAndName = new Map<string, PtcgCardItem>();
      const byNormName = new Map<string, PtcgCardItem[]>();
      const byNum = new Map<string, PtcgCardItem>();

      for (const pc of refCards) {
        const cleanNum = pc.number.replace(/^0+(?=\d)/, "").toLowerCase();
        const normName = normalizeCardName(pc.name);
        byNumAndName.set(`${cleanNum}:${normName}`, pc);
        byNum.set(cleanNum, pc);
        const list = byNormName.get(normName) ?? [];
        list.push(pc);
        byNormName.set(normName, list);
      }

      const usedRefIds = new Set<string>();
      let setFixed = 0;

      for (const row of dbCards) {
        const cleanNum = row.localId.replace(/^0+(?=\d)/, "").toLowerCase();
        const normName = normalizeCardName(row.name);

        // Priority 1: Exact number + normalized name match (100% certain)
        let match: PtcgCardItem | undefined = byNumAndName.get(
          `${cleanNum}:${normName}`
        );

        // Priority 2: Exact normalized name match (essential for Classic Collection sets where
        // TCGdex numbers sequentially 001..030 while original reprint numbers are e.g. 4, 58, 18!)
        if (!match) {
          const nameCandidates = byNormName.get(normName) ?? [];
          match =
            nameCandidates.find((c) => !usedRefIds.has(c.id)) ??
            nameCandidates[0];
        }

        // Priority 2b: Prefix name match for unused cards in the same set (e.g. TCGdex "Palkia" vs "Palkia LV.X")
        if (!match && normName.length >= 4) {
          match = refCards.find((c) => {
            if (usedRefIds.has(c.id)) return false;
            const cNorm = normalizeCardName(c.name);
            return cNorm.startsWith(normName) || normName.startsWith(cNorm);
          });
        }

        // Priority 3: Pure number match ONLY when the matched card shares a name prefix/word
        // (prevents mismatched subset/main numbering from putting one Pokemon's art on another)
        if (!match && !isSubsetTarget) {
          const numCandidate = byNum.get(cleanNum);
          if (numCandidate && !usedRefIds.has(numCandidate.id)) {
            const cNorm = normalizeCardName(numCandidate.name);
            const namesPlausiblyMatch =
              normName.length >= 3 &&
              cNorm.length >= 3 &&
              (cNorm.startsWith(normName.slice(0, 3)) ||
                normName.startsWith(cNorm.slice(0, 3)));
            if (namesPlausiblyMatch) {
              match = numCandidate;
            }
          }
        }

        if (!match) continue;
        usedRefIds.add(match.id);

        const small = match.images?.small ?? "";
        const large = match.images?.large ?? small;
        if (!small || small === row.imageSmall) continue;

        await db
          .update(cards)
          .set({
            imageSmall: small,
            imageLarge: large,
            localThumbPath: "",
            localHighResPath: "",
            updatedAt: new Date(),
          })
          .where(eq(cards.id, row.id));
        enrichedCards += 1;
        setFixed += 1;
      }

      if (setFixed > 0) {
        console.log(
          `[sync:artwork-fallback] Enriched ${setFixed} artworks for ${target.setName} [${target.setId}] via ${usingGithub ? "GitHub pokemon-tcg-data" : "pokemontcg.io"} (${matchedSet.id})`
        );
      }
    }
  }

  // 2) Limitless TCG CDN fallback for:
  //    (a) Dedicated Black Star Promo sets (MEP, SVP, SWSH, SM, XY, BW) whose official scans live on /tpci/MEP/, /tpci/SVP/, etc.
  //    (b) Truly missing main-set cards with strictly numeric localIds (never subset cards like GG22/TG05/SV042!)
  const stillMissingForLimitless = await db
    .select({
      id: cards.id,
      setId: cards.setId,
      localId: cards.localId,
      imageSmall: cards.imageSmall,
      ptcgoCode: cardSets.ptcgoCode,
      setName: cardSets.name,
    })
    .from(cards)
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .leftJoin(cardFingerprints, eq(cards.id, cardFingerprints.cardId))
    .where(
      sql`(
        ${cards.imageSmall} = ''
        OR ${cards.imageSmall} IS NULL
        OR (${cards.localThumbPath} = '' AND ${cardFingerprints.cardId} IS NULL)
      ) AND (
        ${cardSets.ptcgoCode} <> ''
        OR ${cardSets.id} IN ('mep', 'svp', 'swshp', 'smp', 'xyp', 'bwp')
        OR ${cardSets.name} ILIKE '%promo%'
      )`
    )
    .orderBy(sql`${cardSets.releaseDate} DESC`)
    .limit(800);

  const limitlessTargets: Array<{
    id: string;
    smallUrl: string;
    largeUrl: string;
  }> = [];

  for (const row of stillMissingForLimitless) {
    // Dedicated Black Star Promo URL (e.g. MEP_053_R_EN_SM.png, SVP_044_R_EN_SM.png)
    const promoUrls = resolveLimitlessPromoCdnUrls({
      setId: row.setId,
      setName: row.setName,
      ptcgoCode: row.ptcgoCode,
      localId: row.localId,
    });
    if (promoUrls) {
      if (row.imageSmall !== promoUrls.smallUrl) {
        limitlessTargets.push({
          id: row.id,
          smallUrl: promoUrls.smallUrl,
          largeUrl: promoUrls.largeUrl,
        });
      }
      continue;
    }

    // Standard numeric main-set card only
    if (
      (!row.imageSmall || row.imageSmall === "") &&
      isSafeForLimitlessCdnFallback(row.setName, row.localId)
    ) {
      const code = (row.ptcgoCode ?? "").trim().toUpperCase();
      if (!/^[A-Z0-9]{2,5}$/.test(code)) continue;
      const padded = row.localId.trim().padStart(3, "0");
      limitlessTargets.push({
        id: row.id,
        smallUrl: `${LIMITLESS_CDN_BASE}/${code}/${code}_${padded}_R_EN_SM.png`,
        largeUrl: `${LIMITLESS_CDN_BASE}/${code}/${code}_${padded}_R_EN_LG.png`,
      });
    }
  }

  if (limitlessTargets.length > 0) {
    let limitlessFixed = 0;
    await runWithConcurrency(limitlessTargets, 8, async (item) => {
      if (await urlReturnsImage(item.smallUrl)) {
        await db
          .update(cards)
          .set({
            imageSmall: item.smallUrl,
            imageLarge: item.largeUrl,
            localThumbPath: "",
            localHighResPath: "",
            updatedAt: new Date(),
          })
          .where(eq(cards.id, item.id));
        enrichedCards += 1;
        limitlessFixed += 1;
      }
    });
    if (limitlessFixed > 0) {
      console.log(
        `[sync:artwork-fallback] Rescued ${limitlessFixed} artworks (including Black Star Promos) via Limitless TCG CDN.`
      );
    }
  }

  return enrichedCards;
}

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
  pricing?: RawTcgdexPricing | null;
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
  pricesUpdated: number;
  artworkEnriched: number;
}

/**
 * Pre-caches uniform official Pokémon artwork (256x256 WebP) locally on disk
 * for all 1,025 National Pokédex species so /pokedex loads 100% locally with zero missing art.
 */
async function cacheAllPokedexOfficialArtwork(): Promise<number> {
  if (!env.cacheCardImages) return 0;

  const missingDexIds: number[] = [];
  for (const sp of NATIONAL_POKEDEX) {
    const rel = getPokedexArtworkRelativePath(sp.dexId);
    const primary = resolveSafeMediaPath(rel.split("/"));
    const tmp = resolveSafeMediaPath(rel.split("/"), "/tmp/pkm-media-cache");
    const hasPrimary = primary ? await fileExists(primary) : false;
    const hasTmp = !hasPrimary && tmp ? await fileExists(tmp) : false;
    if (!hasPrimary && !hasTmp) {
      missingDexIds.push(sp.dexId);
    }
  }

  if (missingDexIds.length === 0) return 0;

  console.log(
    `[sync:pokedex-art] Caching official artwork locally for ${missingDexIds.length} National Pokédex Pokémon...`
  );

  let cached = 0;
  await runWithConcurrency(missingDexIds, 12, async (dexId) => {
    const rel = getPokedexArtworkRelativePath(dexId);
    const dl = await downloadAndCacheImage(
      getPokedexRemoteArtworkUrl(dexId),
      rel,
      { width: 256, quality: 84 }
    );
    if (dl.buffer) cached += 1;
  });

  if (cached > 0) {
    console.log(
      `[sync:pokedex-art] Cached ${cached} official Pokédex artworks locally.`
    );
  }
  return cached;
}

/**
 * Syncs & weekly-refreshes UK GBP card prices (Cardmarket EUR + TCGplayer USD -> GBP):
 *  1) Priority pass: immediately prices cards in user Collections, Wishlists, Decks & Meta Decks via TCGdex.
 *  2) Bulk set pass: prices entire UK sets (up to 250 cards/call) via Pokemon TCG API.
 *  3) Fallback pass: catches brand-new UK sets & promos via TCGdex so every card gets local GBP pricing.
 */
async function syncCardPrices(fx: FxRatesToGbp): Promise<number> {
  let updated = 0;

  // Phase 1: Prioritize cards currently in any user's Collection, Wishlist, Decks, or Meta Decks
  const priorityCards = await db
    .select({ id: cards.id })
    .from(cards)
    .where(
      sql`(
        ${cards.pricing} IS NULL
        OR (${cards.pricing}->>'updatedAt')::timestamptz < NOW() - INTERVAL '6 days'
      ) AND (
        EXISTS (SELECT 1 FROM collection_items ci WHERE ci.card_id = ${cards.id})
        OR EXISTS (SELECT 1 FROM wishlist_items wi WHERE wi.card_id = ${cards.id})
        OR EXISTS (SELECT 1 FROM deck_cards dc WHERE dc.card_id = ${cards.id})
        OR EXISTS (SELECT 1 FROM meta_deck_cards mc WHERE mc.card_id = ${cards.id})
      )`
    )
    .limit(1500);

  if (priorityCards.length > 0) {
    console.log(
      `[sync:prices] Priority pass: pricing ${priorityCards.length} cards used in Collections, Wishlists, Decks & Meta...`
    );
    await runWithConcurrency(priorityCards, 6, async (row) => {
      const detail = await fetchJson<TcgdexCardDetail>(
        `${TCGDEX_BASE}/cards/${encodeURIComponent(row.id)}`
      );
      if (!detail?.pricing) return;
      const parsed = parseTcgdexPricing(detail.pricing, fx);
      if (!parsed) return;
      await db
        .update(cards)
        .set({
          pricing: parsed,
          priceAvgPence: toPriceAvgPence(parsed),
          updatedAt: new Date(),
        })
        .where(eq(cards.id, row.id));
      updated += 1;
    });
  }

  // Phase 2: Fast per-set batch sync via pokemontcg.io (250 cards per HTTP call!)
  const setsNeedingPrices = await db
    .select({
      setId: cardSets.id,
      setName: cardSets.name,
      ptcgoCode: cardSets.ptcgoCode,
      releaseDate: cardSets.releaseDate,
      totalCount: cardSets.totalCount,
      staleCount: sql<number>`count(*)::int`,
    })
    .from(cards)
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(
      sql`${cards.pricing} IS NULL OR (${cards.pricing}->>'updatedAt')::timestamptz < NOW() - INTERVAL '6 days'`
    )
    .groupBy(
      cardSets.id,
      cardSets.name,
      cardSets.ptcgoCode,
      cardSets.releaseDate,
      cardSets.totalCount
    )
    .orderBy(sql`${cardSets.releaseDate} DESC`);

  if (setsNeedingPrices.length > 0) {
    const ptcgSetsRes = await fetchPtcgJson<{ data?: PtcgSetItem[] }>(
      `${POKEMON_TCG_API_BASE}/sets?pageSize=250`
    );
    const ptcgSets = ptcgSetsRes?.data ?? [];

    if (ptcgSets.length > 0) {
      console.log(
        `[sync:prices] Batch pricing ${setsNeedingPrices.length} UK sets via Pokemon TCG API...`
      );
      for (const target of setsNeedingPrices) {
        const targetCode = (target.ptcgoCode ?? "").trim().toLowerCase();
        const targetNorm = normalizeSetTitle(target.setName);
        const targetDate = normalizeDateYmd(target.releaseDate);

        const matchedSet =
          (targetCode
            ? ptcgSets.find(
                (ps) => (ps.ptcgoCode ?? "").trim().toLowerCase() === targetCode
              )
            : undefined) ??
          ptcgSets.find(
            (ps) =>
              targetDate &&
              normalizeDateYmd(ps.releaseDate) === targetDate &&
              (ps.total === target.totalCount ||
                ps.printedTotal === target.totalCount)
          ) ??
          ptcgSets.find((ps) => {
            const pNorm = normalizeSetTitle(ps.name);
            return (
              pNorm === targetNorm ||
              (targetNorm.length >= 6 &&
                (pNorm.includes(targetNorm) || targetNorm.includes(pNorm)))
            );
          });

        if (!matchedSet) continue;

        const ptcgCards: PtcgCardItem[] = [];
        for (let page = 1; page <= 2; page++) {
          await new Promise((r) =>
            setTimeout(r, env.pokemonTcgApiKey ? 120 : 350)
          );
          const cardsRes = await fetchPtcgJson<{ data?: PtcgCardItem[] }>(
            `${POKEMON_TCG_API_BASE}/cards?q=${encodeURIComponent(`set.id:${matchedSet.id}`)}&page=${page}&pageSize=250&select=id,name,number,cardmarket,tcgplayer`
          );
          const chunk = cardsRes?.data ?? [];
          ptcgCards.push(...chunk);
          if (chunk.length < 250) break;
        }
        if (ptcgCards.length === 0) continue;

        const dbCards = await db
          .select({ id: cards.id, name: cards.name, localId: cards.localId })
          .from(cards)
          .where(
            sql`${cards.setId} = ${target.setId} AND (${cards.pricing} IS NULL OR (${cards.pricing}->>'updatedAt')::timestamptz < NOW() - INTERVAL '6 days')`
          );

        const byNum = new Map<string, PtcgCardItem>();
        const byName = new Map<string, PtcgCardItem>();
        for (const pc of ptcgCards) {
          byNum.set(pc.number.replace(/^0+(?=\d)/, "").toLowerCase(), pc);
          byName.set(pc.name.trim().toLowerCase(), pc);
        }

        for (const row of dbCards) {
          const cleanNum = row.localId.replace(/^0+(?=\d)/, "").toLowerCase();
          const match =
            byNum.get(cleanNum) ?? byName.get(row.name.trim().toLowerCase());
          if (!match) continue;
          const parsed = parsePtcgApiPricing(match, fx);
          if (!parsed) continue;
          await db
            .update(cards)
            .set({
              pricing: parsed,
              priceAvgPence: toPriceAvgPence(parsed),
              updatedAt: new Date(),
            })
            .where(eq(cards.id, row.id));
          updated += 1;
        }
      }
    }
  }

  // Phase 3: TCGdex fallback for brand-new UK releases or sets not covered by pokemontcg.io
  const remainingUnpriced = await db
    .select({ id: cards.id })
    .from(cards)
    .innerJoin(cardSets, eq(cards.setId, cardSets.id))
    .where(sql`${cards.pricing} IS NULL`)
    .orderBy(sql`${cardSets.releaseDate} DESC`)
    .limit(5000);

  if (remainingUnpriced.length > 0) {
    console.log(
      `[sync:prices] TCGdex pricing pass: pricing ${remainingUnpriced.length} newest unpriced UK cards...`
    );
    await runWithConcurrency(remainingUnpriced, 8, async (row) => {
      const detail = await fetchJson<TcgdexCardDetail>(
        `${TCGDEX_BASE}/cards/${encodeURIComponent(row.id)}`
      );
      if (!detail?.pricing) return;
      const parsed = parseTcgdexPricing(detail.pricing, fx);
      if (!parsed) return;
      await db
        .update(cards)
        .set({
          pricing: parsed,
          priceAvgPence: toPriceAvgPence(parsed),
          updatedAt: new Date(),
        })
        .where(eq(cards.id, row.id));
      updated += 1;
    });
  }

  if (updated > 0) {
    console.log(`[sync:prices] Updated UK GBP market prices for ${updated} cards.`);
  }
  return updated;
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
    pricesUpdated: 0,
    artworkEnriched: 0,
  };

  const fxRates = await fetchGbpFxRates();

  const allSets = await fetchJson<TcgdexSetBrief[]>(`${TCGDEX_BASE}/sets`);
  if (!allSets || allSets.length === 0) {
    console.warn("[sync:catalog] Upstream TCGdex unreachable; keeping local cache intact.");
    // Bust in-memory scanner fingerprint cache so newly indexed cards scan immediately
  invalidateFingerprintCache();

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

    // Skip digital-only Pokemon TCG Pocket mobile sets and empty sets (0 cards)
    if (detail.serie?.id === "tcgp" || !detail.cards || detail.cards.length === 0) {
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
      const parsedPricing = parseTcgdexPricing(cardDetail.pricing, fxRates);
      const priceAvgPence = toPriceAvgPence(parsedPricing);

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
          pricing: parsedPricing,
          priceAvgPence,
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
            pricing: parsedPricing ?? sql`${cards.pricing}`,
            priceAvgPence: priceAvgPence ?? sql`${cards.priceAvgPence}`,
            updatedAt: new Date(),
          },
        });

      existingCardIds.add(cardDetail.id);
      stats.newCardsCount += 1;
      if (parsedPricing) stats.pricesUpdated += 1;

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

  // Remove any leftover empty sets or digital-only Pokemon TCG Pocket sets from previous syncs
  await db
    .delete(cardSets)
    .where(
      sql`${cardSets.series} = 'Pokémon TCG Pocket' OR NOT EXISTS (SELECT 1 FROM cards WHERE cards.set_id = ${cardSets.id})`
    )
    .catch(() => {});

  // Pass A0: Auto-heal any subset/prefix cards (e.g. GG22, TG05, SV042) previously polluted by Limitless CDN
  try {
    await purgeMismatchedLimitlessArtwork();
  } catch (err) {
    console.warn("[sync:artwork-repair] Warning:", String(err));
  }

  // Pass A: Re-check existing UK sets on TCGdex for newly uploaded card scans & set logos
  try {
    stats.artworkEnriched += await recheckTcgdexMissingArtwork();
  } catch (err) {
    console.warn("[sync:tcgdex-recheck] Warning:", String(err));
  }

  // Helper to download thumbnails & compute local visual fingerprints for all remaining illustrated cards
  const maxPerRun = options?.maxFingerprintsPerRun ?? Number.MAX_SAFE_INTEGER;
  let totalFpIndexed = 0;

  const backfillThumbnailsAndFingerprints = async () => {
    const failedCardIds = new Set<string>();
    while (totalFpIndexed < maxPerRun) {
      const batchSize = Math.min(1000, maxPerRun - totalFpIndexed);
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
        .limit(batchSize);

      const pending = missingFp.filter((r) => !failedCardIds.has(r.id));
      if (pending.length === 0) break;

      console.log(
        `[sync:fingerprints] Backfilling batch of ${pending.length} cards (${totalFpIndexed} indexed so far this run)...`
      );

      let batchSucceeded = 0;
      await runWithConcurrency(pending, 8, async (row) => {
        if (!row.imageSmall) {
          failedCardIds.add(row.id);
          return;
        }
        const rel =
          row.localThumbPath || getCardThumbRelativePath(row.setId, row.id);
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
        if (!dl.buffer) {
          failedCardIds.add(row.id);
          return;
        }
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
          totalFpIndexed += 1;
          batchSucceeded += 1;
          if (totalFpIndexed % 250 === 0) {
            console.log(
              `[sync:fingerprints] Indexed ${totalFpIndexed} visual fingerprints this run...`
            );
          }
        } catch {
          failedCardIds.add(row.id);
        }
      });

      if (batchSucceeded === 0) break;
    }
  };

  // Pass B: Download & fingerprint all cards with TCGdex URLs first (proves which URLs are dead/404)
  await backfillThumbnailsAndFingerprints();

  // Pass C: Enrich sets/cards missing artwork OR with dead TCGdex URLs via GitHub pokemon-tcg-data & Limitless CDN
  let ptcgArtFixed = 0;
  try {
    ptcgArtFixed = await enrichMissingArtworkFromExternalSources();
    stats.artworkEnriched += ptcgArtFixed;
  } catch (err) {
    console.warn("[sync:artwork-fallback] Fallback enrichment warning:", String(err));
  }

  // Pass C2: Dedicated set-logo backfill (Temporal Forces, Delta Reign, MEP, etc.)
  try {
    await enrichMissingSetLogos();
  } catch (err) {
    console.warn("[sync:set-logos] Warning:", String(err));
  }

  // Pass D: Immediately cache & fingerprint any cards rescued in Pass C
  if (ptcgArtFixed > 0) {
    await backfillThumbnailsAndFingerprints();
  }

  // Pass E: Pre-cache all 1,025 official National Pokédex artworks locally on disk
  try {
    await cacheAllPokedexOfficialArtwork();
  } catch (err) {
    console.warn("[sync:pokedex-art] Warning:", String(err));
  }

  // Pass F: Sync & weekly-refresh UK GBP card prices (Cardmarket + TCGplayer -> GBP)
  try {
    stats.pricesUpdated += await syncCardPrices(fxRates);
  } catch (err) {
    console.warn("[sync:prices] Price sync warning:", String(err));
  }

  // Pass G: Record weekly UK GBP valuation snapshot for every user with owned cards
  try {
    const today = new Date().toISOString().slice(0, 10);
    const allOwned = await db
      .select({
        userId: collectionItems.userId,
        quantity: collectionItems.quantity,
        variant: collectionItems.variant,
        paidPence: collectionItems.paidPence,
        pricing: cards.pricing,
      })
      .from(collectionItems)
      .innerJoin(cards, eq(collectionItems.cardId, cards.id));

    const byUser = new Map<
      string,
      { totalAvgPence: number; totalPaidPence: number; totalCards: number }
    >();
    for (const r of allOwned) {
      const curr = byUser.get(r.userId) ?? {
        totalAvgPence: 0,
        totalPaidPence: 0,
        totalCards: 0,
      };
      const unit = resolveCardPriceRange(r.pricing, r.variant);
      if (unit?.avgGbp !== null && unit?.avgGbp !== undefined) {
        curr.totalAvgPence += Math.round(unit.avgGbp * 100) * r.quantity;
      }
      if (r.paidPence !== null && r.paidPence !== undefined) {
        curr.totalPaidPence += r.paidPence * r.quantity;
      }
      curr.totalCards += r.quantity;
      byUser.set(r.userId, curr);
    }

    for (const [userId, snap] of byUser.entries()) {
      if (snap.totalCards <= 0) continue;
      await db
        .insert(collectionValueSnapshots)
        .values({
          userId,
          snapshotDate: today,
          totalAvgPence: snap.totalAvgPence,
          totalPaidPence: snap.totalPaidPence,
          totalCards: snap.totalCards,
        })
        .onConflictDoUpdate({
          target: [
            collectionValueSnapshots.userId,
            collectionValueSnapshots.snapshotDate,
          ],
          set: {
            totalAvgPence: snap.totalAvgPence,
            totalPaidPence: snap.totalPaidPence,
            totalCards: snap.totalCards,
          },
        });
    }

    // Record per-card UK GBP price history for owned & wishlisted cards (powers trend sparklines!)
    const trackedCards = await db
      .select({ id: cards.id, pricing: cards.pricing })
      .from(cards)
      .where(
        sql`${cards.pricing} IS NOT NULL AND (
          EXISTS (SELECT 1 FROM collection_items ci WHERE ci.card_id = ${cards.id})
          OR EXISTS (SELECT 1 FROM wishlist_items wi WHERE wi.card_id = ${cards.id})
        )`
      )
      .limit(2000);

    for (const tc of trackedCards) {
      const range = resolveCardPriceRange(tc.pricing, "normal");
      if (range?.avgGbp === null || range?.avgGbp === undefined) continue;
      await db
        .insert(cardPriceHistory)
        .values({
          cardId: tc.id,
          snapshotDate: today,
          avgPence: Math.round(range.avgGbp * 100),
          lowPence: range.lowGbp !== null ? Math.round(range.lowGbp * 100) : null,
          highPence:
            range.highGbp !== null ? Math.round(range.highGbp * 100) : null,
        })
        .onConflictDoUpdate({
          target: [cardPriceHistory.cardId, cardPriceHistory.snapshotDate],
          set: {
            avgPence: Math.round(range.avgGbp * 100),
            lowPence:
              range.lowGbp !== null ? Math.round(range.lowGbp * 100) : null,
            highPence:
              range.highGbp !== null ? Math.round(range.highGbp * 100) : null,
          },
        });
    }
  } catch (err) {
    console.warn("[sync:snapshots] Snapshot warning:", String(err));
  }

  // Bust in-memory scanner fingerprint cache so newly indexed cards scan immediately
  invalidateFingerprintCache();

  return stats;
}
