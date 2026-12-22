import { FILES_A_CALL, type GitFileLines } from "@/shared/lib/git/repository/changes";

import type { PaneFile } from "./pane-file";

/** A file's lines as they were answered, and when: a list read before that says nothing about them. */
export interface HeldLines {
  answer: GitFileLines;
  landedAtMs: number;
}

export interface LinesState {
  held: ReadonlyMap<string, HeldLines>;
  /** Folded files the person opened. */
  opened: ReadonlySet<string>;
  /** Files whose lines stood on the screen. Atlas never renews those by itself. */
  seen: ReadonlySet<string>;
  /** When the list of files was last read. */
  listReadAtMs: number;
}

/** The list has since seen the file in another state than its lines are of. */
function isOld(file: PaneFile, held: HeldLines, listReadAtMs: number): boolean {
  return held.answer.stamp !== null && held.answer.stamp !== file.stamp && listReadAtMs > held.landedAtMs;
}

/** Its lines were read by the person and are out of date: they stay until *Read again*. */
export function isStale(file: PaneFile, { held, seen, listReadAtMs }: LinesState): boolean {
  const lines = held.get(file.path);
  return lines !== undefined && seen.has(file.path) && isOld(file, lines, listReadAtMs);
}

/** Its lines wait for a press, by the list's count or by the answer's. */
export function isFolded(file: PaneFile, { held, opened }: LinesState): boolean {
  if (!file.hasLines || opened.has(file.path)) return false;
  const content = held.get(file.path)?.answer.content;
  return content ? content.form === "none" && content.why === "folded" : file.folded;
}

/** The files of `near`, nearest first, whose lines are to be asked for now: one call's worth. */
export function filesToAsk(near: readonly PaneFile[], state: LinesState): string[] {
  const wanted = near.filter((file) => {
    if (!file.hasLines) return false;
    const lines = state.held.get(file.path);
    if (lines === undefined) return !isFolded(file, state);
    const content = lines.answer.content;
    if (content.form === "none" && content.why === "folded" && state.opened.has(file.path)) return true;
    return !state.seen.has(file.path) && isOld(file, lines, state.listReadAtMs);
  });
  return wanted.slice(0, FILES_A_CALL).map((file) => file.path);
}
