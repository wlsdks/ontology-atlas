import type { GitRepositoryChanges } from "@/shared/lib/git/repository/changes";
import type { GitStopped } from "@/shared/lib/git/repository/merge";

/** One read of the folder: its changed files, and what Git was stopped in the middle of. */
export interface RepositoryRead extends GitRepositoryChanges {
  stopped: GitStopped | null;
}

/** What the page holds of the repository between two reads, and when it asks again. */
export interface ChangesRead {
  /** The answer drawn; `null` before the first one. */
  shown: RepositoryRead | null;
  shownAtMs: number;
  /** What the list has to say about itself. `since` and `file` are of the lock. */
  notice: { kind: "gitBusy" } | { kind: "lockLeft"; sinceMs: number; file: string } | { kind: "readFailed" } | null;
  /** The next read is far off, so the list says when it was read and offers to read again. */
  isSlow: boolean;
  /** The next read, counted from the end of this one. */
  nextInMs: number;
}

const EVERY_MS = 10_000;
const UNDER_A_LOCK_MS = 1_000;
/** A read this slow is felt by other programs, so the page waits ten times as long as it took. */
const SLOW_READ_MS = 1_000;
/** A lock this old belongs to a hook that takes its time: the rows are shown under a line that says so. */
const LOCK_IS_LONG_S = 10;
/** After ten minutes the likelier reason is a crash, and the line names the file to delete. */
const LOCK_IS_LEFT_S = 600;

export const NOTHING_READ: ChangesRead = { shown: null, shownAtMs: 0, notice: null, isSlow: false, nextInMs: EVERY_MS };

const isSlowRead = (answer: RepositoryRead) => answer.tookMs > SLOW_READ_MS;
/** The act ended between the two answers: the next read has the files as it left them. */
const isBetween = (answer: RepositoryRead) => answer.operation !== null && answer.stopped === null;
const pause = (answer: RepositoryRead) => (isSlowRead(answer) ? answer.tookMs * 10 : isBetween(answer) ? UNDER_A_LOCK_MS : EVERY_MS);

/**
 * Lays an answer over what is shown. While another Git writes, the rows it leaves may be of no moment
 * anybody meant, so those that stand stay until the lock is long; with none standing yet, the new ones
 * are shown at once under the same line. `isOwnLock`: Atlas itself holds it for the person's own press,
 * which has its own words, so no line speaks of another program. `hasActed`: the rows that stand are from
 * before a press of the person's own, so any answer is truer: kept, they would name the choice before it.
 */
export function landRead(before: ChangesRead, answer: RepositoryRead, nowMs: number, { isOwnLock = false, hasActed = false } = {}): ChangesRead {
  const { lock } = answer;
  const isSlow = isSlowRead(answer);
  if (!lock) return { shown: answer, shownAtMs: nowMs, notice: null, isSlow, nextInMs: pause(answer) };
  const isFirst = before.shown === null || before.notice?.kind === "gitBusy";
  if (!isFirst && !hasActed && lock.forSeconds < LOCK_IS_LONG_S) return { ...before, nextInMs: UNDER_A_LOCK_MS };
  const isLeft = lock.forSeconds >= LOCK_IS_LEFT_S;
  return {
    shown: answer,
    shownAtMs: nowMs,
    notice: isOwnLock
      ? null
      : isLeft
        ? { kind: "lockLeft", sinceMs: nowMs - lock.forSeconds * 1_000, file: lock.file }
        : { kind: "gitBusy" },
    isSlow,
    nextInMs: isLeft || isSlow ? pause(answer) : UNDER_A_LOCK_MS,
  };
}

/**
 * What a read comes to for the list. `held`: rows would move under the pointer, so it waits until that
 * leaves; a press of the person's own moved them itself. A short lock keeps the older rows, and the next
 * read is near.
 */
export function layOver(before: ChangesRead, answer: RepositoryRead, nowMs: number, { isOver, hasActed, isOwnLock }: { isOver: boolean; hasActed: boolean; isOwnLock: boolean }): { next: ChangesRead; stands: "shown" | "kept" | "held" } {
  const next = landRead(before, answer, nowMs, { isOwnLock, hasActed });
  if (next.shown !== answer) return { next, stands: "kept" };
  if (isOver && !hasActed && movesRows(before.shown, answer)) return { next: { ...before, nextInMs: next.nextInMs }, stands: "held" };
  return { next, stands: "shown" };
}

/** Another commit, branch or unfinished act: the bar says these too. */
export const hasMoved = (before: RepositoryRead | null, after: RepositoryRead) =>
  before !== null && (before.head !== after.head || before.branch !== after.branch || before.operation !== after.operation);

/** Nobody writes and nothing failed, so a change is what the next read waits for. */
export const isSettled = (read: ChangesRead) => read.nextInMs >= EVERY_MS && read.notice?.kind !== "readFailed";

/** A read that failed says nothing about the files: the last rows stay, with the time they were read. */
export function landFailure(before: ChangesRead): ChangesRead {
  return { ...before, notice: { kind: "readFailed" }, nextInMs: EVERY_MS };
}

/** Whether the rows differ in a way that moves them on the screen: another file, or another order. */
export function movesRows(before: GitRepositoryChanges | null, after: GitRepositoryChanges): boolean {
  if (!before) return false;
  if (before.rows.length !== after.rows.length) return true;
  return before.rows.some((row, index) => row.path !== after.rows[index]!.path);
}
