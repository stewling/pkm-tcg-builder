import { describe, expect, it } from "vitest";
import { buildXlsxWorkbook } from "@/lib/xlsx-export";

describe("Zero-Dependency Excel (.xlsx) Workbook Exporter", () => {
  it("builds a valid OOXML ZIP archive with worksheet entries and GBP formatting", () => {
    const buf = buildXlsxWorkbook([
      {
        name: "My Collection",
        headers: ["Card Name", "Quantity", "Est. Avg (GBP)", "Favourite"],
        currencyCols: [2],
        rows: [
          ["Charizard ex & Friends", 2, 14.5, true],
          ["Ditto <Promo>", 1, 3.25, false],
        ],
      },
      {
        name: "Summary",
        headers: ["Metric", "Value"],
        rows: [["Total Cards", 3]],
      },
    ]);

    // ZIP local file header magic bytes "PK\x03\x04"
    expect(buf.subarray(0, 4).toString("hex")).toBe("504b0304");
    // ZIP end of central directory signature "PK\x05\x06"
    expect(buf.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06]))).toBe(true);
    // Contains required OOXML entry filenames in the ZIP headers
    const raw = buf.toString("latin1");
    expect(raw).toContain("[Content_Types].xml");
    expect(raw).toContain("xl/workbook.xml");
    expect(raw).toContain("xl/styles.xml");
    expect(raw).toContain("xl/worksheets/sheet1.xml");
    expect(raw).toContain("xl/worksheets/sheet2.xml");
  });
});
