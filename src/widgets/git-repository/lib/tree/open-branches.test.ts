import { expect, it } from "vitest";

import { hashAt, treeWith, twigAt } from "@/tests/helpers/branch-tree";
import { withoutLanded } from "./open-branches";

const on = (n: number) => ({ kind: "trunk" as const, hash: hashAt(n) });
const both = { ...twigAt("one", 30), names: ["one", "two"] };
const read = { tree: treeWith({ trunk: [1, 2, 3], places: [[on(1), [twigAt("open", 10), twigAt("landed", 20)], [twigAt("old", 21)]], [on(2), [twigAt("alone", 22)]], [on(3), [both]]] }), older: [], hasOlder: false, lines: new Map() };

it("keeps the open branches, and no place that has none", () => {
  const { places } = withoutLanded(read, { landed: "x", old: "x", alone: "x", one: "x" }).tree;
  expect(places.map(({ twigs, folded }) => [...twigs, ...folded].flatMap(({ names }) => names))).toEqual([["open"], ["one", "two"]]);
});

it("is the same read where nothing landed, so that no list is drawn again", () => {
  expect(withoutLanded(read, {})).toBe(read);
});
