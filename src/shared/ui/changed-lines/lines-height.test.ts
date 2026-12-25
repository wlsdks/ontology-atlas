import { expect, it } from "vitest";

import type { ChangedLine } from "./changed-lines";
import { linesHeight } from "./lines-height";

const line = (text: string): ChangedLine => ({ kind: "added", old: null, new: 1, pieces: [{ text, marked: false }] });

it("counts the rows a line wraps into, an empty line and a gap as one", () => {
  expect(linesHeight([line(""), line("a".repeat(80)), line("a".repeat(81))], 80)).toBe(4 * 22);
  expect(linesHeight([{ kind: "gap", old: null, new: null, pieces: [] }], 80)).toBe(22);
});

it("counts Hangul and Han as two letters wide", () => {
  expect(linesHeight([line("가".repeat(41))], 80)).toBe(2 * 22);
  expect(linesHeight([line("a")], 80, 18)).toBe(18);
  expect(linesHeight([line("漢".repeat(40))], 80)).toBe(22);
});
