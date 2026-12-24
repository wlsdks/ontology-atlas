import type { WorktreeNow } from './read-when-changed';

/** A notice waits for Git's verdict on its path, at most one a worktree in ten seconds, and for the page's next ask. */
const TOLD_WITHIN_MS = 15_000;
/** A Mac too busy to tell of one change is likely to miss the next, and calms down in its own time. */
export const DOUBT_MS = 10 * 60_000;

/** What one read of a worktree found: `files` differs whenever its changed files do. */
export interface FoundFiles {
  files: string;
  atMs: number;
  stamp: string | null;
}

/** By repository, when its watcher last missed a change: longer than any screen is open. */
const doubtedAtMs = new Map<string, number>();

function isDoubted(repository: string, nowMs: number): boolean {
  const agoMs = nowMs - (doubtedAtMs.get(repository) ?? -Infinity);
  if (agoMs >= 0 && agoMs < DOUBT_MS) return true;
  doubtedAtMs.delete(repository);
  return false;
}

/**
 * Whether the watcher can be believed. macOS loses notices under load and reports nothing, so a read is
 * the only witness: one that finds other files, with the same stamp and no notice, proves a loss. From
 * then on, for `DOUBT_MS`, the worktrees of `repository` count as ones nobody watches, on the next visit
 * too. What changed while no watcher ran proves nothing: another one has begun since.
 */
export function createWatchTrust(repository: string) {
  const last = new Map<string, FoundFiles>();
  const unexplained = new Map<string, { afterMs: number; foundAtMs: number; stamp: string }>();
  return {
    found(key: string, read: FoundFiles, watchedSinceMs: number | null) {
      const before = last.get(key);
      last.set(key, read);
      if (!before || read.stamp === null || before.stamp !== read.stamp || before.files === read.files) return;
      if (watchedSinceMs !== null && watchedSinceMs <= before.atMs) unexplained.set(key, { afterMs: before.atMs, foundAtMs: read.atMs, stamp: read.stamp });
    },
    /** `now`, without its watch while that is in doubt. */
    weigh(key: string, now: WorktreeNow, nowMs: number): WorktreeNow {
      const change = unexplained.get(key);
      if (change && nowMs - change.foundAtMs >= TOLD_WITHIN_MS) {
        unexplained.delete(key);
        const isTold = now.lastChangeAtMs !== null && now.lastChangeAtMs > change.afterMs;
        // A commit or a staged file, seen only after the read that found it, explains the change too.
        const isSameStamp = now.stamp === change.stamp;
        const isSameWatch = now.watchedSinceMs !== null && now.watchedSinceMs <= change.afterMs;
        if (isSameWatch && isSameStamp && !isTold) doubtedAtMs.set(repository, nowMs);
      }
      return isDoubted(repository, nowMs) ? { ...now, watchedSinceMs: null } : now;
    },
  };
}
