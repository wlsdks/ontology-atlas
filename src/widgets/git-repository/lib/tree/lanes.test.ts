import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

import { hashAt, treeCommit, treeWith, twigAt } from "../../../../../tests/helpers/branch-tree";
import { ROW_HEIGHT } from "../list-items";
import { branchHues, branchInks, liveBranches } from "./inks";
import { LANE_STEP, LANE_TURN, laneFacts, markOf, strokesBetween, treeStrokes, type Stroke } from "./lanes";
import { NAME_MIDDLE, treeItems, treeSections, type OpenedLine, type TreeRead } from "./rows";

const drawn = (tree: ReturnType<typeof treeWith>, more: Partial<TreeRead> = {}, working: string[] = []) => {
  const read: TreeRead = { tree, older: [], hasOlder: false, lines: new Map(), ...more };
  const live = liveBranches(read, new Map(working.map((name) => [name, "working"])));
  const { items, rows } = treeItems(treeSections(read, { states: new Map(), merges: new Set(), merged: new Map(), whole: new Set() }, live));
  const facts = laneFacts(read, branchInks(tree, branchHues(tree), live), new Set(working));
  const middleOf = (n: number) => {
    let top = 0;
    for (const item of items) {
      const row = item.kind === "row" ? rows[item.index]! : null;
      if (row && row.kind !== "more" && row.kind !== "live" && row.commit.hash === hashAt(n)) return top + item.height - ROW_HEIGHT / 2;
      top += item.height;
    }
    throw new Error(`no row of ${n}`);
  };
  const markAt = (n: number) => markOf(rows.find((row) => row.kind !== "more" && row.commit.hash === hashAt(n))!, facts);
  return { strokes: treeStrokes(items, rows, facts), rows, facts, middleOf, markAt, bottom: items.reduce((sum, { height }) => sum + height, 0) };
};
/** Of every branch that is neither checked out nor the default one. */
const hued = (strokes: Stroke[], kind: Stroke["kind"]) => strokes.filter((stroke) => typeof stroke.ink === "number" && stroke.kind === kind);
const inked = (strokes: Stroke[], ink: Stroke["ink"], kind: Stroke["kind"]) => strokes.filter((stroke) => stroke.ink === ink && stroke.kind === kind);

const TREE = treeWith({
  mine: [10, 11], below: 4, meets: 3, trunk: [1, 2, 3, 4], more: true,
  places: [[{ kind: "mine", hash: hashAt(11) }, [twigAt("feat/a", 20)]], [{ kind: "trunk", hash: hashAt(1) }, [twigAt("feat/b", 30, 12), twigAt("feat/merges", 21, 0)]]],
});

it("draws with the measures of the design tokens", () => {
  const tokens = readFileSync("app/styles/tokens.css", "utf8");
  expect(tokens).toContain(`--git-lane-step: ${LANE_STEP}px;`);
  expect(tokens).toContain(`--git-lane-turn: ${LANE_TURN}px;`);
});

it("joins the checked-out line to the trunk over the commit both have", () => {
  const { strokes, middleOf, markAt } = drawn(TREE);
  expect(inked(strokes, "mine", "turn")).toEqual([expect.objectContaining({ x: 0, toX: LANE_STEP, to: middleOf(3) - ROW_HEIGHT + LANE_TURN })]);
  expect(markAt(3)?.ink).toBe("trunk");
});

it("leads from the name of a branch with nothing of its own to the commit it stands on", () => {
  const { strokes, markAt } = drawn(treeWith({ head: 2, meets: 2, trunk: [1, 2] }));
  expect(inked(strokes, "mine", "line")[0]).toMatchObject({ x: 0, from: NAME_MIDDLE });
  expect([1, 2].map((n) => markAt(n)?.ink)).toEqual(["trunk", "mine"]);
});

it("runs to the end of what is drawn, and to no commit, where that commit is not read yet", () => {
  const tree = treeWith({ head: 9, meets: 9, trunk: [1, 2], more: true });
  const before = drawn(tree, { hasOlder: true });
  expect(inked(before.strokes, "mine", "turn")).toEqual([]);
  expect(inked(before.strokes, "mine", "line")).toEqual([expect.objectContaining({ to: before.bottom })]);
  expect([1, 2].map((n) => before.markAt(n)?.ink)).toEqual(["trunk", "trunk"]);
  expect(drawn(tree, { hasOlder: true, older: [treeCommit(9)] }).markAt(9)?.ink).toBe("mine");
});

