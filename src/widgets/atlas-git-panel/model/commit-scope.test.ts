import { describe, expect, it } from "vitest";

import { readCommitScope, type CommitScopeInput } from "./commit-scope";

const id = (letter: string) => letter.repeat(40);
const listed = [{ hash: id("a") }, { hash: id("c") }];
const tracking: CommitScopeInput = {
  split: "tracking",
  ahead: 2,
  aheadHashes: [id("a"), id("b")],
  aheadIdsCut: false,
  aheadWithoutMerges: 2,
  aheadInFolder: 1,
  inSubfolder: true,
  commits: listed,
};

describe("readCommitScope", () => {
  it("without ids from an older bridge claims no listed commit and only says the count may reach outside", () => {
    const scope = readCommitScope({
      ...tracking,
      aheadHashes: undefined,
      aheadIdsCut: undefined,
      aheadWithoutMerges: undefined,
      aheadInFolder: undefined,
    });
    expect(scope.stretches).toEqual(["commits", "commits"]);
    expect(scope.outsideFolder).toBe("maybe");
    expect(readCommitScope({ ...tracking, aheadHashes: undefined, inSubfolder: false }).outsideFolder).toBeNull();
  });

  it("with ids the bridge cut short leaves the commits past them unclaimed", () => {
    const scope = readCommitScope({ ...tracking, ahead: 300, aheadIdsCut: true });
    expect(scope.stretches).toEqual(["unpushed", "commits"]);
  });

  it("with uncut ids trusts them over a count read a moment apart", () => {
    const scope = readCommitScope({ ...tracking, ahead: 3 });
    expect(scope.stretches).toEqual(["unpushed", "shared"]);
  });

  it("after merging the upstream in, a page cut above the commit only here names none outside the folder", () => {
    // The merge and one commit in the folder are only here; the page holds the merged-in commits.
    const page = [{ hash: id("6") }, { hash: id("5") }, { hash: id("4") }];
    const scope = readCommitScope({
      ...tracking,
      aheadHashes: [id("m"), id("l")],
      aheadWithoutMerges: 1,
      aheadInFolder: 1,
      commits: page,
    });
    expect(scope.stretches).toEqual(["shared", "shared", "shared"]);
    expect(scope.outsideFolder).toBeNull();
  });

  it("names an outside count only where the bridge sent the folder counts, which it skips at the root", () => {
    const atRoot = readCommitScope({
      ...tracking,
      aheadHashes: [id("m"), id("e")],
      aheadWithoutMerges: undefined,
      aheadInFolder: undefined,
      commits: [],
    });
    expect(atRoot.outsideFolder).toBeNull();
    expect(readCommitScope({ ...tracking, inSubfolder: false }).outsideFolder).toBe(1);
  });

  it("without any remote every listed commit is only here", () => {
    const scope = readCommitScope({ ...tracking, split: "local", ahead: null, aheadHashes: undefined });
    expect(scope.stretches).toEqual(["unpushed", "unpushed"]);
    expect(scope.outsideFolder).toBeNull();
  });
});
