import { expect, it } from "vitest";

import { hashAt, mergeCommit, treeCommit, treeWith, twigAt } from "../../../../../tests/helpers/branch-tree";
import { MINE, treeItems, treeSections, type OpenedInTree, type OpenedLine, type TreeRead } from "./rows";

/** The day of the commits of `treeCommit`. */
const TODAY = new Date(Date.UTC(2026, 11, 20, 9));
const CLOSED: OpenedInTree = { states: new Map(), merges: new Set(), merged: new Map(), whole: new Set() };
const readOf = (tree: ReturnType<typeof treeWith>, more: Partial<TreeRead> = {}): TreeRead => ({ tree, older: [], hasOlder: false, lines: new Map(), ...more });
const lineOf = (hashes: number[], left = 0): OpenedLine => ({ hash: hashAt(hashes[0]!), commits: hashes.map((n) => treeCommit(n)), below: { rows: left, commits: left } });

/** `mine: ^20 10 +4` reads: a twig at 20, commit 10, a row for four more. */
const told = (read: TreeRead, opened: Partial<OpenedInTree> = {}) =>
  treeSections(read, { ...CLOSED, ...opened }).map(({ of, isFurther, rows }) => {
    const words = rows.map((row) => {
      if (row.kind === "more") return `+${row.count ?? "?"}`;
      const n = Number(row.commit.hash);
      return row.kind === "twig" ? `^${n}` : row.kind === "inner" ? `.${n}` : String(n);
    });
    return `${of}${isFurther ? " further" : ""}: ${words.join(" ")}`;
  });

const TREE = treeWith({
  mine: [10, 11], below: 4, meets: 3, trunk: [1, 2, 3], more: true,
  places: [[{ kind: "mine", hash: hashAt(11) }, [twigAt("feat/a", 20)]], [{ kind: "trunk", hash: hashAt(3) }, [twigAt("feat/b", 21, 12), twigAt("feat/c", 22)]]],
});

it("stands every branch over the commit it leaves from, the checked-out line first", () => {
  expect(told(readOf(TREE))).toEqual(["mine: 10 ^20 11 +4", "trunk: 1 2 ^21 ^22 3"]);
});

it("opens a branch in place, says what is left, and does not repeat the commit on its own row", () => {
  const lines = new Map([["feat/b", lineOf([21, 23, 24], 9)], [MINE, lineOf([12, 13], 2)]]);
  expect(told(readOf(TREE, { lines }))).toEqual(["mine: 10 ^20 11 12 13 +2", "trunk: 1 2 ^21 .23 .24 +9 ^22 3"]);
});

it("draws no number where nobody counted", () => {
  const line = { ...lineOf([21, 23]), below: { rows: 9, commits: null } };
  expect(told(readOf(TREE, { lines: new Map([["feat/b", line]]) }))[1]).toBe("trunk: 1 2 ^21 .23 +? ^22 3");
});

it("folds the branches past the third behind one row until it is pressed", () => {
  const on = { kind: "trunk", hash: hashAt(1) } as const;
  const tree = treeWith({ mine: [10], meets: 1, trunk: [1], places: [[on, [twigAt("a", 20), twigAt("b", 21), twigAt("c", 22)], [twigAt("d", 23), twigAt("e", 24)]]] });
  expect(told(readOf(tree))[1]).toBe("trunk: ^20 ^21 ^22 +2 1");
  expect(told(readOf(tree), { whole: new Set([`trunk:${hashAt(1)}`]) })[1]).toBe("trunk: ^20 ^21 ^22 ^23 ^24 1");
});

it("leaves out a merge that brought nothing, unless a branch or the checked-out line leaves from it", () => {
  const commits = [mergeCommit(1, 0), mergeCommit(2, 0), mergeCommit(3, 5), mergeCommit(4, 0)];
  const tree = treeWith({ mine: [10], meets: 4, trunk: [1, 2, 3, 4], commits, places: [[{ kind: "trunk", hash: hashAt(2) }, [twigAt("a", 20)]]] });
  expect(told(readOf(tree))[1]).toBe("trunk: ^20 2 3 4");
});