it("breaks the checked-out line into dots only where commits wait", () => {
  const dots = (below: number) => inked(drawn(treeWith({ mine: [10], below, meets: 1, trunk: [1] })).strokes, "mine", "line").filter(({ isDotted }) => isDotted);
  expect(dots(4)).toHaveLength(1);
  expect(dots(0)).toHaveLength(0);
});

it("turns each branch into the line it leaves from, above its commit", () => {
  const { strokes, middleOf } = drawn(TREE);
  const [a, b] = hued(strokes, "turn");
  expect(a).toMatchObject({ x: LANE_STEP, toX: 0 });
  expect(b).toMatchObject({ x: 2 * LANE_STEP, toX: LANE_STEP });
  expect(a!.to).toBeLessThanOrEqual(middleOf(11));
  expect(b!.to).toBeLessThanOrEqual(middleOf(1));
});

it("rings a branch exactly where opening it shows a row that is not there yet", () => {
  const closed = drawn(TREE);
  const twigs = closed.rows.filter((row) => row.kind === "twig");
  const newRows = (name: string, first: number, count: number) => {
    const line: OpenedLine = { hash: hashAt(first), commits: Array.from({ length: count }, (_, i) => treeCommit(first + i)), below: { rows: 0, commits: 0 } };
    return drawn(TREE, { lines: new Map([[name, line]]) }).rows.length - closed.rows.length;
  };
  const pairs = twigs.map((row) => [row.name, markOf(row, closed.facts)?.isRing, newRows(row.name, Number(row.twig.hash), row.twig.rows) > 0]);
  expect(pairs).toEqual([["feat/a", false, false], ["feat/b", true, true], ["feat/merges", false, false]]);
});

it("turns the ring into a dot once the commits stand under it", () => {
  const open = drawn(TREE, { lines: new Map([["feat/b", { hash: hashAt(30), commits: [], below: { rows: 0, commits: 0 } }]]) });
  expect(open.markAt(30)?.isRing).toBe(false);
});

it("lets the trunk run on where older commits wait, and stop at its first commit", () => {
  const endOf = ({ strokes }: ReturnType<typeof drawn>) => Math.max(...inked(strokes, "trunk", "line").map(({ to }) => to));
  const goesOn = drawn(TREE, { hasOlder: true });
  expect(endOf(goesOn)).toBe(goesOn.bottom);
  const stops = drawn(TREE);
  expect(endOf(stops)).toBe(stops.middleOf(4));
});

it("draws one line in the checked-out ink where the trunk is checked out", () => {
  const { strokes, markAt } = drawn(treeWith({ checkedOut: "main", trunk: [1, 2] }));
  expect(strokes).toEqual([expect.objectContaining({ kind: "line", ink: "mine", x: LANE_STEP })]);
  expect(markAt(2)?.ink).toBe("mine");
});

it("hangs no line on a branch that leaves from neither", () => {
  const { strokes } = drawn(treeWith({ checkedOut: "main", trunk: [1], places: [[{ kind: "unknown" }, [twigAt("far", 40)]]] }));
  expect(strokes.filter(({ kind }) => kind === "turn")).toEqual([]);
});

it("cuts lines to what is in view and leaves out the others", () => {
  const line: Stroke = { kind: "line", ink: "trunk", x: 0, from: 0, to: 1_000, isDotted: false };
  expect(strokesBetween([line, { ...line, from: 900 }], 100, 300)).toEqual([{ ...line, from: 100, to: 300 }]);
});

it("starts each branch at its name, and dots the way to a commit an agent has not made yet", () => {
  const start = (working: string[]) => {
    const { strokes, middleOf } = drawn(TREE, {}, working);
    return [middleOf(20), hued(strokes, "line").find(({ x }) => x === LANE_STEP)] as const;
  };
  const [still, line] = start([]);
  expect(line).toMatchObject({ from: still - ROW_HEIGHT / 2 - 30 + NAME_MIDDLE, to: still, isDotted: false });
  expect(start(["feat/a"])[1]).toMatchObject({ isDotted: true });
});

it("stands a branch without a commit, where an agent works, over the commit it starts from", () => {
  const tree = { ...TREE, trunk: { ...TREE.trunk!, names: ["main", "feat/new"] } };
  const { rows, strokes, middleOf } = drawn(tree, {}, ["feat/new"]);
  expect(rows.map((row) => row.kind === "live" && [row.name, row.commit.hash]).filter(Boolean)).toEqual([["feat/new", hashAt(1)]]);
  expect(hued(strokes, "turn").filter(({ isDotted, to }) => isDotted && to <= middleOf(1))).toHaveLength(1);
  expect(drawn(tree).rows.some((row) => row.kind === "live")).toBe(false);
});
