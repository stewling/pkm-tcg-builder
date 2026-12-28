import { describe, expect, it } from "vitest";
import {
  isMismatchedLimitlessUrl,
  isSafeForLimitlessCdnFallback,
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
