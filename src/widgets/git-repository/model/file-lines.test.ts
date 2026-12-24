import { describe, expect, it } from "vitest";

import type { GitFileLines } from "@/shared/lib/git/repository/changes";

import { filesToAsk, isAwaited, isFolded, isStale, type LinesState } from "./file-lines";
import type { PaneFile } from "./pane-file";

const file = (path: string, more: Partial<PaneFile> = {}): PaneFile => ({
  path, oldPath: null, change: "modified", stamp: "one", added: 1, removed: 0, folded: false, hasLines: true, isSecret: false, row: null, ...more,
});
const answer = (path: string, stamp: string, content: GitFileLines["content"] = { form: "lines", lines: [] }): GitFileLines => ({
  path, stamp, changed: 1, shown: 1, content,
});
const state = (more: Partial<LinesState> = {}): LinesState => ({ held: new Map(), opened: new Set(), seen: new Map(), listReadAtMs: 10, ...more });
const readAs = (path: string, stamp: string, landedAtMs: number): LinesState["seen"] => new Map([[path, { stamp, landedAtMs }]]);
const held = (path: string, stamp: string, landedAtMs: number, content?: GitFileLines["content"]) =>
  new Map([[path, { answer: answer(path, stamp, content), landedAtMs }]]);

describe("which files' lines are asked for", () => {
  it("asks only for files with lines, twenty at a time, nearest first", () => {
    const near = [file(".env", { hasLines: false }), ...Array.from({ length: 30 }, (_, i) => file(`f${i}`))];
    expect(filesToAsk(near, state())).toEqual(Array.from({ length: 20 }, (_, i) => `f${i}`));
  });

  it("asks for a folded file once it is opened", () => {
    const long = file("long.ts", { folded: true });
    expect(filesToAsk([long], state())).toEqual([]);
    expect(filesToAsk([long], state({ opened: new Set(["long.ts"]) }))).toEqual(["long.ts"]);
    // It grew long between the two reads: the answer says so, and the press asks again.
    const grown = { held: held("a", "one", 5, { form: "none", why: "folded" }) };
    expect(isFolded(file("a"), state(grown))).toBe(true);
    expect(filesToAsk([file("a")], state({ ...grown, opened: new Set(["a"]) }))).toEqual(["a"]);
  });
});

describe("lines of an earlier state", () => {
  it("are renewed while nobody has read them, and marked once somebody has", () => {
    const earlier = { held: held("a", "zero", 5) };
    expect(filesToAsk([file("a")], state(earlier))).toEqual(["a"]);
    expect(isStale(file("a"), state(earlier))).toBe(false);

    const read = state({ ...earlier, seen: readAs("a", "zero", 5) });
    expect(filesToAsk([file("a")], read)).toEqual([]);
    expect(isStale(file("a"), read)).toBe(true);
  });

  it("are not called old by a list that was read before them", () => {
    const newer = state({ held: held("a", "two", 20), seen: readAs("a", "two", 20) });
    expect(isStale(file("a"), newer)).toBe(false);
    expect(isStale(file("a"), { ...newer, listReadAtMs: 30 })).toBe(true);
    expect(isStale(file("a", { stamp: "two" }), { ...newer, listReadAtMs: 30 })).toBe(false);
  });

  it("are missed also when they were read on an earlier visit, and wait there for the press", () => {
    const back = state({ seen: readAs("a", "zero", 5) });
    expect(isStale(file("a"), back)).toBe(true);
    expect(isAwaited(file("a"), back)).toBe(false);
    expect(filesToAsk([file("a"), file("b")], back)).toEqual(["b"]);
    // Unchanged since, its lines come by themselves; newer ones than those read are never taken for them.
    const same = state({ seen: readAs("a", "one", 5) });
    expect(filesToAsk([file("a")], same)).toEqual(["a"]);
    expect(isStale(file("a"), { ...same, held: held("a", "two", 20) })).toBe(true);
    // Opened by hand, a long file shows what it holds now, marked.
    const long = file("a", { folded: true });
    expect(filesToAsk([long], back)).toEqual([]);
    expect(filesToAsk([long], { ...back, opened: new Set(["a"]) })).toEqual(["a"]);
  });

  it("never happen to a past commit", () => {
    const past = new Map([["a", { answer: { ...answer("a", ""), stamp: null }, landedAtMs: 0 }]]);
    expect(isStale(file("a", { stamp: null }), state({ held: past, seen: readAs("a", "one", 0) }))).toBe(false);
  });
});
