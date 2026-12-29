import { FILES_A_CALL, type GitFileLines } from "@/shared/lib/git/repository/changes";

import type { PaneFile } from "./pane-file";
import type { ReadFile } from "./read-files";

/** A file's lines as they were answered, and when: a list read before that says nothing about them. */
export interface HeldLines {
  answer: GitFileLines;
  landedAtMs: number;
}

export interface LinesState {
  held: ReadonlyMap<string, HeldLines>;
  /** Folded files the person opened. */
  opened: ReadonlySet<string>;
  /** Files whose lines stood on the screen, on this visit or an earlier one. Atlas never renews those by itself. */
  seen: ReadonlyMap<string, ReadFile>;
  /** When the list of files was last read. */
  listReadAtMs: number;
}

/** The list has since seen the file in another state than its lines are of. */
function isOld(file: PaneFile, held: HeldLines, listReadAtMs: number): boolean {
  return held.answer.stamp !== null && held.answer.stamp !== file.stamp && listReadAtMs > held.landedAtMs;
}

/** An answer about an uncommitted file that says of no state what it holds: the lines could not be read. */
export const isUnread = (answer: GitFileLines): boolean => answer.stamp === null;

/**
 * The person read it in another state than the list, or lines that landed since, say it is in: that stands
 * until *Read again*. So does one whose lines could not be read, for nobody was shown the state it is in.
 */
export function isStale(file: PaneFile, { held, seen, listReadAtMs }: LinesState): boolean {
  if (file.stamp === null) return false;
  // The person settles it by changing it, and *Finish merge* takes it as it is by then.
  if (file.conflict) return false;
  const answer = held.get(file.path)?.answer;
  if (answer && isUnread(answer)) return true;
  const read = seen.get(file.path);
  if (read === undefined) return false;
  const stamp = answer?.stamp ?? read.stamp;
  return stamp !== read.stamp || (file.stamp !== read.stamp && listReadAtMs > read.landedAtMs);
}

/** Its lines wait for a press, by the list's count or by the answer's. */
export function isFolded(file: PaneFile, { held, opened }: LinesState): boolean {
  if (!file.hasLines || opened.has(file.path)) return false;
  const content = held.get(file.path)?.answer.content;
  return content ? content.form === "none" && content.why === "folded" : file.folded;
}

/** It has no lines yet and gets them without a press. One read in an earlier state waits: new lines would pass for the ones read. */
export function isAwaited(file: PaneFile, state: LinesState): boolean {
  if (!file.hasLines || state.held.has(file.path) || isFolded(file, state)) return false;
  return state.opened.has(file.path) || !isStale(file, state);
}

/** The files of `near`, nearest first, whose lines are to be asked for now: one call's worth. */
export function filesToAsk(near: readonly PaneFile[], state: LinesState): string[] {
  const wanted = near.filter((file) => {
    if (!file.hasLines) return false;
    const lines = state.held.get(file.path);
    if (lines === undefined) return isAwaited(file, state);
    const content = lines.answer.content;
    if (content.form === "none" && content.why === "folded" && state.opened.has(file.path)) return true;
    return (file.conflict !== undefined || !state.seen.has(file.path)) && isOld(file, lines, state.listReadAtMs);
  });
  return wanted.slice(0, FILES_A_CALL).map((file) => file.path);
}
