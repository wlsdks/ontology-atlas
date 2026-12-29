import { expect, it } from "vitest";

import type { GitFileLines } from "@/shared/lib/git/repository/changes";

import type { LinesState } from "../model/file-lines";
import type { PaneFile } from "../model/pane-file";
import { FILE_GAP, FILE_HEADING_HEIGHT, fileHeight } from "./pane-height";

/** The heading, the box's two borders and the way to the next one. */
const BOX = FILE_HEADING_HEIGHT + 2 + FILE_GAP;
/** With the room over and under the lines. */
const FRAME = BOX + 12;
const file = (more: Partial<PaneFile> = {}): PaneFile => ({
  path: "a.ts", oldPath: null, change: "modified", stamp: "1", added: 3, removed: 1, folded: false, hasLines: true, isSecret: false, row: null, ...more,
});
const state = (content?: GitFileLines["content"]): LinesState => ({
  held: new Map(content ? [["a.ts", { answer: { path: "a.ts", stamp: "1", changed: 4, shown: 4, content }, landedAtMs: 1 }]] : []),
  opened: new Set(), seen: new Map(), listReadAtMs: 0,
});

it("guesses a file's height from its counts until its lines are here, then goes by the lines", () => {
  expect(fileHeight(file(), state(), 80)).toBe(FRAME + 10 * 22);
  const line = { kind: "same" as const, old: 1, new: 1, pieces: [{ text: "x".repeat(100), marked: false }] };
  expect(fileHeight(file(), state({ form: "lines", lines: [line, line] }), 80)).toBe(FRAME + 4 * 22);
});

it("gives a file without lines its heading, and one sentence where it says why", () => {
  const sentence = fileHeight(file({ folded: true, added: 12_480 }), state(), 80);
  expect(sentence).toBe(BOX + 42);
  expect(fileHeight(file({ hasLines: false, isSecret: true }), state(), 80)).toBe(sentence);
  expect(fileHeight(file(), state({ form: "none", why: "unreadable" }), 80)).toBe(sentence);
  expect(fileHeight(file({ hasLines: false }), state(), 80)).toBe(BOX);
});

it("leaves a file that was folded away its heading alone", () => {
  expect(fileHeight(file({ added: 400 }), state(), 80, true)).toBe(BOX);
});
