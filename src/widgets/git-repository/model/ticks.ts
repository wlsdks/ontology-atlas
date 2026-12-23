import type { GitChangedRow } from "@/shared/lib/git/repository/changes";

/**
 * Which files go into the next commit. Rust proposes a tick for each row; this remembers what the
 * person changed about it, and what appeared after they began. Pure, so each rule is tested without
 * a screen.
 */
export interface Ticks {
  /** What the person said of a file, which outlives every read that still lists the file. */
  byHand: ReadonlyMap<string, boolean>;
  /**
   * The ticks as they stood when the person first changed one or typed a message: from then on Rust's
   * proposals change nothing by themselves. `null` before that.
   */
  begun: ReadonlyMap<string, boolean> | null;
}

export const NO_TICKS: Ticks = { byHand: new Map(), begun: null };

type Row = Pick<GitChangedRow, "path" | "startsTicked" | "leftOut" | "noTick">;

/** Never ticked by *Select all*, nor by itself after the person began: each needs its own press. */
function needsItsOwnPress(row: Row): boolean {
  return row.leftOut === "secret" || row.leftOut === "partlyStaged" || row.leftOut === "tooLarge";
}

export function isTicked(ticks: Ticks, row: Row): boolean {
  if (row.noTick) return false;
  const byHand = ticks.byHand.get(row.path);
  if (byHand !== undefined) return byHand;
  if (!ticks.begun) return row.startsTicked;
  return ticks.begun.get(row.path) === true && !needsItsOwnPress(row);
}

/** It appeared after the person began, and they have not chosen about it yet. */
export function isLate(ticks: Ticks, row: Row): boolean {
  return ticks.begun !== null && !ticks.begun.has(row.path) && !ticks.byHand.has(row.path);
}

/** The person touched a tick or the message: what stands now is their choice. */
export function begin(ticks: Ticks, rows: readonly Row[]): Ticks {
  if (ticks.begun) return ticks;
  return { ...ticks, begun: new Map(rows.map((row) => [row.path, isTicked(ticks, row)])) };
}

export function setTick(ticks: Ticks, rows: readonly Row[], path: string, on: boolean): Ticks {
  return { ...begin(ticks, rows), byHand: new Map(ticks.byHand).set(path, on) };
}

/** Whether *Select all* would add a file. */
export function canSelectMore(ticks: Ticks, rows: readonly Row[]): boolean {
  return rows.some((row) => !row.noTick && !needsItsOwnPress(row) && !isTicked(ticks, row));
}

/** The heading's tick: every file but the exceptions; or none, when nothing more would be selected. */
export function toggleAll(ticks: Ticks, rows: readonly Row[]): Ticks {
  const selects = canSelectMore(ticks, rows);
  const byHand = new Map(ticks.byHand);
  for (const row of rows) {
    if (row.noTick || (selects && needsItsOwnPress(row))) continue;
    byHand.set(row.path, selects);
  }
  return { ...begin(ticks, rows), byHand };
}

/**
 * After a read: a choice about a file that is no longer changed ends, so the same name changed again
 * later is a new file to choose about.
 */
export function keepListed(ticks: Ticks, rows: readonly Row[]): Ticks {
  const listed = new Set(rows.map((row) => row.path));
  const gone = (paths: Iterable<string>) => [...paths].some((path) => !listed.has(path));
  if (!gone(ticks.byHand.keys()) && !(ticks.begun && gone(ticks.begun.keys()))) return ticks;
  const kept = (choices: ReadonlyMap<string, boolean>) => new Map([...choices].filter(([path]) => listed.has(path)));
  return { byHand: kept(ticks.byHand), begun: ticks.begun && kept(ticks.begun) };
}

/** The files that could go into the commit and do not. */
export function leftOutOf(ticks: Ticks, rows: readonly Row[]): string[] {
  return rows.filter((row) => !row.noTick && !isTicked(ticks, row)).map((row) => row.path);
}

/**
 * After a commit the next one begins: what was left out at the press stays out by hand, and a file
 * that changes from now on is proposed again, one of the committed files too.
 */
export function afterCommit(leftOut: readonly string[]): Ticks {
  return { byHand: new Map(leftOut.map((path) => [path, false])), begun: null };
}
