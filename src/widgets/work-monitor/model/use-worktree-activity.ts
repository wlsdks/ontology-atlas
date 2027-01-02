import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { readActivityStamps, readWorktreeActivity, type WorktreeActivity, type WorktreePulse } from '@/shared/lib/work-status/tauri-work-status';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { PARTIAL_AGAIN_MS, createJudge, type Judge } from '@/shared/lib/work-status/late-read';
import { READ_GAP_MS, readDue, type LastRead, type ReadDue } from '@/shared/lib/work-status/read-when-changed';
import { createWatchTrust } from '@/shared/lib/work-status/watch-trust';

/** How often the visible screen takes each worktree's stamp right after a read. */
export const STAMP_INTERVAL_MS = 1000;
/** While no worktree is due the interval doubles up to this. */
const STAMP_SLOWEST_MS = 4000;
/** Every worktree is read once at once; after that they share this many reads a minute. */
export const READS_A_MINUTE = 6;
const MINUTE_MS = 60_000;
/**
 * A worktree an agent works in is read this often where no watcher tells of its edits, so one shows
 * within it. A read costs about 0.4 s of `git` CPU on a repository of 22,000 files.
 */
export const ACTIVITY_BEAT_MS = MINUTE_MS / READS_A_MINUTE;
/**
 * No watcher tells of edits made while the screen was hidden. After a pause this long every worktree
 * counts as not read, so a quiet one does not keep the figures of before.
 */
const UNWATCHED_MS = 9_000;

/** The beat for one worktree when this many are running: 10 s alone, 2 minutes for twelve. */
export function beatFor(runningCount: number): number {
  return ACTIVITY_BEAT_MS * Math.max(1, runningCount);
}

