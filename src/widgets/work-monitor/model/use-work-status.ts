import { useEffect, useState } from 'react';
import { readWorkStatus, readWorkStatusFingerprint, type WorkStatusSnapshot } from '@/shared/lib/work-status/tauri-work-status';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { isHeld } from './held-worktree';
import { areProcessesRefused, whyProcessesUnread } from '@/shared/lib/work-status/processes-refused';
import { PARTIAL_AGAIN_MS, createJudge } from '@/shared/lib/work-status/late-read';

/** How often the visible screen stats Git's worktree records right after a change; a change shows within one interval plus one read. */
export const WATCH_INTERVAL_MS = 1000;
/** While nothing changes the interval doubles up to this. */
export const WATCH_SLOWEST_MS = 4000;

/**
 * A digest that could not be taken. It differs from every real one, so the first failure reads the
 * repository in full, and that read's own failure is what the screen shows (`unreadable`).
 */
const UNREAD_DIGEST = 'unread';

/** By the folder asked for: the root of its repository, once read. */
const repositories = new Map<string, string>();
export const repositoryRootOf = (path: string): string => repositories.get(path) ?? path;

/** How soon a read whose process list the system refused is asked for again, though its digest was taken. */
const REFUSED_AGAIN_MS = 5000;

export interface WorkStatusRead {
  snapshot: WorkStatusSnapshot | null;
  /** The last read was late, or without the processes, and is asked for again, with the board read before it still here; `stopped`: without them until Atlas is opened again; or it failed otherwise. */
  failure: 'late' | 'stopped' | 'failed' | null;
  /** When the shown snapshot was read, for relative times on the rows. */
  readAtMs: number;
}

/**
 * Reads the repository once, then watches `.git/worktrees` while the screen is visible: a cheap
 * stat digest each interval, and a full read only when it changed. The interval doubles while
 * nothing changes, up to `WATCH_SLOWEST_MS`, and is back to a second after a change. A read that
 * was late, or came with a part missing, is asked for again in a minute, and so is one whose digest
 * could not be taken, since that hides every change; a digest that can be taken again reads at once. A read whose
 * process list was refused never replaces a board that names an agent: that board stays, with its age. One that
 * names none would go on saying that nobody works, so the refusal is shown instead.
 * A hidden screen asks nothing. A new `attempt` reads again at once, as after a grant of the same
 * folder, and until it ends a reason why nothing was shown is gone.
 */
export function useWorkStatus(repositoryPath: string | null, attempt = 0): WorkStatusRead {
  const [read, setRead] = useState<WorkStatusRead & { path: string | null; attempt: number }>({ path: null, attempt, snapshot: null, failure: null, readAtMs: 0 });

  useEffect(() => {
    if (!repositoryPath) return;
    let cancelled = false;
    let fingerprint: string | null = null;
    let watchRoot = repositoryPath;
    let busy = false;
    /** The window came back during a read, which may have listed the sessions before. */
    let cameBackMidRead = false;
    let timer: CancelDelay | undefined;
    let wait = WATCH_INTERVAL_MS;
    /** When to read again though the digest stands still. */
    let dueAtMs: number | null = null;
    /** Whether the last read was late or failed: until `dueAtMs` not even a moved digest starts another. */
    let isResting = false;

    const judge = createJudge(WATCH_INTERVAL_MS);

    const fingerprintOf = async (root: string) => {
      const digest = await readWorkStatusFingerprint(root);
      return digest.kind === 'ok' ? digest.value : UNREAD_DIGEST;
    };

    /** The digest is taken before the read, so a change during the read shows on the next tick. */
    const load = async () => {
      let digest = await fingerprintOf(watchRoot);
      const reply = judge(await readWorkStatus(repositoryPath));
      if (cancelled) return;
      if (reply.kind === 'failed') {
        fingerprint = digest;
        dueAtMs = Date.now() + REFUSED_AGAIN_MS;
        isResting = true;
        setRead({ path: repositoryPath, attempt, snapshot: null, failure: 'failed', readAtMs: Date.now() });
        return;
      }
      dueAtMs = Date.now() + (reply.kind === 'late' ? reply.afterMs : PARTIAL_AGAIN_MS);
      isResting = reply.kind === 'late';
      if (reply.kind === 'late') {
        fingerprint = digest;
        setRead(held => (held.path === repositoryPath && held.snapshot?.status === 'ready' ? { ...held, attempt, failure: 'late' } : { path: repositoryPath, attempt, snapshot: null, failure: 'late', readAtMs: Date.now() }));
        return;
      }
      const snapshot = reply.value;
      if (snapshot?.status === 'ready' && snapshot.root) repositories.set(repositoryPath, snapshot.root);
      if (snapshot?.root && snapshot.root !== watchRoot) {
        watchRoot = snapshot.root;
        digest = await fingerprintOf(watchRoot);
      }
      fingerprint = digest;
      const refused = areProcessesRefused(snapshot);
      if (refused && digest !== null) dueAtMs = Date.now() + REFUSED_AGAIN_MS;
      else if (!refused && snapshot?.whole !== false && digest !== UNREAD_DIGEST) dueAtMs = null;
      if (refused) {
        setRead(held => (held.path === repositoryPath && held.snapshot?.status === 'ready' && !areProcessesRefused(held.snapshot) && held.snapshot.worktrees.some(isHeld) ? { ...held, attempt, failure: whyProcessesUnread(snapshot) === 'stopped' ? 'stopped' : 'late' } : { path: repositoryPath, attempt, snapshot, failure: null, readAtMs: Date.now() }));
        return;
      }
      setRead({ path: repositoryPath, attempt, snapshot, failure: null, readAtMs: Date.now() });
    };

    const tick = async () => {
      // A hidden screen asks nothing; showing it again starts the watch anew.
      if (document.visibilityState !== 'visible') return;
      if (busy) {
        timer = pollAgain(() => void tick(), wait);
        return;
      }
      busy = true;
      try {
        const next = await fingerprintOf(watchRoot);
        const isDue = cameBackMidRead || (dueAtMs !== null && Date.now() >= dueAtMs);
        const isBack = fingerprint === UNREAD_DIGEST && next !== UNREAD_DIGEST;
        const changed = !cancelled && (isDue || ((!isResting || isBack) && next !== fingerprint));
        if (changed) {
          cameBackMidRead = false;
          await load();
        }
        wait = changed ? WATCH_INTERVAL_MS : Math.min(WATCH_SLOWEST_MS, wait * 2);
      } finally {
        busy = false;
        if (!cancelled && timer !== undefined) {
          timer();
          timer = pollAgain(() => void tick(), wait);
        }
      }
    };

    const schedule = () => {
      timer?.();
      wait = WATCH_INTERVAL_MS;
      timer = document.visibilityState === 'visible' ? pollAgain(() => void tick(), wait) : undefined;
    };

    /** A session can end while the screen is hidden; coming back reads everything once. */
    const reappear = async () => {
      schedule();
      if (timer === undefined) return;
      if (busy) {
        cameBackMidRead = true;
        return;
      }
      busy = true;
      try {
        await load();
      } finally {
        busy = false;
      }
    };

    busy = true;
    void load().finally(() => {
      busy = false;
      if (!cancelled) schedule();
    });
    const onVisibility = () => void reappear();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      timer?.();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [repositoryPath, attempt]);

  const outlivesAttempt = read.snapshot?.status === 'ready' || read.snapshot?.status === 'ungranted';
  return read.path === repositoryPath && (read.attempt === attempt || outlivesAttempt) ? read : { snapshot: null, failure: null, readAtMs: 0 };
}
