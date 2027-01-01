import { canOpen } from "../landed-rows";
import { COMMIT_HEIGHT, type ListItem } from "../list-items";
import type { LaneInk } from "./inks";
import { isTrunkMine, NAME_MIDDLE, rowHeight, type TreeRead, type TreeRow } from "./rows";

/** `--git-lane-step` and `--git-lane-turn`: a path takes no CSS value. */
export const LANE_STEP = 14;
export const LANE_TURN = 16;
/** Of a line in its lane. */
export const LANE_MIDDLE = LANE_STEP / 2;
/** How far under the top of its name a line begins; one with an agent's mark at its end begins in the middle of that. */
const LINE_BEGINS = 8;
const TWIG_BEGINS = 10;

export type Stroke = { ink: LaneInk; isDotted: boolean } & (
  | { kind: "line"; x: number; from: number; to: number }
  /** Lies over the end of a line, from `from` to the same. */
  | { kind: "tick"; x: number; from: number; to: number }
  /** From one line over to the next. */
  | { kind: "turn"; x: number; toX: number; from: number; to: number }
);

export interface LaneMark {
  x: number;
  ink: LaneInk;
  /** A ring stands for several commits. */
  isRing: boolean;
}

export interface LaneFacts {
  /** The checked-out branch's line is the trunk itself. */
  isTrunkMine: boolean;
  /** The lane of the trunk: the second one where the checked-out branch has a line of its own. */
  trunkLane: 0 | 1;
  /** An agent works on the branch of each line. */
  isLineLive: Readonly<Record<"mine" | "trunk", boolean>>;
  /** The commit of the trunk where the checked-out branch's line ends. */
  meets: string | null;
  /** The checked-out branch has no commit of its own: it stands on `meets`. */
  isMineHeld: boolean;
  /** The trunk has commits that are not read. */
  hasOlder: boolean;
  /** Of each drawn branch, by its name. */
  inks: ReadonlyMap<string, LaneInk>;
  /** Branches an agent works on: what leads to their next commit is not made yet. */
  live: ReadonlySet<string>;
}

export const laneFacts = ({ tree, hasOlder }: TreeRead, inks: LaneFacts["inks"], live: LaneFacts["live"]): LaneFacts => ({
  inks, live,
  isTrunkMine: isTrunkMine(tree), trunkLane: tree.mine !== null && tree.trunk !== null && !isTrunkMine(tree) ? 1 : 0,
  isLineLive: { mine: live.has(tree.mine?.checkedOut ?? ""), trunk: live.has(tree.trunk?.name ?? "") }, meets: tree.mine?.meets ?? null, isMineHeld: !isTrunkMine(tree) && tree.mine?.rows.length === 0, hasOlder,
});

/** How a line stops at a row that stands for commits nobody opened: solid, dots, solid. */
const FOLD = { solidTo: 4, dotsFrom: 10, dotsTo: COMMIT_HEIGHT - 6, solidFrom: COMMIT_HEIGHT - 2 };
export const RING_RADIUS = 3.75;

const laneOf = (line: TreeRow["line"], { trunkLane }: Pick<LaneFacts, "trunkLane">): number => (line === "mine" ? 0 : trunkLane);
/** How many lanes the rows need. A merge that can open has the lane of what it brought from the start, so that opening it moves no title. */
export function laneCount(rows: readonly TreeRow[], facts: LaneFacts): number {
  const isBeside = (row: TreeRow) => (row.kind === "commit" ? canOpen(row.commit) : row.kind !== "more" || row.under !== null || row.more.of === "branches");
  return 1 + rows.reduce<number>((last, row) => Math.max(last, laneOf(row.line, facts) + Number(isBeside(row))), facts.trunkLane);
}
const inkOfLine = (line: TreeRow["line"], isTrunkMine: boolean): LaneInk => (line === "mine" || (line === "trunk" && isTrunkMine) ? "mine" : "trunk");

/** Where each line stands, and what hangs on it. */
function placesOf(facts: Pick<LaneFacts, "trunkLane">) {
  const xOf = (line: TreeRow["line"]): number => laneOf(line, facts) * LANE_STEP + LANE_MIDDLE;
  return { xOf, besideOf: (line: TreeRow["line"]): number => xOf(line) + LANE_STEP };
}

