import { describe, expect, it } from "vitest";
import {
  matchCardNameToDexIds,
  NATIONAL_POKEDEX,
  POKEDEX_GENERATIONS,
} from "@/lib/pokedex";

describe("National Pokédex TCG Card Matching", () => {
  it("contains all 1,025 Pokémon across Generations 1 to 9", () => {
    expect(NATIONAL_POKEDEX.length).toBe(1025);
    expect(NATIONAL_POKEDEX[0]).toEqual({
      dexId: 1,
      name: "Bulbasaur",
      generation: 1,
    });
    expect(NATIONAL_POKEDEX[1024]).toEqual({
      dexId: 1025,
      name: "Pecharunt",
      generation: 9,
    });
    const genTotal = POKEDEX_GENERATIONS.reduce((s, g) => s + g.total, 0);
    expect(genTotal).toBe(1025);
  });

  it("matches modern ex/V/VSTAR/regional/trainer Pokemon without false substring collisions", () => {
    expect(matchCardNameToDexIds("Charizard ex", "Pokemon")).toEqual([6]);
    expect(matchCardNameToDexIds("Mewtwo VSTAR", "Pokemon")).toEqual([150]);
    expect(matchCardNameToDexIds("Mew ex", "Pokemon")).toEqual([151]);
    expect(matchCardNameToDexIds("Porygon-Z", "Pokemon")).toEqual([474]);
    expect(matchCardNameToDexIds("Porygon2", "Pokemon")).toEqual([233]);
    expect(matchCardNameToDexIds("Porygon", "Pokemon")).toEqual([137]);
    expect(matchCardNameToDexIds("Iono's Bellibolt ex", "Pokemon")).toEqual([939]);
    expect(matchCardNameToDexIds("Team Rocket's Mewtwo ex", "Pokemon")).toEqual([150]);
    expect(matchCardNameToDexIds("Galarian Farfetch'd V", "Pokemon")).toEqual([83]);
    expect(matchCardNameToDexIds("Mr. Mime", "Pokemon")).toEqual([122]);
    expect(matchCardNameToDexIds("Mime Jr.", "Pokemon")).toEqual([439]);
    expect(matchCardNameToDexIds("Ho-Oh V", "Pokemon")).toEqual([250]);
    expect(matchCardNameToDexIds("Flabebe", "Pokemon")).toEqual([669]);
    expect(matchCardNameToDexIds("Teal Mask Ogerpon ex", "Pokemon")).toEqual([1017]);
    expect(matchCardNameToDexIds("Bloodmoon Ursaluna ex", "Pokemon")).toEqual([901]);
    expect(matchCardNameToDexIds("Iron Valiant ex", "Pokemon")).toEqual([1006]);
    expect(matchCardNameToDexIds("Heat Rotom ex", "Pokemon")).toEqual([479]);
  });

  it("handles Nidoran gender symbols and Tag Team / LEGEND duo cards", () => {
    expect(matchCardNameToDexIds("Nidoran ♀", "Pokemon")).toEqual([29]);
    expect(matchCardNameToDexIds("Nidoran♂", "Pokemon")).toEqual([32]);
    expect(matchCardNameToDexIds("Pikachu & Zekrom-GX", "Pokemon")).toEqual([25, 644]);
    expect(matchCardNameToDexIds("Darkrai & Cresselia LEGEND", "Pokemon")).toEqual([488, 491]);
  });

  it("never counts Trainer or Energy cards as caught Pokemon", () => {
    expect(matchCardNameToDexIds("Professor's Research", "Trainer")).toEqual([]);
    expect(matchCardNameToDexIds("Pikachu's Adventure", "Trainer")).toEqual([]);
    expect(matchCardNameToDexIds("Basic Fire Energy", "Energy")).toEqual([]);
  });
});