it("opens a merge to eight of its commits, then to all", () => {
  const tree = treeWith({ mine: [10], meets: 1, trunk: [1], commits: [mergeCommit(1, 11)] });
  const merged = new Map([[hashAt(1), { commits: Array.from({ length: 11 }, (_, i) => treeCommit(30 + i)), more: false }]]);
  const opened = { merges: new Set([hashAt(1)]), merged };
  expect(told(readOf(tree), opened)[1]).toBe("trunk: 1 .30 .31 .32 .33 .34 .35 .36 .37 +3");
  expect(told(readOf(tree), { ...opened, whole: new Set([hashAt(1)]) })[1]).toMatch(/\.40$/);
});

it("stands branches that leave from neither line under a heading of their own, older commits after them", () => {
  const tree = treeWith({ mine: [10], meets: 1, trunk: [1], more: true, places: [[{ kind: "nothing" }, [twigAt("gh-pages", 40)]], [{ kind: "unknown" }, [twigAt("far", 41)]]] });
  expect(told(readOf(tree, { older: [treeCommit(5)] }))).toEqual(["mine: 10", "trunk: 1", "nothing: ^40", "unknown: ^41", "trunk further: 5"]);
});

it("is one line under one heading where the trunk is checked out", () => {
  expect(told(readOf(treeWith({ checkedOut: "main", trunk: [1, 2] }), { older: [treeCommit(3)] }))).toEqual(["trunk: 1 2 3"]);
});

it("says in one line that the checked-out branch has nothing of its own", () => {
  const { items, rows } = treeItems(treeSections(readOf(treeWith({ head: 2, meets: 2, trunk: [1, 2] })), CLOSED), TODAY);
  expect(items.map(({ kind }) => kind)).toEqual(["section", "held", "gap", "section", "row", "row"]);
  expect(rows).toHaveLength(2);
});

it("stands the name of a line directly over its own newest commit, under the branches that go on from it", () => {
  const tree = treeWith({ checkedOut: "main", trunk: [1, 2], places: [[{ kind: "trunk", hash: hashAt(1) }, [twigAt("a", 20), twigAt("b", 21)]]] });
  const { items } = treeItems(treeSections(readOf(tree), CLOSED), TODAY);
  expect(items.map(({ kind, height }) => `${kind} ${height}`)).toEqual(["row 56", "row 56", "section 28", "row 28", "row 28"]);
});

const on = (n: number, day: number) => treeCommit(n, { isoTime: new Date(Date.UTC(2026, 11, day, 9)).toISOString() });
/** `on 19 11 20!` reads: the name of the 19th, commit 11, and commit 20 with its own date. */
const daysSaid = (tree: ReturnType<typeof treeWith>) => {
  const { items, rows } = treeItems(treeSections(readOf(tree), CLOSED), TODAY);
  return items
    .map((item) => {
      if (item.kind === "day") return `on ${new Date(item.isoTime!).getUTCDate()}`;
      const row = item.kind === "row" ? rows[item.index]! : null;
      return row && row.kind !== "more" ? `${Number(row.commit.hash)}${item.kind === "row" && item.isOffDay ? "!" : ""}` : item.kind;
    })
    .join(" ");
};

it("names an older day over its first commit on each line, and lets a branch of another day say its date", () => {
  const tree = treeWith({ mine: [10, 11], meets: 2, trunk: [1, 2], commits: [on(10, 20), on(11, 19), on(1, 20), on(2, 18), on(20, 11)], places: [[{ kind: "trunk", hash: hashAt(2) }, [twigAt("a", 20)]]] });
  expect(daysSaid(tree)).toBe("section 10 on 19 11 gap section on 20 1 20! on 18 2");
});

it("names the same day again under a branch that showed a date of its own", () => {
  const tree = treeWith({ checkedOut: "main", trunk: [1, 2], commits: [on(1, 20), on(2, 20), on(20, 11)], places: [[{ kind: "trunk", hash: hashAt(2) }, [twigAt("a", 20)]]] });
  expect(daysSaid(tree)).toBe("section 1 20! on 20 2");
});

it("lets the heading that says today speak for the commits under it, whatever date a branch over it showed", () => {
  const tree = treeWith({ checkedOut: "main", trunk: [1, 2], commits: [on(1, 20), on(2, 20), on(20, 11)], places: [[{ kind: "trunk", hash: hashAt(1) }, [twigAt("a", 20)]]] });
  expect(daysSaid(tree)).toBe("20! section 1 2");
});

it("gives a commit newer than the day over it its date, which ends no day", () => {
  const tree = treeWith({ checkedOut: "main", trunk: [1, 2, 3], commits: [on(1, 18), on(2, 19), on(3, 18)] });
  expect(daysSaid(tree)).toBe("section on 18 1 2! 3");
});
