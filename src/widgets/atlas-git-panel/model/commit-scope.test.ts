import { describe, expect, it } from "vitest";

import { readCommitScope, type CommitScopeInput } from "./commit-scope";

const id = (letter: string) => letter.repeat(40);
const listed = [{ hash: id("a") }, { hash: id("c") }];
const tracking: CommitScopeInput = {
  split: "tracking",
  ahead: 2,
  aheadHashes: [id("a"), id("b")],
  commits: listed,
  hasMore: true,
};

describe("readCommitScope", () => {
  it("without ids from an older bridge claims no listed commit either way", () => {
    const scope = readCommitScope({ ...tracking, aheadHashes: undefined });
    expect(scope.stretches).toEqual(["commits", "commits"]);
    expect(scope.idsMissing).toBe(true);
    expect(scope.outsideFolder).toBeNull();
  });

  it("with ids cut short at the cap leaves the rest unclaimed and the outside count unknown", () => {
    const scope = readCommitScope({ ...tracking, ahead: 300 });
    expect(scope.stretches).toEqual(["unpushed", "commits"]);
    expect(scope.outsideFolder).toBeNull();
  });

  it("does not count commits outside the folder while the list may not have reached them", () => {
    const scope = readCommitScope({ ...tracking, aheadHashes: [id("a"), id("c"), id("e")], ahead: 3 });
    expect(scope.stretches).toEqual(["unpushed", "unpushed"]);
    expect(scope.outsideFolder).toBeNull();
    expect(readCommitScope({ ...tracking, aheadHashes: [id("a"), id("c"), id("e")], ahead: 3, hasMore: false }).outsideFolder).toBe(1);
  });

  it("with every commit only here in the list counts none outside", () => {
    expect(readCommitScope({ ...tracking, aheadHashes: [id("a")], ahead: 1 }).outsideFolder).toBe(0);
  });

  it("without any remote every listed commit is only here", () => {
    const scope = readCommitScope({ ...tracking, split: "local", ahead: null, aheadHashes: undefined });
    expect(scope.stretches).toEqual(["unpushed", "unpushed"]);
    expect(scope.idsMissing).toBe(false);
  });
});
