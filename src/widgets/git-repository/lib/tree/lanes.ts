import { ROW_HEIGHT, type ListItem } from "../list-items";
import { isTrunkMine, type TreeRead, type TreeRow } from "./rows";

/** `--git-lane-step` and `--git-lane-turn`: a path takes no CSS value. */
export const LANE_STEP = 14;
export const LANE_TURN = 24;

/** The checked-out branch's line, or any other. */
export type LaneInk = "mine" | "quiet";

export type Stroke = { ink: LaneInk; isDotted: boolean } & (
  | { kind: "line"; x: number; from: number; to: number }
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
  /** The commit of the trunk where the checked-out branch's line ends. */
  meets: string | null;
  /** The checked-out branch has no commit of its own: it stands on `meets`. */
  isMineHeld: boolean;
  /** The trunk has commits that are not read. */
  hasOlder: boolean;
}

export const laneFacts = ({ tree, hasOlder }: TreeRead): LaneFacts => ({
  isTrunkMine: isTrunkMine(tree), meets: tree.mine?.meets ?? null, isMineHeld: !isTrunkMine(tree) && tree.mine?.rows.length === 0, hasOlder,
});

/** How a line stops at a row that stands for commits nobody opened: solid, dots, solid. */
const FOLD = { solidTo: 4, dotsFrom: 10, dotsTo: ROW_HEIGHT - 6, solidFrom: ROW_HEIGHT - 2 };
export const RING_RADIUS = 3.75;

const xOf = (line: TreeRow["line"]): number => (line === "mine" ? 0 : LANE_STEP);
const besideOf = (line: TreeRow["line"]): number => (line === "alone" ? xOf("trunk") : xOf(line)) + LANE_STEP;
const inkOf = (line: TreeRow["line"], isTrunkMine: boolean): LaneInk => (line === "mine" || (line === "trunk" && isTrunkMine) ? "mine" : "quiet");

/** Whether a twig stands for commits that are not under it. */
const isFolded = (row: TreeRow): boolean => row.kind === "twig" && !row.isOpen && row.twig.rows > 1;

/** What stands on a line in the middle of `row`; `null` where it only passes. */
export function markOf(row: TreeRow, { isTrunkMine, isMineHeld, meets }: LaneFacts): LaneMark | null {
  if (row.kind === "more") return null;
  if (row.kind === "commit") return { x: xOf(row.line), ink: isMineHeld && row.commit.hash === meets ? "mine" : inkOf(row.line, isTrunkMine), isRing: false };
  return { x: besideOf(row.line), ink: "quiet", isRing: isFolded(row) };
}

const isUnderAnother = (row: TreeRow | undefined): boolean => row?.kind === "inner" || (row?.kind === "more" && row.under !== null);

/** Every line of the tree from its first row to its last. Linear in the items. */
export function treeStrokes(items: readonly ListItem[], rows: readonly TreeRow[], facts: LaneFacts): Stroke[] {
  const strokes: Stroke[] = [];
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
  let heldAt: number | null = null;
  for (const item of items) {
    if (item.kind === "row") tops[item.index] = bottom;
    if (item.kind === "held") heldAt = bottom + item.height / 2;
    bottom += item.height;
  }
  const middle = (index: number) => tops[index]! + ROW_HEIGHT / 2;

  /** Where a line begins, goes on and ends, as far as its rows say. */
  const spans = { mine: { from: heldAt, to: heldAt }, trunk: { from: null as number | null, to: null as number | null } };
  const reach = (of: TreeRow["line"], at: number) => {
    if (of === "alone") return;
    const span = spans[of];
    span.from = Math.min(span.from ?? at, at);
    span.to = Math.max(span.to ?? at, at);
  };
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
        turn("quiet", besideOf(row.line), xOf(row.line), middle(index), { isDotted: true });
        reach(row.line, middle(index) + LANE_TURN);
      }
      continue;
    }
    if (row.kind !== "twig" && !(row.kind === "commit" && row.isOpen)) continue;

    let last = index;
    while (isUnderAnother(rows[last + 1])) last += 1;
    const x = besideOf(row.line);
    const lineX = xOf(row.line);
    const isTwig = row.kind === "twig";
    const start = middle(isTwig ? index : index + 1);
    if (!isTwig) {
      if (last === index) continue;
      turn("quiet", lineX, x, start - LANE_TURN);
    }
    let end = middle(last);
    if (rows[last]!.kind === "more") end = fold("quiet", x, start, tops[last]!);
    else if (last > index) line("quiet", x, start, end);
    if (row.line === "alone") continue;
    turn("quiet", x, lineX, isFolded(row) ? end + RING_RADIUS : end, { to: end + LANE_TURN });
    reach(row.line, end + LANE_TURN);
  }

  const { mine, trunk } = spans;
  const trunkInk = inkOf("trunk", facts.isTrunkMine);
  if (trunk.from !== null && trunk.to !== null) line(trunkInk, xOf("trunk"), joinAt === null ? trunk.from : Math.min(trunk.from, joinAt), facts.hasOlder ? bottom : trunk.to);

  if (mine.from !== null && mine.to !== null) {
    const goesOn = facts.meets !== null && !facts.isTrunkMine;
    let from = mine.from;
    if (myFold !== null) from = fold("mine", xOf("mine"), mine.from, myFold);
    // It meets the trunk a little over the commit both have.
    const turnAt = joinAt === null ? null : joinAt - ROW_HEIGHT;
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
    return stroke.kind === "turn" || stroke.isDotted ? [stroke] : [{ ...stroke, from: Math.max(from, stroke.from), to: Math.min(to, stroke.to) }];
  });