/** The ink of what stands on a row and of the line beside it. */
export function inkOf(row: TreeRow, { isTrunkMine, inks }: Pick<LaneFacts, "isTrunkMine" | "inks">): LaneInk {
  const branch = row.kind === "twig" || row.kind === "live" ? row.name : row.kind === "inner" ? row.branch : null;
  return (branch === null ? undefined : inks.get(branch)) ?? inkOfLine(row.line, isTrunkMine);
}

/** Whether a twig stands for commits that are not under it. */
const isFolded = (row: TreeRow): boolean => row.kind === "twig" && !row.isOpen && row.twig.rows > 1;

/** What stands on a line at the title of `row`; `null` where it only passes, or has no commit to mark. */
export function markOf(row: TreeRow, facts: LaneFacts): LaneMark | null {
  const { xOf, besideOf } = placesOf(facts);
  if (row.kind === "more" || row.kind === "live") return null;
  const ink = inkOf(row, facts);
  if (row.kind === "commit") return { x: xOf(row.line), ink: facts.isMineHeld && row.commit.hash === facts.meets ? "mine" : ink, isRing: false };
  return { x: besideOf(row.line), ink, isRing: isFolded(row) };
}

/** Whether an agent works on the branch of `row`. */
const isLiveRow = (row: TreeRow, { live }: LaneFacts): boolean => row.kind === "live" || (row.kind === "twig" && row.twig.names.some((name) => live.has(name)));

/** Where an agent works: at the name of its branch, over the newest commit, where the next one will stand. */
export interface LivePlace {
  name: string;
  x: number;
  ink: LaneInk;
}

export const livePlaceOf = (row: TreeRow, facts: LaneFacts): LivePlace | null =>
  (row.kind === "twig" || row.kind === "live") && isLiveRow(row, facts) ? { name: row.name, x: placesOf(facts).besideOf(row.line), ink: inkOf(row, facts) } : null;

export const livePlaceOfLine = (line: "mine" | "trunk", name: string | null | undefined, facts: LaneFacts): LivePlace | null =>
  name && facts.live.has(name) ? { name, x: placesOf(facts).xOf(line), ink: inkOfLine(line, facts.isTrunkMine) } : null;

const isUnderAnother = (row: TreeRow | undefined): boolean => row?.kind === "inner" || (row?.kind === "more" && row.under !== null);

