import { describe, expect, it } from "vitest";
import { getUkRetailerLinks } from "@/lib/uk-retailers";

describe("UK Singles Retailer Link Builder", () => {
  it("generates all 6 major UK singles retailer search URLs cleanly", () => {
    const links = getUkRetailerLinks({
      name: "Charizard ex",
      localId: "125",
      setName: "Obsidian Flames",
      ptcgoCode: "OBF",
    });

    expect(links).toHaveLength(6);
    const ids = links.map((l) => l.id);
    expect(ids).toEqual([
      "cardmarket",
      "chaoscards",
      "magicmadhouse",
      "totalcards",
      "zatu",
      "ebayuk",
    ]);

    for (const link of links) {
      expect(link.url).toMatch(/^https:\/\//);
      expect(link.url).toContain("Charizard%20ex");
    }
    expect(links.find((l) => l.id === "ebayuk")?.url).toContain("LH_PrefLoc=1");
  });
});
