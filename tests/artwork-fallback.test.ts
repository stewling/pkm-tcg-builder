import { describe, expect, it } from "vitest";
import {
  isMismatchedLimitlessUrl,
  isSafeForLimitlessCdnFallback,
  resolveLimitlessPromoCdnUrls,
} from "@/lib/sync/catalog-sync";
import { matchCardNameToDexIds } from "@/lib/pokedex";

describe("Artwork Fallback & Exact Species Guards", () => {
  it("blocks Limitless CDN numeric fallback on prefix-numbered and subset cards like GG22, TG05, SV042", () => {
    expect(
      isSafeForLimitlessCdnFallback("Crown Zenith Galarian Gallery", "GG22")
    ).toBe(false);
    expect(
      isSafeForLimitlessCdnFallback("Brilliant Stars Trainer Gallery", "TG05")
    ).toBe(false);
    expect(
      isSafeForLimitlessCdnFallback("Shining Fates Shiny Vault", "SV042")
    ).toBe(false);
    expect(
      isSafeForLimitlessCdnFallback("30th Classic Collection", "004")
    ).toBe(false);
    expect(
      isSafeForLimitlessCdnFallback("Crown Zenith", "GG22")
    ).toBe(false);

    // Purely numeric standard main-set card IS safe
    expect(isSafeForLimitlessCdnFallback("Crown Zenith", "022")).toBe(true);
    expect(isSafeForLimitlessCdnFallback("Scarlet & Violet", "125")).toBe(true);
  });

  it("detects polluted Limitless CDN URLs on subset/prefix cards for automatic self-healing", () => {
    expect(
      isMismatchedLimitlessUrl(
        "https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci/CRZ/CRZ_022_R_EN_SM.png",
        "Crown Zenith Galarian Gallery",
        "GG22"
      )
    ).toBe(true);

    // Genuine main-set card from Limitless CDN is NOT flagged
    expect(
      isMismatchedLimitlessUrl(
        "https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci/CRZ/CRZ_022_R_EN_SM.png",
        "Crown Zenith",
        "022"
      )
    ).toBe(false);

    // Real PokemonTCG CDN URL for Ditto GG22 is NOT flagged
    expect(
      isMismatchedLimitlessUrl(
        "https://images.pokemontcg.io/swsh12pt5gg/GG22.png",
        "Crown Zenith Galarian Gallery",
        "GG22"
      )
    ).toBe(false);

    // Dedicated MEP / SVP Black Star Promo Limitless CDN URLs ARE valid and NOT flagged
    expect(
      isMismatchedLimitlessUrl(
        "https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci/MEP/MEP_053_R_EN_SM.png",
        "MEP Black Star Promos",
        "053"
      )
    ).toBe(false);
  });

  it("resolves dedicated Black Star Promo Limitless CDN URLs for MEP, SVP, and SWSH promos", () => {
    const mep = resolveLimitlessPromoCdnUrls({
      setId: "mep",
      setName: "MEP Black Star Promos",
      ptcgoCode: "",
      localId: "53",
    });
    expect(mep?.smallUrl).toBe(
      "https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci/MEP/MEP_053_R_EN_SM.png"
    );
    expect(mep?.largeUrl).toBe(
      "https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci/MEP/MEP_053_R_EN_LG.png"
    );

    const svp = resolveLimitlessPromoCdnUrls({
      setId: "svp",
      setName: "SVP Black Star Promos",
      ptcgoCode: "PR-SV",
      localId: "044",
    });
    expect(svp?.smallUrl).toBe(
      "https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci/SVP/SVP_044_R_EN_SM.png"
    );

    const swsh = resolveLimitlessPromoCdnUrls({
      setId: "swshp",
      setName: "SWSH Black Star Promos",
      ptcgoCode: "PR-SW",
      localId: "SWSH001",
    });
    expect(swsh?.smallUrl).toBe(
      "https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci/PR-SW/PR-SW_001_R_EN_SM.png"
    );

    // Must never resolve for Galarian Gallery / Classic Collection subsets
    expect(
      resolveLimitlessPromoCdnUrls({
        setId: "swsh12pt5gg",
        setName: "Crown Zenith Galarian Gallery",
        ptcgoCode: "CRZ",
        localId: "GG22",
      })
    ).toBeNull();
  });

  it("never matches Mewtwo cards under Mew (#0151) while keeping true Mew & Tag Team cards", () => {
    expect(matchCardNameToDexIds("Mewtwo", "Pokemon")).toEqual([150]);
    expect(matchCardNameToDexIds("Mewtwo ex", "Pokemon")).toEqual([150]);
    expect(matchCardNameToDexIds("Mew", "Pokemon")).toEqual([151]);
    expect(matchCardNameToDexIds("Mew ex", "Pokemon")).toEqual([151]);
    expect(matchCardNameToDexIds("Mew VMAX", "Pokemon")).toEqual([151]);
    expect(matchCardNameToDexIds("Mewtwo & Mew-GX", "Pokemon")).toEqual([
      150, 151,
    ]);
  });
});
