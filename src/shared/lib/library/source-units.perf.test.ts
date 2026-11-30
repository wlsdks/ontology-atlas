import { describe, expect, it } from "vitest";

import { zipFile } from "../../../../tests/fixtures/source-passage-cases.mjs";
import { startWorkClock } from "../../../../tests/helpers/work-clock";
import { sourceUnits } from "./source-units";

/*
 * Timed, not counted: the splitter's steps are string searches and pattern matches inside its
 * markup scan, which expose no count; a search that runs to the end of the text from every
 * opening makes as many calls as a linear one. So each shape is timed at two sizes in one run:
 * four times the bytes cost about four times as long, and a quadratic scan sixteen.
 */
const SMALL_BYTES = 256 * 1024;
const LARGE_BYTES = 4 * SMALL_BYTES;

const workbook = { name: "xl/workbook.xml", text: '<sheet name="a" r:id="r1"/>' };
const encoded = (text: string) => new TextEncoder().encode(text);

describe("hostile document sources cost time linear in their size", () => {
  it.each([
    ["DOCX of unclosed paragraphs", "sources/a.docx", (bytes: number) => zipFile([{ name: "word/document.xml", text: "<w:p>".repeat(bytes / 5) }])],
    ["XLSX of unclosed shared strings", "sources/a.xlsx", (bytes: number) => zipFile([workbook, { name: "xl/sharedStrings.xml", text: "<si>".repeat(bytes / 4) }])],
    ["XLSX of unclosed rows", "sources/a.xlsx", (bytes: number) => zipFile([workbook, { name: "xl/worksheets/sheet1.xml", text: '<row r="1">'.repeat(bytes / 11) }])],
    ["XLSX of unclosed cells", "sources/a.xlsx", (bytes: number) => zipFile([workbook, { name: "xl/worksheets/sheet1.xml", text: `<row r="1">${'<c r="A1">'.repeat(bytes / 10)}</row>` }])],
    ["HTML of unclosed scripts", "sources/a.html", (bytes: number) => encoded("<script".repeat(bytes / 7))],
    ["HTML of bare angle brackets", "sources/a.html", (bytes: number) => encoded("<".repeat(bytes))],
  ] as Array<[string, string, (bytes: number) => Uint8Array]>)("splits %s in time near-linear in its size", (name, path, make) => {
    const fastest = (bytes: Uint8Array) => {
      sourceUnits(bytes, path);
      let best = Infinity;
      for (let run = 0; run < 3; run += 1) {
        const spent = startWorkClock();
        sourceUnits(bytes, path);
        best = Math.min(best, spent());
      }
      return best;
    };
    // A floor keeps sub-millisecond timer noise out of the ratio.
    const small = Math.max(fastest(make(SMALL_BYTES)), 0.5);
    const large = fastest(make(LARGE_BYTES));
    console.log(`[source-units perf] ${name}: ${small.toFixed(1)} ms, four times the bytes ${large.toFixed(1)} ms`);
    expect(large / small, `${name}: ${small.toFixed(1)} ms, then ${large.toFixed(1)} ms`).toBeLessThan(8);
  });

  it("refuses a workbook whose sheets share one entry's data instead of unpacking it once per name", () => {
    const bytes = zipFile([
      { name: "xl/workbook.xml", text: '<sheet name="a" r:id="r1"/><sheet name="b" r:id="r2"/><sheet name="c" r:id="r3"/>' },
      { name: "xl/worksheets/sheet1.xml", text: '<row r="1"></row>'.repeat(4096), store: true },
      { name: "xl/worksheets/sheet2.xml", aliasOf: "xl/worksheets/sheet1.xml" },
      { name: "xl/worksheets/sheet3.xml", aliasOf: "xl/worksheets/sheet1.xml" },
    ]);
    expect(() => sourceUnits(bytes, "sources/a.xlsx")).toThrow(/overlaps an entry already read/);
  });
});
