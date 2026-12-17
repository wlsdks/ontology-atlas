import { describe, expect, it } from "vitest";
import { resolveEvidenceStates } from "@/shared/lib/git/evidence-states";
import type { HexEvidenceState } from "../../render/hex-board";
import { CHECK_FIRST_LIMIT, rankCheckFirst, tallyTrust } from "./trust-board";

const DOC = "2026-09-10T00:00:00Z";
const CHANGES = new Map([
  ["capabilities/a.md", { exists: true, lastChangedAt: DOC }],
  ["src/moved.ts", { exists: true, lastChangedAt: "2026-09-12T00:00:00Z" }],
  ["src/still.ts", { exists: true, lastChangedAt: "2026-09-01T00:00:00Z" }],
  ["src/gone.ts", { exists: false, lastChangedAt: "2026-09-01T00:00:00Z" }],
  ["src/folder", { exists: true, isDir: true, lastChangedAt: "2026-09-15T00:00:00Z" }],
]);

/** The map's evidence states as `useMapEvidenceStates` builds them: missing reads as stale. */
function mapStates(resolved: ReturnType<typeof resolveEvidenceStates>): Map<string, HexEvidenceState> {
  const states = new Map<string, HexEvidenceState>();
  for (const id of resolved.current) states.set(id, "current");
  for (const id of [...resolved.stale, ...resolved.missing]) states.set(id, "stale");
  return states;
}

describe("trust board tally", () => {
  it("counts each capability once and agrees with the server's verdict counts", () => {
    const concepts = [
      { id: "match", docPath: "capabilities/a.md", evidencePaths: ["src/still.ts"] },
      { id: "moved", docPath: "capabilities/a.md", evidencePaths: ["src/moved.ts"] },
      { id: "gone", docPath: "capabilities/a.md", evidencePaths: ["src/gone.ts"] },
      { id: "folder", docPath: "capabilities/a.md", evidencePaths: ["src/folder"] },
      { id: "nothing", docPath: "capabilities/a.md", evidencePaths: [] },
    ];
    const resolved = resolveEvidenceStates(concepts, CHANGES);
    const tally = tallyTrust(concepts.map((c) => c.id), mapStates(resolved), true);
    // validate_vault counts stale and missing as changed code and the rest as not compared.
    expect(tally).toEqual({
      matches: resolved.current.size,
      changed: resolved.stale.size + resolved.missing.size,
      unchecked: resolved.unknown.size,
    });
    expect(tally.matches + tally.changed + tally.unchecked).toBe(concepts.length);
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
