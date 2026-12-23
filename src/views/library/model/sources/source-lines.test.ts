import { describe, expect, it } from "vitest";

import type { SourceUnit } from "@/shared/lib/library/source-text-client";

import { lineCount, sourceLines } from "./source-lines";

const line = (number: number, text: string): SourceUnit => ({ anchor: `l${number}`, kind: "line", text });

describe("the lines of a source", () => {
  it("puts back the blank lines the reader left out, with their own numbers", () => {
    const lines = sourceLines([line(1, "# Refunds"), line(3, "Within 14 days.")]);
    expect(lines.map((one) => [one.address, one.text])).toEqual([["1", "# Refunds"], ["2", ""], ["3", "Within 14 days."]]);
    expect(lines[1]!.anchor).toBeNull();
    expect(lineCount(lines)).toBe(3);
  });

  it("does not draw a run of blank lines without end, and still counts them", () => {
    const lines = sourceLines([line(1, "first"), line(2_000_000, "last")]);
    expect(lines).toHaveLength(2);
    expect(lineCount(lines)).toBe(2_000_000);
  });

  it("names a worksheet once, at its first row", () => {
    const row = (sheet: string, anchor: string): SourceUnit => ({ anchor, kind: "row", text: "a", sheet });
    const lines = sourceLines([row("Fees", "s1r1"), row("Fees", "s1r4"), row("Rates", "s2r1")]);
    expect(lines.map((one) => [one.address, one.sheet])).toEqual([["1", "Fees"], ["4", undefined], ["1", "Rates"]]);
  });

  it("gives a paragraph no number, since its format has none", () => {
    expect(sourceLines([{ anchor: "h:fees", kind: "paragraph", text: "Cards.", heading: "Fees" }])[0]!.address).toBe("");
  });
});
