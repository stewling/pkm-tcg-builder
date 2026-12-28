import { describe, expect, it } from "vitest";
import { parseOcrFields, snapOcrNameToPokemon } from "@/lib/scanner/ocr";

describe("Local OCR Pokemon Dictionary Snapping & Set Code Parsing", () => {
  it("snaps noisy OCR header text to exact Pokemon species and preserves form prefixes", () => {
    expect(snapOcrNameToPokemon("Aer eee Heat Rotom ex 190")).toBe(
      "Heat Rotom ex"
    );
    expect(snapOcrNameToPokemon("STAGE 2 Chande1ure HP 150")).toBe("Chandelure");
    expect(snapOcrNameToPokemon("BASIC P1kachu 70")).toBe("Pikachu");
    expect(snapOcrNameToPokemon("BASIC W1shiwashi HP 30")).toBe("Wishiwashi");
    expect(snapOcrNameToPokemon("STAGE 2 Gren1nja HP 300")).toBe("Greninja");
  });

  it("extracts set code, collector number, set total, and HP from header/footer text", () => {
    const parsed = parseOcrFields(
      "BASIC Heat Rotom ex HP 190",
      "Illus. 5ban Graphics  J  DLR EN  119/103"
    );
    expect(parsed.guessedName).toBe("Heat Rotom ex");
    expect(parsed.guessedHp).toBe(190);
    expect(parsed.guessedSetCode).toBe("DLR");
    expect(parsed.guessedNumber).toBe("119");
    expect(parsed.guessedSetTotal).toBe("103");
  });
});
