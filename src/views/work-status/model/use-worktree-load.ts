import { useEffect, useRef, useState } from 'react';
import { FIRST_JUDGEMENT, nextJudgement, type ComputerJudgement } from '@/shared/lib/work-status/signals/computer-verdict';
import { NO_PRESSURE, nextPressure, type LoadPressure } from '@/shared/lib/work-status/signals/load';
import { EMPTY_CPU_HISTORY, withCpuGap, withCpuSample, type CpuHistory } from '@/shared/lib/work-status/signals/cpu-history';
import { readLoad, setLoadRead, type LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** One sample in this long while the screen is visible and load is on, counted from the last answer. */
export const LOAD_SAMPLE_MS = 5000;

/**
 * `failed`: the last sample failed, so no number stands and the header warns of nothing.
 * `unsupported`: this system has no load read, and nothing says so.
 */
export type LoadStatus = 'off' | 'pending' | 'read' | 'failed' | 'unsupported';

export interface WorktreeLoadState {
  status: LoadStatus;
  /** The last good sample; `null` unless `status` is `read`. */
  sample: LoadRead | null;
  pressure: LoadPressure;
  /** What the computer panel says; a new object only when a sample arrives. */
  judgement: ComputerJudgement;
  /** This computer's CPU over Running's clock, in page memory only; a hidden stretch is a gap. */
  cpu: CpuHistory;
}

/** One answered sample, as Running's memory takes it: what was read, for which pids, and when. */
export interface LoadSampleEvent {
  read: LoadRead | null;
  pids: readonly number[];
  atMs: number;
}

/** Null answers in a row, each after telling Rust "on" again, before the screen says nothing. */
const NULLS_BEFORE_UNSUPPORTED = 3;

const NOT_ASKED: WorktreeLoadState & { root: string | null } = { root: null, status: 'pending', sample: null, pressure: NO_PRESSURE, judgement: FIRST_JUDGEMENT, cpu: EMPTY_CPU_HISTORY };
const OFF: WorktreeLoadState = { status: 'off', sample: null, pressure: NO_PRESSURE, judgement: FIRST_JUDGEMENT, cpu: EMPTY_CPU_HISTORY };
export const LOAD_PENDING: WorktreeLoadState = { status: 'pending', sample: null, pressure: NO_PRESSURE, judgement: FIRST_JUDGEMENT, cpu: EMPTY_CPU_HISTORY };
const NO_PIDS: readonly number[] = [];
/** A sample that did not arrive, said as Rust says one it could not read. */
const FAILED_SAMPLE: LoadRead = { status: 'failed', worktrees: {}, outside: [], sessions: {}, mac: null };

/**
 * Memory, CPU and GPU use for each worktree, each session in `sessionPids` and this Mac, sampled
 * while the screen is visible and load is on; one sample at a time, the next five seconds after the
 * last answer. `stepStartsMs` says when each session's step now began, so Rust can count that
 * step's programs. Hidden, closed or switched off, Rust is told and drops its previous sample, so
 * the first sample after carries no CPU figure, and the CPU history takes a gap. An answer that
 * lands after that is dropped. A new set of pids rides the next ask and starts no sample of its
 * own. `onSample` hears every answered sample, a failed one included.
 */
export function useWorktreeLoad(
  root: string | null,
  enabled: boolean,
  sessionPids: readonly number[] = NO_PIDS,
  stepStartsMs?: Record<number, number>,
  onSample?: (event: LoadSampleEvent) => void,
): WorktreeLoadState {
  const [state, setState] = useState(NOT_ASKED);
  const asked = useRef({ pids: sessionPids, stepStartsMs, onSample });
  useEffect(() => {
    asked.current = { pids: sessionPids, stepStartsMs, onSample };
  }, [sessionPids, stepStartsMs, onSample]);

  useEffect(() => {
    if (!enabled) void setLoadRead(false);
  }, [enabled]);

  useEffect(() => {
    if (!root || !enabled) return;
    let cancelled = false;
    /** Starting or sampling: two samples never run together. */
    let busy = false;
    /** Rust last heard "on" from this screen; hiding tells it "off". */
    let toldOn = false;
    let nullsInARow = 0;
    let sentPids: readonly number[] = NO_PIDS;
    let timer: CancelDelay | undefined;
    const visible = () => document.visibilityState === 'visible';

    const sample = async () => {
      timer = undefined;
      if (!visible() || cancelled) return;
      let answer: LoadRead | null;
      try {
        if (!toldOn) {
          // Rust refuses a sample while it holds "off", so it hears "on" first.
          toldOn = true;
          await setLoadRead(true);
          if (!visible() || cancelled) return;
        }
        const { pids, stepStartsMs: starts } = asked.current;
        sentPids = pids;
        answer = await readLoad(root, pids, starts);
      } catch {
        // Telling Rust "on" or the sample failed: this sample failed, and the next tells "on" again.
        toldOn = false;
        answer = FAILED_SAMPLE;
      }
      if (cancelled) return;
      if (answer === null) {
        // Off or busy in Rust answers null too; only a run of nulls means this system has none.
        nullsInARow += 1;
        if (nullsInARow >= NULLS_BEFORE_UNSUPPORTED) {
          setState({ root, status: 'unsupported', sample: null, pressure: NO_PRESSURE, judgement: FIRST_JUDGEMENT, cpu: EMPTY_CPU_HISTORY });
          return;
        }
        toldOn = false;
        if (visible()) timer = pollAgain(() => void run(sample), LOAD_SAMPLE_MS);
        return;
      }
      nullsInARow = 0;
      const read = answer;
      const atMs = Date.now();
      asked.current.onSample?.({ read, pids: sentPids, atMs });
      setState(current => {
        const same = current.root === root;
        const pressure = nextPressure(same ? current.pressure : NO_PRESSURE, read);
        const judgement = nextJudgement(same ? current.judgement : FIRST_JUDGEMENT, read, pressure.gpu.warning);
        const cpu = withCpuSample(same ? current.cpu : EMPTY_CPU_HISTORY, read, atMs);
        return read.status === 'read'
          ? { root, status: 'read', sample: read, pressure, judgement, cpu }
          : { root, status: 'failed', sample: null, pressure, judgement, cpu };
      });
      if (visible()) timer = pollAgain(() => void run(sample), LOAD_SAMPLE_MS);
    };

    const run = async (step: () => Promise<void>) => {
      if (busy) return;
      busy = true;
      try {
        await step();
      } finally {
        busy = false;
      }
    };

    const onVisibility = () => {
      if (!visible()) {
        timer?.();
        timer = undefined;
        toldOn = false;
        void setLoadRead(false);
        const atMs = Date.now();
        setState(current => (current.root === root ? { ...current, cpu: withCpuGap(current.cpu, atMs) } : current));
      } else if (timer === undefined) {
        void run(sample);
      }
    };

    if (visible()) void run(sample);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      timer?.();
      document.removeEventListener('visibilitychange', onVisibility);
      void setLoadRead(false);
      setState(NOT_ASKED);
    };
  }, [root, enabled]);

  if (!enabled) return OFF;
  return state.root === root && root !== null ? state : LOAD_PENDING;
}
