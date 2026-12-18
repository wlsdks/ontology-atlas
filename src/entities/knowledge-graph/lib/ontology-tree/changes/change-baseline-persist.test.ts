import { describe, expect, it } from "vitest";
import { baselineMatchesGraph, readBaseline, readFirstForm } from "./change-baseline-persist";

const STORED = {
  v: 2, takenAt: 1234, ids: ["a", "b", "c", "z"], sigs: [1, 2, 3], kinds: ["capability"], kindOf: [0, 0, -1], types: ["contains"], edges: [0, 1, 0, 0, 3, 0],
};
const FIRST = { v: 1, takenAt: 7, nodeSigs: [["a", "capability\u0001a"]], nodeKinds: [["a", "capability"]], edgeKeys: ["a\u0001b\u0001contains"] };
const ids = (...names: string[]) => names.map((id) => ({ id }));

describe("change-baseline-persist: what a stored baseline may be read as", () => {
  it("reads a stored baseline as it was written, an end that is no concept included", () => {
    expect(readBaseline(JSON.stringify(STORED))).toEqual(STORED);
  });

  it("returns null for corrupt, null or unknown-version input", () => {
    const broken: Record<string, unknown>[] = [
      { v: 3 }, { takenAt: "1" }, { ids: ["a"] }, { sigs: [1.5, 2, 3] }, { sigs: [-1, 2, 3] }, { kindOf: [0] }, { kindOf: [0, 0, 1] },
      { edges: [0, 99, 0] }, { edges: [0, 1] }, { edges: [0, 1, 2] }, { edges: [0, 1, 1] }, { types: undefined },
    ];
    for (const change of broken) expect(readBaseline(JSON.stringify({ ...STORED, ...change })), JSON.stringify(change)).toBeNull();
    for (const raw of [null, "", "not json", "{}", "3", "null"]) expect(readBaseline(raw)).toBeNull();
    expect(readBaseline(JSON.stringify(FIRST))).toBeNull();
  });

  it("reads the first stored form for Rust to renew, and nothing else as it", () => {
    const { v: _v, ...first } = FIRST;
    void _v;
    expect(readFirstForm(JSON.stringify(FIRST))).toEqual(first);
    expect(readFirstForm(JSON.stringify({ ...FIRST, nodeSigs: "x" }))).toBeNull();
    expect(readFirstForm(JSON.stringify(STORED))).toBeNull();
    expect(readFirstForm(null)).toBeNull();
  });
});

describe("change-baseline-persist: baselineMatchesGraph (overlap scope guard)", () => {
  const baseline = readBaseline(JSON.stringify(STORED))!;

  it.each([
    ["the same vault", ids("a", "b", "c"), true],
    ["only added concepts", ids("a", "b", "c", "d", "e"), true],
    ["at least half the concepts", ids("a", "b"), true],
    ["under half the concepts", ids("a"), false],
    ["an end that was no concept", ids("a", "z"), false],
    ["a different vault", ids("x", "y"), false],
  ])("%s: %s", (_name, nodes, expected) => {
    expect(baselineMatchesGraph(baseline, nodes)).toBe(expected);
  });

  it("returns false for an empty baseline", () => {
    expect(baselineMatchesGraph({ ...baseline, ids: [], sigs: [], kindOf: [], edges: [] }, ids("a"))).toBe(false);
  });
});
