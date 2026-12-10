import { describe, expect, it } from "vitest";

import { readCommitScope, type CommitScopeInput } from "./commit-scope";

const id = (letter: string) => letter.repeat(40);
const listed = [{ hash: id("a") }, { hash: id("c") }];
const tracking: CommitScopeInput = {
  split: "tracking",
  ahead: 2,
  aheadHashes: [id("a"), id("b")],
  aheadWithoutMerges: 2,
  aheadInFolder: 1,
  inSubfolder: true,
  commits: listed,
};

describe("readCommitScope", () => {
  it("without ids from an older bridge claims no listed commit and only says the count may reach outside", () => {
    const scope = readCommitScope({ ...tracking, aheadHashes: undefined, aheadWithoutMerges: undefined, aheadInFolder: undefined });
    expect(scope.stretches).toEqual(["commits", "commits"]);
    expect(scope.outsideFolder).toBe("maybe");
    expect(readCommitScope({ ...tracking, aheadHashes: undefined, inSubfolder: false }).outsideFolder).toBeNull();
  });

  it("with ids cut at the cap leaves the commits past them unclaimed", () => {
    const capped = Array.from({ length: 200 }, (_, index) => (index === 0 ? id("a") : String(index).padStart(40, "0")));
    const scope = readCommitScope({ ...tracking, ahead: 300, aheadHashes: capped });
    expect(scope.stretches).toEqual(["unpushed", "commits"]);
  });

  it("under the cap trusts the ids over a count read a moment apart", () => {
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

  it("at the repository's root names nothing outside, an empty commit or a merge included", () => {
    const scope = readCommitScope({
      ...tracking,
      inSubfolder: false,
      aheadHashes: [id("m"), id("e")],
      aheadWithoutMerges: 1,
      aheadInFolder: 0,
      commits: [],
    });
    expect(scope.outsideFolder).toBeNull();
  });

  it("without any remote every listed commit is only here", () => {
    const scope = readCommitScope({ ...tracking, split: "local", ahead: null, aheadHashes: undefined });
    expect(scope.stretches).toEqual(["unpushed", "unpushed"]);
    expect(scope.outsideFolder).toBeNull();
  });
});
