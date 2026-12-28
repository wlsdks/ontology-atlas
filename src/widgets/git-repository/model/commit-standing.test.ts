import { expect, it } from "vitest";

import { commitStanding } from "./commit-standing";
import type { PastCommits } from "./use-past-commits";

const made = { hash: "abc", branch: "main" };
const past = (from: string, ...hashes: string[]): PastCommits => ({
  commits: hashes.map((hash) => ({ hash, shortHash: hash, subject: "", author: "", isoTime: "", merge: false, brought: null, broughtBy: null, pullRequestTitle: null, tags: [] })), from, more: false, query: null, head: from,
});

it("stands on its branch as the last commit, as one not pushed yet, and as a past one", () => {
  expect(commitStanding(made, { branch: "main", headHash: "abc" }, "main", null)).toBe("here");
  expect(commitStanding(made, { branch: "main", headHash: "top", aheadHashes: ["top", "abc"] }, "main", null)).toBe("here");
  expect(commitStanding(made, { branch: "main", headHash: "top", aheadHashes: [] }, "main", past("top", "top", "abc"))).toBe("here");
});

it("is not seen once it was taken back, whatever an older read of the past still lists", () => {
  expect(commitStanding(made, { branch: "main", headHash: "before", aheadHashes: [] }, "main", past("abc", "abc", "before"))).toBe("notSeen");
  expect(commitStanding(made, { branch: "main", headHash: null }, "main", null)).toBe("notSeen");
});

it("stands elsewhere while either read is of another branch, though that holds the commit too", () => {
  expect(commitStanding(made, { branch: "release", headHash: "abc" }, "release", null)).toBe("otherBranch");
  expect(commitStanding(made, { branch: "main", headHash: "abc" }, "release", null)).toBe("otherBranch");
  expect(commitStanding(made, { branch: "release", headHash: "abc" }, "main", null)).toBe("otherBranch");
});
