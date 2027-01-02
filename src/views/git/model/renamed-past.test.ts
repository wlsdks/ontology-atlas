import { expect, it } from "vitest";

import { branchLike, refsWith } from "@/tests/helpers/repository-refs";
import { pastUnderNewNames, tipsOf } from "./renamed-past";

const refs = (...branches: [string, string][]) => refsWith({ branches: branches.map(([name, hash]) => branchLike(name, hash)) });
const past = { defaultBranch: "main", against: "origin/main", commits: { a: 3, done: 0 }, likelyKept: ["done"] };
const tips = tipsOf(refs(["a", "a1"], ["done", "d1"]));

it("keeps the count of a branch under its new name", () => {
  const now = pastUnderNewNames(past, tips, refs(["b", "a1"], ["finished", "d1"]));
  expect(now.commits).toMatchObject({ b: 3, finished: 0 });
  expect(now.likelyKept).toContain("finished");
});

it("says nothing of a new branch, or of one that moved on", () => {
  expect(pastUnderNewNames(past, tips, refs(["a", "a1"], ["copy", "a1"], ["done", "d1"]))).toBe(past);
  expect(pastUnderNewNames(past, tips, refs(["b", "a2"], ["done", "d1"]))).toBe(past);
});