/** Every line of the tree from its first row to its last. Linear in the items. */
export function treeStrokes(items: readonly ListItem[], rows: readonly TreeRow[], facts: LaneFacts): Stroke[] {
  const strokes: Stroke[] = [];
  const { xOf, besideOf } = placesOf(facts);
  const line = (ink: LaneInk, x: number, from: number, to: number, isDotted = false) => {
    if (to > from) strokes.push({ kind: "line", ink, x, from, to, isDotted });
  };
  const turn = (ink: LaneInk, x: number, toX: number, from: number, { to = from + LANE_TURN, isDotted = false } = {}) => strokes.push({ kind: "turn", ink, x, toX, from, to, isDotted });
  /** Down to the top of a folding row at `top`, and dots through it; answers where the line goes on. */
  const fold = (ink: LaneInk, x: number, from: number, top: number) => {
    line(ink, x, from, top + FOLD.solidTo);
    line(ink, x, top + FOLD.dotsFrom, top + FOLD.dotsTo, true);
    return top + FOLD.solidFrom;
  };

  const tops: number[] = [];
  let bottom = 0;
  /** The tops of the lines' names, in the order of the sections. */
  const names: number[] = [];
  let hasHeld = false;
  for (const item of items) {
    if (item.kind === "row") tops[item.index] = bottom;
    if (item.kind === "section") names.push(bottom);
    if (item.kind === "held") hasHeld = true;
    bottom += item.height;
  }
  /** Of the row's title. */
  const middle = (index: number) => tops[index]! + (rows[index]!.kind === "live" ? NAME_MIDDLE : rowHeight(rows[index]!) - COMMIT_HEIGHT / 2);

  /** Where a line begins, goes on and ends, as far as its rows say. */
  const spans = { mine: { from: null as number | null, to: null as number | null }, trunk: { from: null as number | null, to: null as number | null } };
  const reach = (of: TreeRow["line"], at: number) => {
    if (of === "alone") return;
    const span = spans[of];
    span.from = Math.min(span.from ?? at, at);
    span.to = Math.max(span.to ?? at, at);
  };
  const beginsAt = (of: "mine" | "trunk") => (facts.isLineLive[of] ? NAME_MIDDLE : LINE_BEGINS);
  // Each begins at its name, over its newest commit.
  const hasMine = hasHeld || rows.some(({ line: of }) => of === "mine");
  if (hasMine && names[0] !== undefined) reach("mine", names[0] + beginsAt("mine"));
  const trunkName = names[hasMine ? 1 : 0];
  if (trunkName !== undefined && rows.some(({ line: of }) => of === "trunk")) reach("trunk", trunkName + beginsAt("trunk"));
  let myFold: number | null = null;
  let joinAt: number | null = null;

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]!;
    if (row.kind === "commit") {
      reach(row.line, middle(index));
      if (row.line === "trunk" && row.commit.hash === facts.meets) joinAt = middle(index);
    }
    if (row.kind === "more" && row.under === null) {
      if (row.more.of === "line") myFold = tops[index]!;
      else if (row.line !== "alone") {
        turn(inkOfLine(row.line, facts.isTrunkMine), besideOf(row.line), xOf(row.line), middle(index), { isDotted: true });
        reach(row.line, middle(index) + LANE_TURN);
      }
      continue;
    }
    if (row.kind === "live") {
      turn(inkOf(row, facts), besideOf(row.line), xOf(row.line), middle(index), { isDotted: true });
      reach(row.line, middle(index) + LANE_TURN);
    }
    if (row.kind !== "twig" && !(row.kind === "commit" && row.isOpen)) continue;

    let last = index;
    while (isUnderAnother(rows[last + 1])) last += 1;
    const x = besideOf(row.line);
    const lineX = xOf(row.line);
    const isTwig = row.kind === "twig";
    const ink = inkOf(row, facts);
    const start = middle(isTwig ? index : index + 1);
    if (isTwig) line(ink, x, tops[index]! + (isLiveRow(row, facts) ? NAME_MIDDLE : TWIG_BEGINS), start - (isFolded(row) ? RING_RADIUS : 0), isLiveRow(row, facts));
    else {
      if (last === index) continue;
      turn(ink, lineX, x, start - LANE_TURN);
    }
    let end = middle(last);
    if (rows[last]!.kind === "more") end = fold(ink, x, start, tops[last]!);
    else if (last > index) line(ink, x, start, end);
    if (row.line === "alone") continue;
    turn(ink, x, lineX, end);
    reach(row.line, end + LANE_TURN);
  }

  const { mine, trunk } = spans;
  const trunkInk = inkOfLine("trunk", facts.isTrunkMine);
  if (trunk.from !== null && trunk.to !== null) line(trunkInk, xOf("trunk"), joinAt === null ? trunk.from : Math.min(trunk.from, joinAt), facts.hasOlder ? bottom : trunk.to);

  if (mine.from !== null && mine.to !== null) {
    const goesOn = facts.meets !== null && !facts.isTrunkMine;
    let from = mine.from;
    if (myFold !== null) from = fold("mine", xOf("mine"), mine.from, myFold);
    // It meets the trunk a little over the commit both have.
    const turnAt = joinAt === null ? null : joinAt - COMMIT_HEIGHT;
    if (!goesOn) line("mine", xOf("mine"), from, mine.to);
    else if (turnAt === null) line("mine", xOf("mine"), from, facts.hasOlder ? bottom : mine.to);
    else {
      line("mine", xOf("mine"), from, turnAt);
      turn("mine", xOf("mine"), xOf("trunk"), turnAt);
    }
  }
  return strokes;
}

/** The strokes that show between `from` and `to`, each line cut to that. */
export const strokesBetween = (strokes: readonly Stroke[], from: number, to: number): Stroke[] =>
  strokes.flatMap((stroke): Stroke[] => {
    if (stroke.from > to || stroke.to < from) return [];
    return stroke.kind !== "line" || stroke.isDotted ? [stroke] : [{ ...stroke, from: Math.max(from, stroke.from), to: Math.min(to, stroke.to) }];
  });
