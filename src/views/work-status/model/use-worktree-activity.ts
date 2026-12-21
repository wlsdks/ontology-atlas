import { useEffect, useRef, useState } from 'react';
import { readActivityStamps, readWorktreeActivity, type WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

/** How often the visible screen stats each worktree's `HEAD`, `index` and reflog right after a read. */
export const STAMP_INTERVAL_MS = 1000;
/** While no worktree is due the interval doubles up to this. */
const STAMP_SLOWEST_MS = 4000;
/** A worktree is read at most this often, however often its stamp moves. */
export const ACTIVITY_MIN_GAP_MS = 10_000;
/**
 * A worktree an agent works in is read this often even when nothing was staged, so an edit shows
 * within it. Beats share about four reads a minute across every running worktree: a read costs
 * about 150 ms of `git` CPU on a repository of 8,000 files, mostly `git status`.
 */
export const ACTIVITY_BEAT_MS = 15_000;

/** The beat for one worktree when this many are running: 15 s alone, 90 s for six. */
export function beatFor(runningCount: number): number {
  return ACTIVITY_BEAT_MS * Math.max(1, runningCount);
}

interface Visit {
  atMs: number;
  stamp: string | null;
  /** The read got no answer: it failed, or Rust was busy with another. Due again on the beat, running or not. */
  unanswered: boolean;
}

/**
 * What a room holds after Git did not answer for its worktree: the shape Rust sends when `git log` and
 * `git status` fail, so the room says its files were not read instead of reading forever.
 */
export const ACTIVITY_NOT_READ: WorktreeActivity = Object.freeze({ stamp: '', commits: null, onBase: false, uncommitted: null, latestFile: null, files: [], behind: null, unpushed: null, committedFiles: [], committedCount: null });

/**
 * Whether a worktree's activity is due: never read, its stamp moved, its beat came, or a file
 * change was counted since the last read, and not read in the last ten seconds.
 */
export function activityDue(visit: Visit | undefined, stamp: string | undefined, beatMs: number | null, nowMs: number, changedAtMs: number | null = null): boolean {
  if (!visit) return true;
  if (nowMs - visit.atMs < ACTIVITY_MIN_GAP_MS) return false;
  return (stamp !== undefined && stamp !== visit.stamp)
    || (beatMs !== null && nowMs - visit.atMs >= beatMs)
    || (changedAtMs !== null && changedAtMs > visit.atMs);
}

/**
 * Each shown worktree's newest commit subjects and uncommitted files. While the screen is visible
 * it stats the worktrees every one to four seconds (slower while none is due) and reads, one worktree at a time and in the order given,
 * those whose `HEAD` or index moved or whose beat came. A worktree nobody works in costs nothing
 * after its first read; a hidden screen asks nothing.
 */
export function useWorktreeActivity(
  root: string | null,
  baseBranch: string | null,
  /** The worktrees shown as rooms, the stage first. */
  keys: readonly string[],
  running: ReadonlySet<string>,
  /** When the pulse last counted a file change in each worktree, in milliseconds. */
  changedAt: ReadonlyMap<string, number> = NO_CHANGES,
): ReadonlyMap<string, WorktreeActivity> {
  const [state, setState] = useState<{ root: string | null; activity: ReadonlyMap<string, WorktreeActivity> }>({ root: null, activity: new Map() });
  const wanted = useRef({ keys, running, baseBranch, changedAt });
  useEffect(() => {
    wanted.current = { keys, running, baseBranch, changedAt };
  }, [keys, running, baseBranch, changedAt]);

  useEffect(() => {
    if (!root) return;
    let cancelled = false;
    let busy = false;
    let timer: CancelDelay | undefined;
    let watching = false;
    let wait = STAMP_INTERVAL_MS;
    const visits = new Map<string, Visit>();
    const visible = () => document.visibilityState === 'visible';

    const tick = async () => {
      if (!visible()) return;
      if (busy) {
        timer = pollAgain(() => void tick(), wait);
        return;
      }
      busy = true;
      let didRead = false;
      try {
        // Unread, every worktree is read on its beat instead of when its stamp moves.
        const stamps = await readActivityStamps(root).catch((error: unknown) => {
          reportWebviewError('unhandledrejection', error);
          return null;
        });
        for (;;) {
          if (cancelled || !visible()) return;
          const { keys: order, running: live, baseBranch: base, changedAt: changed } = wanted.current;
          const nowMs = Date.now();
          const beatMs = beatFor(live.size);
          const key = order.find(candidate => {
            const visit = visits.get(candidate);
            const onBeat = live.has(candidate) || visit?.unanswered === true;
            return activityDue(visit, stamps?.[candidate], onBeat ? beatMs : null, nowMs, changed.get(candidate) ?? null);
          });
          if (key === undefined) return;
          didRead = true;
          visits.set(key, { atMs: nowMs, stamp: stamps?.[key] ?? null, unanswered: true });
          const read = await readWorktreeActivity(root, key, base).catch((): WorktreeActivity => ACTIVITY_NOT_READ);
          if (cancelled) return;
          if (read === null) continue;
          if (read !== ACTIVITY_NOT_READ) visits.set(key, { atMs: nowMs, stamp: read.stamp, unanswered: false });
          setState(current => {
            const activity = new Map(current.root === root ? current.activity : []);
            activity.set(key, read);
            return { root, activity };
          });
        }
      } finally {
        busy = false;
        wait = didRead ? STAMP_INTERVAL_MS : Math.min(STAMP_SLOWEST_MS, wait * 2);
        if (!cancelled && watching) timer = pollAgain(() => void tick(), wait);
      }
    };

    /** Starts the watch with a read now while the screen is visible; a hidden screen leaves it stopped. */
    const schedule = () => {
      timer?.();
      timer = undefined;
      wait = STAMP_INTERVAL_MS;
      watching = visible();
      if (watching) void tick();
    };
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      cancelled = true;
      timer?.();
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [root]);

  return state.root === root ? state.activity : EMPTY;
}

const EMPTY: ReadonlyMap<string, WorktreeActivity> = new Map();
const NO_CHANGES: ReadonlyMap<string, number> = new Map();
