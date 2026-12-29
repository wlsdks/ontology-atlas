import { expect, it } from "vitest";

import { hashAt, treeWith, twigAt } from "../../../../../tests/helpers/branch-tree";
import { branchSpans } from "./grounds";
import { branchHues, branchInks, liveBranches } from "./inks";
import { laneFacts } from "./lanes";
import { treeItems, treeSections, type TreeRead } from "./rows";

function spansOf(tree: ReturnType<typeof treeWith>) {
  const read: TreeRead = { tree, older: [], hasOlder: false, lines: new Map() };
  const live = liveBranches(read, new Map());
  const sections = treeSections(read, { states: new Map(), merges: new Set(), merged: new Map(), whole: new Set() }, live);
  const { items, rows } = treeItems(sections);
  const facts = laneFacts(read, branchInks(tree, branchHues(tree), live), new Set());
  let top = 0;
  const drawn = items.map((item) => {
    const line = { item, top };
    top += item.height;
    return line;
  });
  return { spans: branchSpans(drawn, rows, sections, facts), end: top };
}

it("lays one ground under each branch, in the ink of its line, and none under the default branch", () => {
  const { spans, end } = spansOf(treeWith({
    mine: [10, 11], below: 0, meets: 3, trunk: [1, 2, 3, 4], more: false,
    places: [[{ kind: "trunk", hash: hashAt(1) }, [twigAt("feat/b", 30, 1), twigAt("feat/c", 21, 1)]]],
  }));
  expect(spans).toHaveLength(3);
  expect(spans[0]!.ink).toBe("mine");
  expect(new Set(spans.map(({ ink }) => ink)).size).toBe(3);
  for (const [i, span] of spans.entries()) {
    const next = spans[i + 1];
    expect(span.top + span.height).toBeLessThan(next?.top ?? end);
  }
});

it("lays none under a checked-out branch that is the default one", () => {
  const { spans } = spansOf(treeWith({ checkedOut: "main", trunk: [1, 2] }));
  expect(spans).toEqual([]);
});
