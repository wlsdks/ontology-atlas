import { describe, expect, it } from "vitest";
import type { HexEvidenceState } from "../../render/hex-board";
import { CHECK_FIRST_LIMIT, rankCheckFirst, tallyTrust } from "./trust-board";

describe("trust board tally", () => {
  it("counts each capability once, and one the evidence says nothing of as not compared", () => {
    const states = new Map<string, HexEvidenceState>([["match", "current"], ["moved", "stale"], ["gone", "stale"], ["elsewhere", "stale"]]);
    expect(tallyTrust(["match", "moved", "gone", "folder", "nothing"], states, true)).toEqual({ matches: 1, changed: 2, unchecked: 2 });
  });

  it("counts every tile as not compared while the evidence was not measured", () => {
    const states = new Map<string, HexEvidenceState>([["a", "current"], ["b", "stale"]]);
    expect(tallyTrust(["a", "b", "c"], states, false)).toEqual({ matches: 0, changed: 0, unchecked: 3 });
  });
});

describe("check first", () => {
  const capability = (id: string, name = id) => ({ id, name });

  it("ranks changed tiles by direct dependents, then by name, and stops at the limit", () => {
    const capabilities = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => capability(id, `Name ${id}`));
    const states = new Map<string, HexEvidenceState>(capabilities.map((c) => [c.id, c.id === "h" ? "current" : "stale"]));
    const dependents = new Map([["h", 9], ["g", 4], ["b", 2], ["c", 2], ["a", 1]]);
    const ranked = rankCheckFirst(capabilities, states, true, dependents);
    expect(ranked).toEqual(["g", "b", "c", "a", "d"]);
    expect(ranked).toHaveLength(CHECK_FIRST_LIMIT);
  });

  it("numbers nothing when no code changed or nothing was measured", () => {
    const capabilities = [capability("a"), capability("b")];
    const current = new Map<string, HexEvidenceState>([["a", "current"], ["b", "unknown"]]);
    expect(rankCheckFirst(capabilities, current, true, new Map())).toEqual([]);
    const stale = new Map<string, HexEvidenceState>([["a", "stale"]]);
    expect(rankCheckFirst(capabilities, stale, false, new Map())).toEqual([]);
  });
});
