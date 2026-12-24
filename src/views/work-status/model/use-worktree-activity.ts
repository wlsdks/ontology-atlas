import { useEffect, useRef, useState } from 'react';
import { readActivityStamps, readWorktreeActivity, type WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { PARTIAL_AGAIN_MS, createJudge, type Judge } from '@/shared/lib/work-status/late-read';

/** How often the visible screen stats each worktree's `HEAD`, `index` and reflog right after a read. */
export const STAMP_INTERVAL_MS = 1000;
/** While no worktree is due the interval doubles up to this. */
const STAMP_SLOWEST_MS = 4000;
/** A worktree is read at most this often, however often its stamp moves. */
export const ACTIVITY_MIN_GAP_MS = 10_000;
/** Every worktree is read once at once; after that they share this many reads a minute. */
export const READS_A_MINUTE = 6;
const MINUTE_MS = 60_000;
/**
 * A worktree an agent works in is read this often even when nothing was staged, so an edit shows
 * within it. A read costs about 0.4 s of `git` CPU on a repository of 22,000 files.
 */
export const ACTIVITY_BEAT_MS = MINUTE_MS / READS_A_MINUTE;
/**
 * Rust drops the uncommitted lists 10 s after the last ask, and only a read fills them. An ask that
 * starts within this long of the last one still found them held.
 */
const LISTS_SURELY_HELD_MS = 9_000;

/** The beat for one worktree when this many are running: 10 s alone, 2 minutes for twelve. */
export function beatFor(runningCount: number): number {
  return ACTIVITY_BEAT_MS * Math.max(1, runningCount);
}

interface Visit {
  atMs: number;
  stamp: string | null;
  /**
   * When to read again though nothing changed and no agent runs there: on the beat after no answer
   * (it failed, or Rust was busy with another), after this many ms when Git ran out of time or left a part out.
   */
  again: 'onBeat' | number | null;
}

/**
 * What a room holds after Git did not answer for its worktree: the shape Rust sends when `git log` and
 * `git status` fail, so the room says its files were not read instead of reading forever.
 */
export const ACTIVITY_NOT_READ: WorktreeActivity = Object.freeze({ stamp: '', commits: null, onBase: false, uncommitted: null, latestFile: null, files: [], removedFiles: [], readAtMs: 0, behind: null, unpushed: null, committedFiles: [], committedCount: null, whole: false });

/**
 * What to show after a read. Files Git did not list are the ones held, with the time they were read,
 * beside the new commits; a late read leaves all but the count a push would send, which may have grown.
 */
function shownAfter(read: WorktreeActivity | 'late', held: WorktreeActivity | undefined): WorktreeActivity {
  if (read === 'late') return held ? { ...held, unpushed: null } : ACTIVITY_NOT_READ;
  if (read.uncommitted !== null || read.whole || !held?.uncommitted) return read;
  const { uncommitted, latestFile, files, removedFiles, readAtMs } = held;
  return { ...read, uncommitted, latestFile, files, removedFiles, readAtMs };
}

/** Without the push counts of worktrees whose stamp moved since, or cannot be read. */
function withoutOldCounts(activity: ReadonlyMap<string, WorktreeActivity>, stamps: Readonly<Record<string, string>> | null): ReadonlyMap<string, WorktreeActivity> {
  const isOld = ([key, held]: [string, WorktreeActivity]) => held.unpushed !== null && stamps?.[key] !== held.stamp;
  if (![...activity].some(isOld)) return activity;
  return new Map([...activity].map(entry => [entry[0], isOld(entry) ? { ...entry[1], unpushed: null } : entry[1]]));
}

type ActivityDue = 'changed' | 'beat';

/**
 * Why a worktree read before is due again: its stamp moved or a file change was counted since, or
 * its beat came; `null` when it is not, and always within ten seconds of its last read.
 */
export function activityDue(visit: Visit, stamp: string | undefined, beatMs: number | null, nowMs: number, changedAtMs: number | null = null): ActivityDue | null {
  if (nowMs - visit.atMs < ACTIVITY_MIN_GAP_MS) return null;
  if (stamp !== undefined && stamp !== visit.stamp) return 'changed';
  if (changedAtMs !== null && changedAtMs > visit.atMs) return 'changed';
  return beatMs !== null && nowMs - visit.atMs >= beatMs ? 'beat' : null;
}

/**
 * The worktree to read next: one never read, in the order given; else, while this minute has reads
 * left, one that changed; else one whose beat came. Among equals the one read longest ago.
 */
export function nextToRead(
  order: readonly string[],
  visits: ReadonlyMap<string, Visit>,
  readsAtMs: readonly number[],
  dueOf: (key: string, visit: Visit) => ActivityDue | null,
  nowMs: number,
): string | undefined {
  const unread = order.find(key => !visits.has(key));
  if (unread !== undefined) return unread;
  if (readsAtMs.filter(atMs => nowMs - atMs < MINUTE_MS).length >= READS_A_MINUTE) return undefined;
  let next: { key: string; due: ActivityDue; atMs: number } | undefined;
  for (const key of order) {
    const visit = visits.get(key);
    const due = visit && dueOf(key, visit);
    if (!due) continue;
    const isSooner = !next || (due === next.due ? visit.atMs < next.atMs : due === 'changed');
    if (isSooner) next = { key, due, atMs: visit.atMs };
  }
  return next?.key;
}

/**
 * Each shown worktree's newest commit subjects and uncommitted files. While the screen is visible
 * it stats the worktrees every one to four seconds (slower while none is due) and reads, one at a
 * time, the one `nextToRead` names. A worktree nobody works in costs nothing after its first read;
 * a hidden screen asks nothing, and after a pause that outlived Rust's lists each is read again.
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
    const judges = new Map<string, Judge>();
    const judgeOf = (key: string) => {
      const judge = judges.get(key) ?? createJudge(ACTIVITY_MIN_GAP_MS);
      judges.set(key, judge);
      return judge;
    };
    const visits = new Map<string, Visit>();
    let readsAtMs: number[] = [];
    let listsHeldAtMs: number | null = null;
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
        const askedAtMs = Date.now();
        if (listsHeldAtMs !== null && askedAtMs - listsHeldAtMs >= LISTS_SURELY_HELD_MS) visits.clear();
        listsHeldAtMs = askedAtMs;
        const stampsRead = await readActivityStamps(root);
        // eslint-disable-next-line no-restricted-syntax -- unread, every worktree is read on its beat instead of when its stamp moves
        const stamps = stampsRead.kind === 'ok' ? stampsRead.value : null;
        if (cancelled) return;
        setState(current => (current.root === root ? { root, activity: withoutOldCounts(current.activity, stamps) } : current));
        for (;;) {
          if (cancelled || !visible()) return;
          const { keys: order, running: live, baseBranch: base, changedAt: changed } = wanted.current;
          const nowMs = Date.now();
          const beatMs = beatFor(live.size);
          const dueOf = (candidate: string, visit: Visit) => {
            const onBeat = live.has(candidate) || visit.again === 'onBeat';
            const dueEveryMs = typeof visit.again === 'number' ? Math.max(beatMs, visit.again) : onBeat ? beatMs : null;
            return activityDue(visit, stamps?.[candidate], dueEveryMs, nowMs, changed.get(candidate) ?? null);
          };
          const key = nextToRead(order, visits, readsAtMs, dueOf, nowMs);
          if (key === undefined) return;
          didRead = true;
          visits.set(key, { atMs: nowMs, stamp: stamps?.[key] ?? null, again: 'onBeat' });
          readsAtMs = [...readsAtMs.filter(atMs => nowMs - atMs < MINUTE_MS), nowMs];
          const reply = judgeOf(key)(await readWorktreeActivity(root, key, base));
          if (cancelled) return;
          const read = reply.kind === 'ok' ? reply.value : reply.kind === 'late' ? 'late' : ACTIVITY_NOT_READ;
          if (read === null) continue;
          if (read !== ACTIVITY_NOT_READ) {
            const endedAtMs = Date.now();
            const againMs = reply.kind === 'late' ? reply.afterMs : PARTIAL_AGAIN_MS;
            const isMissingPart = read === 'late' || !read.whole || read.uncommitted === null;
            visits.set(key, { atMs: isMissingPart ? endedAtMs : nowMs, stamp: read === 'late' ? stamps?.[key] ?? null : read.stamp, again: isMissingPart ? againMs : null });
            // A late read was an ask too: Rust renews its lists as it ends.
            listsHeldAtMs = endedAtMs;
          }
          setState(current => {
            const held = current.root === root ? current.activity : EMPTY;
            return { root, activity: new Map(held).set(key, shownAfter(read, held.get(key))) };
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
