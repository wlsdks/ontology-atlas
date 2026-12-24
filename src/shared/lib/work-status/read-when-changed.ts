/** What is known of a worktree without reading it, as Rust tells it from stats and from macOS's notices. */
export interface WorktreeNow {
  /** Moves with a commit, a switch, a staged change, a push and a fetch that moved the base. Absent: it could not be taken. */
  stamp: string | undefined;
  /** Every changed file after this is told; `null` where nobody watches, or the watcher reported an error. */
  watchedSinceMs: number | null;
  lastChangeAtMs: number | null;
}

/** When the last read began, and the stamp from before it. */
export interface LastRead {
  atMs: number;
  stamp: string | null;
}

export type ReadDue = 'changed' | 'beat';

/** A worktree is read at most this often, however often it changes. */
export const READ_GAP_MS = 10_000;

/**
 * How often a watched worktree is read though nothing told of a change. A watcher misses some: macOS
 * drops notices on a busy computer and says so not always, and Atlas drops a path Git did not judge.
 */
export const WATCHED_BEAT_MS = 60_000;

/**
 * Why a worktree is due to be read again: it changed since the last read, or its beat came. A read that
 * began before the watch did may have missed what came between, so it keeps the pace of an unwatched one.
 * One from the future was dated before the clock was set back: nothing can be compared with it, so it is due.
 */
export function readDue(last: LastRead, now: WorktreeNow, beatMs: number | null, nowMs: number, gapMs = READ_GAP_MS): ReadDue | null {
  const agoMs = nowMs - last.atMs;
  if (agoMs < 0) return 'beat';
  if (agoMs < gapMs) return null;
  if (now.stamp !== undefined && now.stamp !== last.stamp) return 'changed';
  if (now.lastChangeAtMs !== null && now.lastChangeAtMs > last.atMs) return 'changed';
  if (beatMs === null) return null;
  const isTold = now.stamp !== undefined && now.watchedSinceMs !== null && now.watchedSinceMs <= last.atMs;
  return agoMs >= (isTold ? Math.max(beatMs, WATCHED_BEAT_MS) : beatMs) ? 'beat' : null;
}