interface Visit extends LastRead {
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
export const ACTIVITY_NOT_READ: WorktreeActivity = Object.freeze({ stamp: '', commits: null, onBase: false, uncommitted: null, latestFile: null, files: [], removedFiles: [], readAtMs: 0, behind: null, unpushed: null, committedFiles: [], committedCount: null, inBase: null, whole: false });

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

type Stamps = Readonly<Record<string, string>>;

interface Held {
  root: string | null;
  activity: ReadonlyMap<string, WorktreeActivity>;
  /** The stamps last taken; `null` when they could not be. */
  stamps: Stamps | null;
}

/** Without the push counts of worktrees whose stamp moved since, or cannot be read. */
function withoutOldCounts(activity: ReadonlyMap<string, WorktreeActivity>, stamps: Stamps | null): ReadonlyMap<string, WorktreeActivity> {
  const isOld = ([key, held]: [string, WorktreeActivity]) => held.unpushed !== null && stamps?.[key] !== held.stamp;
  if (![...activity].some(isOld)) return activity;
  return new Map([...activity].map(entry => [entry[0], isOld(entry) ? { ...entry[1], unpushed: null } : entry[1]]));
}

const isSame = (one: Stamps | null, other: Stamps | null) => JSON.stringify(one) === JSON.stringify(other);

/** One dated after now is from before the clock was set back, and would count for as long as it went back. */
const readsOfLastMinute = (readsAtMs: readonly number[], nowMs: number) => readsAtMs.filter(atMs => atMs <= nowMs && nowMs - atMs < MINUTE_MS);

/**
 * The worktree to read next: one never read, in the order given; else, while this minute has reads
 * left, one that changed; else one whose beat came. Among equals the one read longest ago.
 */
export function nextToRead(
  order: readonly string[],
  visits: ReadonlyMap<string, Visit>,
  readsAtMs: readonly number[],
  dueOf: (key: string, visit: Visit) => ReadDue | null,
  nowMs: number,
): string | undefined {
  const unread = order.find(key => !visits.has(key));
  if (unread !== undefined) return unread;
  if (readsOfLastMinute(readsAtMs, nowMs).length >= READS_A_MINUTE) return undefined;
  let next: { key: string; due: ReadDue; atMs: number } | undefined;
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
 * time, the one `nextToRead` names. A worktree nobody works in costs nothing after its first read,
 * and a watched one that an agent works in is read when it changed and once a minute;
 * a hidden screen asks nothing, and after a pause past `UNWATCHED_MS` each is read again.
 */
export function useWorktreeActivity(
  root: string | null,
  baseBranch: string | null,
  /** The worktrees shown as rooms, the stage first. */
  keys: readonly string[],
  running: ReadonlySet<string>,
  /** What the watcher tells of each worktree; one it does not name is not watched. */
  pulses: ReadonlyMap<string, Pick<WorktreePulse, 'watchedSinceMs' | 'lastChangeAtMs'>> = NO_PULSES,
  /** Worktrees a person waits for: each is read once at the next look, past the minute's reads, and taken out. */
  awaited: RefObject<Set<string>> = NONE_AWAITED,
): ReadonlyMap<string, WorktreeActivity> {
  const [state, setState] = useState<Held>({ root: null, activity: EMPTY, stamps: null });
  const wanted = useRef({ keys, running, baseBranch, pulses });
  useEffect(() => {
    wanted.current = { keys, running, baseBranch, pulses };
  }, [keys, running, baseBranch, pulses]);

  useEffect(() => {
    if (!root) return;
    let cancelled = false;
    let busy = false;
    let timer: CancelDelay | undefined;
    let watching = false;
    let wait = STAMP_INTERVAL_MS;
    const judges = new Map<string, Judge>();
    const judgeOf = (key: string) => {
      const judge = judges.get(key) ?? createJudge(READ_GAP_MS);
      judges.set(key, judge);
      return judge;
    };
    const visits = new Map<string, Visit>();
    const trust = createWatchTrust(root);
    let readsAtMs: number[] = [];
    let lastAskAtMs: number | null = null;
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
        if (lastAskAtMs !== null && askedAtMs - lastAskAtMs >= UNWATCHED_MS) visits.clear();
        lastAskAtMs = askedAtMs;
        const stampsRead = await readActivityStamps(root, wanted.current.baseBranch);
        // eslint-disable-next-line no-restricted-syntax -- unread, every worktree is read on its beat instead of when its stamp moves
        const stamps = stampsRead.kind === 'ok' ? stampsRead.value : null;
        if (cancelled) return;
        setState(current => (current.root !== root || isSame(current.stamps, stamps) ? current : { ...current, stamps }));
        for (;;) {
          if (cancelled || !visible()) return;
          const { keys: order, running: live, baseBranch: base, pulses: told } = wanted.current;
          const nowMs = Date.now();
          const beatMs = beatFor(live.size);
          const dueOf = (candidate: string, visit: Visit) => {
            const onBeat = live.has(candidate) || visit.again === 'onBeat';
            const dueEveryMs = typeof visit.again === 'number' ? Math.max(beatMs, visit.again) : onBeat ? beatMs : null;
            const pulse = told.get(candidate);
            // A read that failed or missed a part is asked again at its own pace: no notice will come for it.
            const watchedSinceMs = visit.again === null ? pulse?.watchedSinceMs ?? null : null;
            const now = trust.weigh(candidate, { stamp: stamps?.[candidate], watchedSinceMs, lastChangeAtMs: pulse?.lastChangeAtMs ?? null }, nowMs);
            return readDue(visit, now, dueEveryMs, nowMs);
          };
          const key = order.find(id => awaited.current.has(id)) ?? nextToRead(order, visits, readsAtMs, dueOf, nowMs);
          if (key === undefined) return;
          awaited.current.delete(key);
          didRead = true;
          visits.set(key, { atMs: nowMs, stamp: stamps?.[key] ?? null, again: 'onBeat' });
          readsAtMs = [...readsOfLastMinute(readsAtMs, nowMs), nowMs];
          const reply = judgeOf(key)(await readWorktreeActivity(root, key, base));
          if (cancelled) return;
          const read = reply.kind === 'ok' ? reply.value : reply.kind === 'late' ? 'late' : ACTIVITY_NOT_READ;
          if (read === null) continue;
          if (read !== ACTIVITY_NOT_READ) {
            const endedAtMs = Date.now();
            const againMs = reply.kind === 'late' ? reply.afterMs : PARTIAL_AGAIN_MS;
            const isMissingPart = read === 'late' || !read.whole || read.uncommitted === null;
            visits.set(key, { atMs: isMissingPart ? endedAtMs : nowMs, stamp: read === 'late' ? stamps?.[key] ?? null : read.stamp, again: isMissingPart ? againMs : null });
            if (!isMissingPart) trust.found(key, { files: JSON.stringify([read.files, read.removedFiles]), atMs: nowMs, stamp: read.stamp }, told.get(key)?.watchedSinceMs ?? null);
            // A late read was an ask too: Rust renews its lists as it ends.
            lastAskAtMs = endedAtMs;
          }
          setState(current => {
            const held = current.root === root ? current : { activity: EMPTY, stamps };
            const shown = shownAfter(read, held.activity.get(key));
            // A read takes its own stamp, which may be newer than the last look's.
            return { root, activity: new Map(held.activity).set(key, shown), stamps: { ...held.stamps, [key]: shown.stamp } };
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
  }, [root, awaited]);

  const shown = useMemo(() => withoutOldCounts(state.activity, state.stamps), [state.activity, state.stamps]);
  return state.root === root ? shown : EMPTY;
}

const EMPTY: ReadonlyMap<string, WorktreeActivity> = new Map();
const NONE_AWAITED: RefObject<Set<string>> = { current: new Set() };
const NO_PULSES: ReadonlyMap<string, WorktreePulse> = new Map();
