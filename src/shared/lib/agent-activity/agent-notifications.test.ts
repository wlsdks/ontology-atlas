import { describe, expect, it } from "vitest";
import { AGENT_TURN_LIMIT, mergeNotices, risenVaultProblems, type FolderNotice } from "./agent-notifications";

describe("mergeNotices", () => {
  const make = (id: string, at: number): FolderNotice => ({ id, taskId: "task:1", kind: "domain-added", at, node: null });

  it("newest first, duplicate ids collapse to one", () => {
    const merged = mergeNotices([make("a", 1), make("b", 3)], [make("b", 3), make("c", 2)]);
    expect(merged.map(({ id }) => id)).toEqual(["b", "c", "a"]);
  });

  it("never exceeds the cap, because the list is not a substitute for the audit log", () => {
    const many = Array.from({ length: AGENT_TURN_LIMIT + 20 }, (_, i) => make(`n${i}`, i));
    expect(mergeNotices(many)).toHaveLength(AGENT_TURN_LIMIT);
  });
});

describe("risenVaultProblems", () => {
  it("reports only what rose between two exact readings", () => {
    const before = { unresolvedEdges: 1, dependencyCycles: 4 };
    expect(risenVaultProblems(before, { unresolvedEdges: 3, dependencyCycles: 2 })).toEqual({
      unresolvedEdges: 2,
      dependencyCycles: 0,
    });
    expect(risenVaultProblems(before, before)).toBeNull();
  });

  it("reports a rise to a partial cycle count as a floor", () => {
    const after = { unresolvedEdges: 0, dependencyCycles: 500, dependencyCyclesPartial: true };
    expect(risenVaultProblems({ unresolvedEdges: 0, dependencyCycles: 3 }, after)).toEqual({
      unresolvedEdges: 0,
      dependencyCycles: 497,
      dependencyCyclesPartial: true,
    });
  });

  it("reads no cycle rise after a partial baseline", () => {
    const before = { unresolvedEdges: 0, dependencyCycles: 500, dependencyCyclesPartial: true };
    expect(risenVaultProblems(before, { unresolvedEdges: 0, dependencyCycles: 900 })).toBeNull();
  });
});
