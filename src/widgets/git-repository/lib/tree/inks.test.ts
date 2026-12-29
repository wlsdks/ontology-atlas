import { expect, it } from "vitest";

import { hashAt, treeWith, twigAt } from "../../../../../tests/helpers/branch-tree";
import { branchHues, branchInks, liveBranches } from "./inks";

const at = (n: number) => ({ kind: "trunk", hash: hashAt(n) }) as const;
const names = Array.from({ length: 9 }, (_, i) => `feat/b-${i}`);
const treeOf = (some: string[]) => treeWith({ checkedOut: "main", trunk: some.map((_, i) => i + 1), places: some.map((name, i) => [at(i + 1), [twigAt(name, 50 + i)]]) });

it("gives five branches five hues, and only then one again, far from its first", () => {
  const hues = branchHues(treeOf(names));
  const row = names.map((name) => hues.get(name)!);
  expect(new Set(row.slice(-5)).size).toBe(5);
  for (const [i, hue] of row.entries()) expect(row.slice(i + 1, i + 4)).not.toContain(hue);
});

it("moves no branch's hue when a newer one comes, in this session or after a restart", () => {
  const before = branchHues(treeOf(names.slice(1)));
  const now = treeOf(names);
  for (const after of [branchHues(now, before), branchHues(now)]) for (const name of names.slice(1)) expect(after.get(name)).toBe(before.get(name));
});

it("keeps the hue of a branch that went and came back", () => {
  const all = branchHues(treeOf(names));
  expect(branchHues(treeOf(names), branchHues(treeOf(names.slice(3)), all))).toEqual(all);
});

it("keeps the checked-out branch and the default one out of the hues", () => {
  const tree = treeWith({ checkedOut: "fix/one", mine: [10], meets: 1, trunk: [1], places: [[at(1), [twigAt("feat/a", 20)]]] });
  const inks = branchInks(tree, branchHues(tree), []);
  expect([inks.get("fix/one"), inks.get("main"), typeof inks.get("feat/a")]).toEqual(["mine", "trunk", "number"]);
});

it("draws a branch without a commit of its own only while an agent is at it, and only on a commit that is drawn", () => {
  const tree = treeWith({ checkedOut: "main", trunk: [1, 2], inside: [{ names: ["feat/held"], hash: hashAt(2), holder: "main", by: null }, { names: ["feat/deep"], hash: hashAt(9), holder: "main", by: null }] });
  const on = (state: "working" | "waiting" | "open") => liveBranches({ tree, older: [], hasOlder: false, lines: new Map() }, new Map([["feat/held", state], ["feat/deep", state], ["main", state]])).map(({ name }) => name);
  expect([on("working"), on("waiting"), on("open")]).toEqual([["feat/held"], ["feat/held"], []]);
});
