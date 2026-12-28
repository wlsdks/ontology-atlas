import { expect, it } from "vitest";

import { hashAt, treeWith } from "../../../../../tests/helpers/branch-tree";
import { checkedOutCommits, hasLeftTree, holderOf, newestInTree } from "./checked-out";

const numbers = (tree: ReturnType<typeof treeWith>) => checkedOutCommits(tree).map(({ hash }) => Number(hash));

it("follows the checked-out branch into the trunk from where they meet", () => {
  expect(numbers(treeWith({ mine: [10, 11], meets: 2, trunk: [1, 2, 3] }))).toEqual([10, 11, 2, 3]);
  expect(numbers(treeWith({ head: 2, meets: 2, trunk: [1, 2, 3] }))).toEqual([2, 3]);
  expect(numbers(treeWith({ checkedOut: "main", trunk: [1, 2] }))).toEqual([1, 2]);
});

it("names the newest commit also where no row of it is shown", () => {
  expect(newestInTree(treeWith({ head: 90, meets: 90, trunk: [1] }))).toBe(hashAt(90));
});

it("takes a commit for gone after an amend, not under new commits nor once it landed", () => {
  const before = treeWith({ mine: [10, 11], meets: 2, trunk: [2] });
  expect(hasLeftTree(hashAt(10), before, treeWith({ mine: [12, 11], meets: 2, trunk: [2] }))).toBe(true);
  expect(hasLeftTree(hashAt(10), before, treeWith({ mine: [12, 10, 11], meets: 2, trunk: [2] }))).toBe(false);
  expect(hasLeftTree(hashAt(10), before, treeWith({ head: 1, meets: 1, trunk: [1, 10, 11, 2] }))).toBe(false);
  expect(hasLeftTree(hashAt(11), before, treeWith({ mine: [20, 21], below: 5, meets: 2, trunk: [2] }))).toBe(false);
  expect(hasLeftTree(hashAt(99), before, before)).toBe(false);
});

it("names the branch that holds another", () => {
  const tree = treeWith({ mine: [10], meets: 1, trunk: [1], inside: [{ names: ["feat/a"], hash: hashAt(5), holder: "feat/b", by: null }] });
  expect(holderOf(tree, "feat/a")).toBe("feat/b");
  expect(holderOf(tree, "feat/b")).toBeNull();
  expect(holderOf(null, "feat/a")).toBeNull();
});
