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

/**
 * Whether the watcher can be believed. macOS loses notices under load and reports nothing, so a read is
 * the only witness: one that finds other files, with the same stamp and no notice, proves a loss. From
 * then on, for `DOUBT_MS`, the worktree counts as one nobody watches.
 */
export function createWatchTrust() {
  const last = new Map<string, FoundFiles>();
  const unexplained = new Map<string, { afterMs: number; foundAtMs: number }>();
  let doubtedUntilMs = 0;
  return {
    found(key: string, read: FoundFiles, watchedSinceMs: number | null) {
      const before = last.get(key);
      last.set(key, read);
      if (!before || read.stamp === null || before.stamp !== read.stamp || before.files === read.files) return;
      if (watchedSinceMs !== null && watchedSinceMs <= before.atMs) unexplained.set(key, { afterMs: before.atMs, foundAtMs: read.atMs });
    },
    /** `now`, without its watch while that is in doubt. */
    weigh(key: string, now: WorktreeNow, nowMs: number): WorktreeNow {
      const change = unexplained.get(key);
      if (change && nowMs - change.foundAtMs >= TOLD_WITHIN_MS) {
        unexplained.delete(key);
        const isTold = now.lastChangeAtMs !== null && now.lastChangeAtMs > change.afterMs;
        if (now.watchedSinceMs !== null && !isTold) doubtedUntilMs = nowMs + DOUBT_MS;
      }
      return nowMs < doubtedUntilMs ? { ...now, watchedSinceMs: null } : now;
    },
  };
}
