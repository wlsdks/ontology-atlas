import { describe, expect, it } from "vitest";
import type { ConstellationCandidate, SavedConstellation } from "@/features/saved-constellations";
import { recentConceptSets } from "./recent-concept-sets";

const candidate = (uid: string, mapId: string): ConstellationCandidate => ({
  uid, mergedUids: [], mapId, lastKnownPath: `${mapId}.md`, label: mapId, kind: "capability",
});

const saved = (id: string, order: number, updatedAt: string | undefined, uids: string[]): SavedConstellation => ({
  folder: { id, name: id, parentId: null, order, presentation: "constellation", updatedAt },
  items: uids.map((uid, index) => ({
    id: `${id}-${index}`, folderId: id, order: index, label: uid,
    target: { kind: "ontology", uid, lastKnownPath: `${uid}.md` },
  })),
});

describe("recentConceptSets", () => {
  it("lists the most recently saved sets first and stops at the limit", () => {
    const sets = [
      saved("old", 0, "2026-11-01T00:00:00.000Z", []),
      saved("newest", 1, "2026-12-08T00:00:00.000Z", []),
      saved("undated", 2, undefined, []),
      saved("middle", 3, "2026-12-01T00:00:00.000Z", []),
    ];
    expect(recentConceptSets(sets, [], 2).map((entry) => entry.saved.folder.id)).toEqual(["newest", "middle"]);
  });

  it("keeps folder order among sets without a date", () => {
    const sets = [saved("second", 1, undefined, []), saved("first", 0, undefined, [])];
    expect(recentConceptSets(sets, [], 2).map((entry) => entry.saved.folder.id)).toEqual(["first", "second"]);
  });

  it("counts only the members still on the map, by their map id", () => {
    const sets = [saved("set", 0, undefined, ["a", "gone", "b"])];
    const [entry] = recentConceptSets(sets, [candidate("a", "capabilities/a"), candidate("b", "capabilities/b")], 2);
    expect([...entry.memberSlugs]).toEqual(["capabilities/a", "capabilities/b"]);
  });
});
