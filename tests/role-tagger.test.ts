import { describe, expect, it } from "vitest";
import { computeRoleTags, hasRuleBox } from "@/lib/role-tagger";

describe("Mechanical Role Tagger", () => {
  it("identifies Draw Supporters, Gust, and Rule Box Pokemon", () => {
    const ionoTags = computeRoleTags({
      name: "Iono",
      supertype: "Trainer",
      subtypes: ["Supporter"],
      rulesText:
        "Each player shuffles their hand and puts it on the bottom of their deck. Draw cards equal to remaining Prize cards.",
    });
    expect(ionoTags).toContain("supporter");
    expect(ionoTags).toContain("hand_disruption");

    const bossTags = computeRoleTags({
      name: "Boss's Orders",
      supertype: "Trainer",
      subtypes: ["Supporter"],
      rulesText: "Switch 1 of your opponent's Benched Pokemon with their Active Pokemon.",
    });
    expect(bossTags).toContain("gust");

    const zardTags = computeRoleTags({
      name: "Charizard ex",
      supertype: "Pokemon",
      subtypes: ["Stage 2", "ex"],
      abilities: [
        {
          name: "Infernal Reign",
          type: "Ability",
          effect:
            "Search your deck for up to 3 Basic Fire Energy cards and attach them to your Pokemon.",
        },
      ],
    });
    expect(hasRuleBox({ name: "Charizard ex", subtypes: ["Stage 2", "ex"] })).toBe(true);
    expect(zardTags).toContain("rule_box");
    expect(zardTags).toContain("energy_accel");
    expect(zardTags).toContain("stage_2");
  });
});
