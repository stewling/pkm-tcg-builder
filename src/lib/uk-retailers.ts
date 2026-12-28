export interface UkRetailerLink {
  id: string;
  name: string;
  shortName: string;
  url: string;
}

export interface UkCardSearchInput {
  name: string;
  localId?: string | null;
  setName?: string | null;
  ptcgoCode?: string | null;
}

function buildQuery(card: UkCardSearchInput, includeSet = true): string {
  const parts: string[] = [card.name.trim()];
  if (card.localId) {
    parts.push(card.localId.trim());
  }
  if (includeSet && card.setName) {
    parts.push(card.setName.trim());
  }
  return parts.filter(Boolean).join(" ");
}

/**
 * Generates direct search URLs to major UK Pokemon TCG singles marketplaces & shops.
 */
export function getUkRetailerLinks(card: UkCardSearchInput): UkRetailerLink[] {
  const fullQuery = buildQuery(card, true);
  const compactQuery = buildQuery(card, false);
  const encodedFull = encodeURIComponent(fullQuery);
  const encodedCompact = encodeURIComponent(compactQuery);
  const encodedEbay = encodeURIComponent(`pokemon card ${fullQuery}`);

  return [
    {
      id: "cardmarket",
      name: "Cardmarket (UK/EU)",
      shortName: "Cardmarket",
      url: `https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${encodedCompact}`,
    },
    {
      id: "chaoscards",
      name: "Chaos Cards",
      shortName: "Chaos Cards",
      url: `https://www.chaoscards.co.uk/shop/search?q=${encodedFull}`,
    },
    {
      id: "magicmadhouse",
      name: "Magic Madhouse",
      shortName: "Magic Madhouse",
      url: `https://magicmadhouse.co.uk/search?search_query=${encodedFull}`,
    },
    {
      id: "totalcards",
      name: "Total Cards",
      shortName: "Total Cards",
      url: `https://totalcards.net/search?q=${encodedFull}`,
    },
    {
      id: "zatu",
      name: "Zatu Games",
      shortName: "Zatu",
      url: `https://www.board-game.co.uk/search-results/?query=${encodedFull}`,
    },
    {
      id: "ebayuk",
      name: "eBay UK",
      shortName: "eBay UK",
      url: `https://www.ebay.co.uk/sch/i.html?_nkw=${encodedEbay}&LH_PrefLoc=1`,
    },
  ];
}
