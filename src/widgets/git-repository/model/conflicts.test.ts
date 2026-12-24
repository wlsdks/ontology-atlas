import { describe, expect, it } from "vitest";

import lines from "../../../../tests/fixtures/git-screen/git_conflict_lines.json";
import recorded from "../../../../tests/fixtures/git-screen/git_stopped.json";
import type { GitConflictPlace, GitStopped } from "@/shared/lib/git/repository/merge";
import { conflictWord, hasGap, isWithheld, openConflicts, showsText, takesASide } from "./conflicts";
import { sideNames } from "./side-names";

const stopped = (state: string) => recorded.find((each) => each.state === state)!.answer as GitStopped;
const file = (state: string, path: string) => stopped(state).files.find((each) => each.path === path)!;

describe("conflictWord", () => {
  it.each([
    ["every shape", "map/orders.md", "places"],
    ["every shape", "cover.png", "pickSide"],
    ["every shape", ".env", "pickSide"],
    ["every shape", "src/ours-gone.ts", "deletedHere"],
    ["every shape", "src/theirs-gone.ts", "deletedThere"],
    ["some settled", "src/both.ts", null],
    ["all settled", "src/both.ts", "ready"],
    ["all settled", "cover.png", "usesTheirs"],
    ["all settled", ".env", "usesOurs"],
    ["all settled", "src/ours-gone.ts", "fileKept"],
    ["all settled", "src/theirs-gone.ts", "fileDeleted"],
  ])("%s: %s says %s", (state, path, word) => {
    expect(conflictWord(file(state, path))).toBe(word);
  });
});

describe("a file held back", () => {
  it("is settled by its sides alone, and no text of it is asked for", () => {
    const secret = file("every shape", ".env");
    expect([isWithheld(secret), takesASide(secret), showsText(secret)]).toEqual([true, true, false]);
  });

  it("has no text to ask for when one side deleted it either", () => {
    expect(showsText({ ...file("every shape", "src/ours-gone.ts"), sides: { ours: null, theirs: null } })).toBe(false);
  });
});

describe("openConflicts", () => {
  it("counts the ones that hold the merge back", () => {
    expect(openConflicts(stopped("some settled")).map((each) => each.path)).toEqual(["map/orders.md", "src/both.ts"]);
    expect(openConflicts(stopped("all settled"))).toEqual([]);
  });
});

describe("hasGap", () => {
  const place = (line: number, more: Partial<GitConflictPlace> = {}): GitConflictPlace => {
    const answer = lines.find((each) => each.answer?.form === "sides")!.answer as { places: GitConflictPlace[] };
    return { ...answer.places[0]!, line, afterLine: line + 5, before: [], after: [], ...more };
  };

  it("is one only where the file has lines that neither place shows", () => {
    const first = place(10, { after: ["a", "b", "c"] });
    expect(hasGap(first, place(21, { before: ["d", "e", "f"] }))).toBe(false);
    expect(hasGap(first, place(22, { before: ["d", "e", "f"] }))).toBe(true);
    expect(hasGap(place(10), place(15))).toBe(false);
  });
});

describe("sideNames", () => {
  it("names a merge's sides by the two branches", () => {
    expect(sideNames(stopped("every shape"), "main")).toEqual({
      ours: { says: { key: "merge.sideOurs" }, name: "main", already: 0 },
      theirs: { says: { key: "merge.sideTheirs" }, name: "side", already: 0 },
    });
  });

  it("names the branch a rebase goes onto, what is already there, and the commit that moves", () => {
    const rebase = stopped("rebase");
    const again = { ...rebase, sides: { ...rebase.sides!, here: { ...rebase.sides!.here, already: 2 } } };
    expect(sideNames(again, "main")).toEqual({
      ours: { says: { key: "stopped.sideHere" }, name: "side", already: 2 },
      theirs: { says: { key: "stopped.sideApplied" }, name: "main, 86f13ef (ours)", already: 0 },
    });
  });

  it("says a branch without a name by its commit, and a revert's side as the text before it", () => {
    const { sides } = stopped("revert");
    const names = sideNames({ ...stopped("revert"), sides: { ...sides!, here: { ...sides!.here, name: null } } }, null);
    expect(names.ours.name).toBe("86f13ef (ours)");
    expect(names.theirs).toEqual({ says: { key: "stopped.undoing", commit: "8f16c32" }, name: "common", already: 0 });
  });

  it("says nothing it was not told of patches", () => {
    expect(sideNames(stopped("patches"), "main")).toEqual({
      ours: { says: { key: "stopped.sideHere" }, name: "main", already: 0 },
      theirs: { says: { key: "stopped.sideApplied" }, name: null, already: 0 },
    });
  });
});
