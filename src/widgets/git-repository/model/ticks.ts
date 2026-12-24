import type { GitChangedRow } from "@/shared/lib/git/repository/changes";

/**
 * Which files go into the next commit. Rust proposes a tick for each row; this remembers what the
 * person changed about it, and what appeared after they began. Pure, so each rule is tested without
 * a screen.
 */
export interface Ticks {
  /** What the person said of a file. Left out by hand, it stays out until they tick it or the app closes. */
  byHand: ReadonlyMap<string, boolean>;
  /**
   * The ticks as they stood when the person first changed one or typed a message: from then on Rust's
   * proposals change nothing by themselves. `null` before that. A file without a tick has none to stand.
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
  return { ...ticks, begun: new Map(rows.filter((row) => !row.noTick).map((row) => [row.path, isTicked(ticks, row)])) };
}

export function setTick(ticks: Ticks, rows: readonly Row[], path: string, on: boolean): Ticks {
  return { ...begin(ticks, rows), byHand: new Map(ticks.byHand).set(path, on) };
}

/** Whether *Select all* would add a file. */
export function canSelectMore(ticks: Ticks, rows: readonly Row[]): boolean {
  return rows.some((row) => !row.noTick && !needsItsOwnPress(row) && !isTicked(ticks, row));
}

/**
 * The heading's tick: every file but the exceptions; or none, when nothing more would be selected. Over a
 * narrowed list it is that of the files `shown`, and the others keep theirs.
 */
export function toggleAll(ticks: Ticks, rows: readonly Row[], shown: readonly Row[] = rows): Ticks {
  const selects = canSelectMore(ticks, shown);
  const byHand = new Map(ticks.byHand);
  for (const row of shown) {
    if (row.noTick || (selects && needsItsOwnPress(row))) continue;
    byHand.set(row.path, selects);
  }
  return { ...begin(ticks, rows), byHand };
}

/** One of the files `shown` that `tickOnly` would leave ticked: an exception only when it was ticked by itself. */
const staysIn = (ticks: Ticks, row: Row) => !row.noTick && (!needsItsOwnPress(row) || isTicked(ticks, row));

/** The ticks on the files `shown` and on no other, or `null` where that is what stands, or would leave none. */
export function tickOnly(ticks: Ticks, rows: readonly Row[], shown: readonly Row[]): { ticks: Ticks; count: number } | null {
  const chosen = new Set(shown.filter((row) => staysIn(ticks, row)).map((row) => row.path));
  if (chosen.size === 0 || rows.every((row) => isTicked(ticks, row) === chosen.has(row.path))) return null;
  const byHand = new Map(ticks.byHand);
  for (const row of rows) if (!row.noTick) byHand.set(row.path, chosen.has(row.path));
  return { ticks: { ...begin(ticks, rows), byHand }, count: chosen.size };
}

/**
 * After a read: a file that is no longer changed is chosen no more, so the same name changed again later
 * is a new file to choose about. That it was left out stands: a hook of another Git may have put it aside
 * for a moment, and it would come back into the commit unsaid.
 */
export function keepListed(ticks: Ticks, rows: readonly Row[]): Ticks {
  const listed = new Set(rows.map((row) => row.path));
  const kept = (choices: ReadonlyMap<string, boolean>, stays = (_on: boolean) => false) => {
    const left = [...choices].filter(([path, on]) => listed.has(path) || stays(on));
    return left.length < choices.size ? new Map(left) : choices;
  };
  const byHand = kept(ticks.byHand, (on) => !on);
  const begun = ticks.begun && kept(ticks.begun);
  return byHand === ticks.byHand && begun === ticks.begun ? ticks : { byHand, begun };
}

/** The files that could go into the commit and do not, those away from the list too. */
export function leftOutOf(ticks: Ticks, rows: readonly Row[]): string[] {
  const said = [...new Map([...(ticks.begun ?? []), ...ticks.byHand])].filter(([, on]) => !on).map(([path]) => path);
  const unticked = rows.filter((row) => !row.noTick && !isTicked(ticks, row)).map((row) => row.path);
  return [...new Set([...unticked, ...said])];
}

/**
 * After a commit the next one begins: what was left out at the press stays out by hand, and a file
 * that changes from now on is proposed again, one of the committed files too.
 */
export function afterCommit(leftOut: readonly string[]): Ticks {
  return { byHand: new Map(leftOut.map((path) => [path, false])), begun: null };
}
