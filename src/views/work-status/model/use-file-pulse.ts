import { useEffect, useRef, useState } from 'react';
import { pauseFilePulse, readFilePulse, setFilePulseRead, type FilePulseRead, type WorktreePulse } from '@/shared/lib/work-status/tauri-work-status';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { readsInTime, type InTime } from '@/shared/lib/work-status/late-read';

/** How often the visible screen asks; Rust answers from memory, so every notice in between arrives in one answer. */
export const PULSE_ASK_MS = 2000;

/**
 * `off`: the person stopped the pulse. `failed`: the last ask failed, so no count stands. `unsupported`: this system has none, and nothing says so.
 */
export type FilePulseStatus = 'off' | 'pending' | 'read' | 'failed' | 'unsupported';

export interface FilePulseState {
  status: FilePulseStatus;
  worktrees: ReadonlyMap<string, WorktreePulse>;
}

const NO_PULSES: ReadonlyMap<string, WorktreePulse> = new Map();
const NOT_ASKED: FilePulseState & { root: string | null } = { root: null, status: 'pending', worktrees: NO_PULSES };
const OFF: FilePulseState = { status: 'off', worktrees: NO_PULSES };
const PENDING: FilePulseState = { status: 'pending', worktrees: NO_PULSES };

const samePulse = (a: WorktreePulse, b: WorktreePulse) =>
  a.watched === b.watched
  && a.lastChangeAtMs === b.lastChangeAtMs
  && a.steps.length === b.steps.length
  && a.steps.every((step, index) => step.atMs === b.steps[index].atMs && step.count === b.steps[index].count);

/** The answer as a map, or the map already held when no worktree's pulse changed. O(worktrees * steps). */
function pulsesOf(held: ReadonlyMap<string, WorktreePulse>, answer: Record<string, WorktreePulse>): ReadonlyMap<string, WorktreePulse> {
  const entries = Object.entries(answer);
  const same = entries.length === held.size && entries.every(([key, pulse]) => {
    const kept = held.get(key);
    return kept !== undefined && samePulse(kept, pulse);
  });
  return same ? held : new Map(entries);
}

/**
 * The counted file changes of the worktrees Running lists, asked every two seconds while the
 * screen is visible and the pulse is on. Hidden or closed, Rust is told to end its watcher and
 * keeps the counts; switched off, Rust drops them too, and so does this screen. An answer that
 * lands after either is dropped.
 */
export function useFilePulse(root: string | null, worktreeIds: readonly string[], enabled: boolean): FilePulseState {
  const [state, setState] = useState(NOT_ASKED);
  const wanted = useRef(worktreeIds);
  useEffect(() => {
    wanted.current = worktreeIds;
  }, [worktreeIds]);

  useEffect(() => {
    if (!enabled) void setFilePulseRead(false);
  }, [enabled]);

  useEffect(() => {
    if (!root || !enabled) return;
    let cancelled = false;
    let asking = false;
    let isToldOn = false;
    let timer: CancelDelay | undefined;
    const inTime = readsInTime();
    const visible = () => document.visibilityState === 'visible';

    /** Rust says `null` until it hears "on", so one that did not arrive is sent again first. */
    const asked = async (): Promise<InTime<FilePulseRead | null> | 'unsent' | 'unwanted'> => {
      try {
        if (!isToldOn) await setFilePulseRead(true);
      } catch {
        return 'unsent';
      }
      isToldOn = true;
      return cancelled || !visible() ? 'unwanted' : inTime(await readFilePulse(root, wanted.current));
    };

    const ask = async () => {
      timer = undefined;
      if (!visible()) return;
      asking = true;
      const reply = await asked();
      asking = false;
      if (cancelled) return;
      if (reply === 'unsent' || (reply !== 'unwanted' && reply.kind === 'failed')) {
        setState(current => (current.root === root && current.status === 'failed' ? current : { root, status: 'failed', worktrees: NO_PULSES }));
      } else if (reply !== 'unwanted' && reply.kind === 'ok') {
        const answer = reply.value;
        if (answer === null) {
          setState({ root, status: 'unsupported', worktrees: NO_PULSES });
          return;
        }
        setState(current => {
          const held = current.root === root ? current : NOT_ASKED;
          const worktrees = pulsesOf(held.worktrees, answer.worktrees);
          return held.status === 'read' && worktrees === held.worktrees ? current : { root, status: 'read', worktrees };
        });
      }
      if (visible()) timer = pollAgain(() => void ask(), PULSE_ASK_MS);
    };

    const onVisibility = () => {
      if (!visible()) {
        timer?.();
        timer = undefined;
        void pauseFilePulse();
      } else if (timer === undefined && !asking) {
        void ask();
      }
    };

    void ask();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      timer?.();
      document.removeEventListener('visibilitychange', onVisibility);
      void pauseFilePulse();
      setState(NOT_ASKED);
    };
  }, [root, enabled]);

  if (!enabled) return OFF;
  return state.root === root && root !== null ? state : PENDING;
}
