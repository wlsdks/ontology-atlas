import { expect, it } from "vitest";

import { canTakeBack } from "./take-back";
import type { PastCommits } from "./use-past-commits";

const past = (...hashes: string[]): PastCommits => ({
  commits: hashes.map((hash) => ({ hash, shortHash: hash, subject: "", author: "", isoTime: "", merge: hash.startsWith("merge"), brought: null, broughtBy: null, pullRequestTitle: null, tags: [] })), from: hashes[0]!, more: false, query: null, head: hashes[0]!,
});
const unpushed = { headHash: "new", aheadHashes: ["new"], hasOrigin: true };

it("holds for the newest commit a person opened, known to be only here", () => {
  expect(canTakeBack("new", unpushed, past("new", "old"))).toBe(true);
  expect(canTakeBack("new", { headHash: "new", hasOrigin: false }, past("new", "old"))).toBe(true);
});

it("needs a person to have opened it", () => {
  expect(canTakeBack(null, unpushed, past("new", "old"))).toBe(false);
});

it("is for the newest commit alone, by what Git says now", () => {
  expect(canTakeBack("old", { ...unpushed, aheadHashes: ["new", "old"] }, past("new", "old", "older"))).toBe(false);
  expect(canTakeBack("new", { ...unpushed, headHash: "newer" }, past("new", "old"))).toBe(false);
  expect(canTakeBack("new", unpushed, past("newer", "new", "old"))).toBe(false);
});

it("is not for a commit that is pushed, or that nobody can say is not", () => {
  expect(canTakeBack("new", { ...unpushed, aheadHashes: [] }, past("new", "old"))).toBe(false);
  expect(canTakeBack("new", { headHash: "new", hasOrigin: true }, past("new", "old"))).toBe(false);
  expect(canTakeBack("new", { headHash: "new" }, past("new", "old"))).toBe(false);
});

it("is not for a merge, nor for the first commit, nor before the past is read", () => {
  expect(canTakeBack("merge", { headHash: "merge", hasOrigin: false }, past("merge", "old"))).toBe(false);
  expect(canTakeBack("new", unpushed, past("new"))).toBe(false);
  expect(canTakeBack("new", unpushed, null)).toBe(false);
});
