import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { FIRST_JUDGEMENT, nextJudgement, type ComputerJudgement } from '@/shared/lib/work-status/signals/computer-verdict';
import { NO_PRESSURE, nextPressure, type LoadPressure } from '@/shared/lib/work-status/signals/load';
import { closedAt, EMPTY_LOAD_HISTORY, withLoadSample, type LoadHistory } from '@/shared/lib/work-status/signals/load-history';
import { readsLoad } from '@/shared/lib/work-status/load-readers';
import { tellThisComputer } from '@/shared/lib/work-status/this-computer';
import { readLoad, setLoadRead, type LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { deadline, pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { createSwitchedRead } from '@/shared/lib/work-status/late-read';
import { HIDDEN_KEEP_MS } from '@/shared/lib/work-status/use-agent-sessions';

/** One sample in this long while the screen is visible and load is on, counted from the last answer. */
export const LOAD_SAMPLE_MS = 5000;

/** A rate needs two readings: after one without, the next comes this soon, once. */
export const RATE_ASK_MS = 1000;

/** Rust answers asks this close together from one reading, so a sample may have begun this long before its ask (Q58). */
export const LOAD_SHARED_MS = 4000;

/**
 * `failed`: the last sample failed, so no number stands and the header warns of nothing.
 * `unsupported`: Rust answered that this system has no load source, and it is not asked again while the screen stays visible.
 */
export type LoadStatus = 'off' | 'pending' | 'read' | 'failed' | 'unsupported';

export interface WorktreeLoadState {
  status: LoadStatus;
  /** The last good sample; `null` unless `status` is `read`. */
  sample: LoadRead | null;
  /** The last good sample began no earlier than this, on this page's clock. */
  begunAfterMs: number | null;
  /** The page was hidden ten seconds, so no port and no outside name is held until the next sample. */
  namesGone: boolean;
  pressure: LoadPressure;
  /** What the computer panel says; a new object only when a sample arrives. */
  judgement: ComputerJudgement;
  /** The last fifteen minutes of this repository, kept while the page is left; emptied by the switch and by another repository. */
  history: LoadHistory;
}

/** One answered sample, as Running's memory takes it: what was read, for which pids, and when. */
export interface LoadSampleEvent {
  read: LoadRead | null;
  pids: readonly number[];
  atMs: number;
}

export const LOAD_PENDING: WorktreeLoadState = { status: 'pending', sample: null, begunAfterMs: null, namesGone: false, pressure: NO_PRESSURE, judgement: FIRST_JUDGEMENT, history: EMPTY_LOAD_HISTORY };
const OFF: WorktreeLoadState = { ...LOAD_PENDING, status: 'off' };
type LastSample = Omit<WorktreeLoadState, 'history'> & { root: string | null };
const NOT_ASKED: LastSample = { root: null, status: 'pending', sample: null, begunAfterMs: null, namesGone: false, pressure: NO_PRESSURE, judgement: FIRST_JUDGEMENT };
const NO_PIDS: readonly number[] = [];
/** A sample that did not arrive, said as Rust says one it could not read. */
const FAILED_SAMPLE: LoadRead = { status: 'failed', sessions: {}, mac: null, ports: null, outsidePrograms: null, weights: [] };

/** Beside the page, so the record outlives a visit elsewhere; one repository's at a time. */
let kept: { root: string | null; history: LoadHistory } = { root: null, history: EMPTY_LOAD_HISTORY };
const keptListeners = new Set<() => void>();
const historyOf = (root: string | null) => (root !== null && kept.root === root ? kept.history : EMPTY_LOAD_HISTORY);

function recordHistory(root: string, next: (history: LoadHistory) => LoadHistory) {
  kept = { root, history: next(historyOf(root)) };
  keptListeners.forEach(listener => listener());
}

function subscribeHistory(listener: () => void) {
  keptListeners.add(listener);
  return () => {
    keptListeners.delete(listener);
  };
}

/** A sample without what the hidden page may no longer hold; the figures keep their `mac` object, and so their age. */
export const withoutNames = (sample: LoadRead): LoadRead => ({ ...sample, ports: null, outsidePrograms: null, weights: sample.weights.filter(({ who }) => who.kind === 'session') });

/**
 * Memory, CPU and GPU use for each worktree, each session in `sessionPids` and this Mac, sampled
 * while the screen is visible and load is on; one sample at a time, the next five seconds after the
 * last answer. `stepStartsMs` says when each session's step now began, so Rust can count that
 * step's programs. Hidden, closed or switched off, Rust is told and drops its previous sample, so
 * the first sample after carries no CPU figure, and the history says it was closed; another
 * repository in its place is none of these, and its first sample has one. An answer that
 * lands after that is dropped, and ten seconds later so are the ports and outside names held here. A new set of pids rides the next ask and starts no sample of its
 * own, but where the last one still had no CPU figure: that one is told again with them. `onSample` hears every answered sample, a failed one included.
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
  const hearPids = useRef<() => void>(() => undefined);
  useEffect(() => hearPids.current(), [sessionPids]);

  useEffect(() => {
    if (enabled) return;
    void setLoadRead(false);
    if (root) recordHistory(root, () => EMPTY_LOAD_HISTORY);
  }, [enabled, root]);

  // A screen that takes this one's place is counted before this one leaves: React runs its layout effect first.
  const leaves = useRef<() => void>(() => undefined);
  useLayoutEffect(() => {
    if (enabled) leaves.current = readsLoad();
  }, [enabled]);
  useEffect(() => {
    if (!enabled) return;
    // Told of the page and not of a repository: the next one may not be known yet.
    const tellHidden = () => {
      if (document.visibilityState !== 'visible') void setLoadRead(false);
    };
    document.addEventListener('visibilitychange', tellHidden);
    return () => {
      document.removeEventListener('visibilitychange', tellHidden);
      leaves.current();
    };
  }, [enabled]);

  useEffect(() => {
    if (!root || !enabled) return;
    let cancelled = false;
    /** Starting or sampling: two samples never run together. */
    let busy = false;
    /** Rust refuses a sample while it holds "off", which hiding tells it. */
    const load = createSwitchedRead(() => setLoadRead(true), LOAD_SAMPLE_MS);
    /** Whether a sample is shown, which a late one leaves as it is. */
    let isSampled = false;
    let sentPids: readonly number[] = NO_PIDS;
    let askedAtMs = 0;
    /** The last sample had no CPU figure. */
    let lacksRate = false;
    let hasHurried = false;
    let timer: CancelDelay | undefined;
    let forgetting: CancelDelay | undefined;
    const visible = () => document.visibilityState === 'visible';

    const sample = async () => {
      timer = undefined;
      if (!visible() || cancelled) return;
      const reply = await load.ask(async () => {
        if (!visible() || cancelled) return 'unwanted';
        const { pids, stepStartsMs: starts } = asked.current;
        sentPids = pids;
        askedAtMs = Date.now();
        return readLoad(root, pids, starts);
      });
      if (cancelled || !visible() || reply.kind === 'unwanted') return;
      if (reply.kind === 'late' && isSampled) {
        timer = pollAgain(() => void run(sample), LOAD_SAMPLE_MS);
        return;
      }
      const answer = reply.kind === 'ok' ? reply.value : FAILED_SAMPLE;
      // The sample failed, or Rust holds load off: the next ask tells it "on" again.
      if (reply.kind === 'failed' || answer === null) load.tellAgain();
      if (answer === null) {
        timer = pollAgain(() => void run(sample), LOAD_SAMPLE_MS);
        return;
      }
      if ('kind' in answer) {
        setState({ root, status: 'unsupported', sample: null, begunAfterMs: null, namesGone: false, pressure: NO_PRESSURE, judgement: FIRST_JUDGEMENT });
        return;
      }
      const read = answer;
      isSampled = read.status === 'read';
      lacksRate = isSampled && read.mac?.cpuCores === null;
      const atMs = Date.now();
      tellThisComputer(read);
      asked.current.onSample?.({ read, pids: sentPids, atMs });
      recordHistory(root, history => withLoadSample(history, read, atMs));
      setState(current => {
        const same = current.root === root;
        const pressure = nextPressure(same ? current.pressure : NO_PRESSURE, read);
        const judgement = nextJudgement(same ? current.judgement : FIRST_JUDGEMENT, read, pressure.gpu.warning);
        return read.status === 'read'
          ? { root, status: 'read', sample: read, begunAfterMs: askedAtMs - LOAD_SHARED_MS, namesGone: false, pressure, judgement }
          : { root, status: 'failed', sample: null, begunAfterMs: same ? current.begunAfterMs : null, namesGone: false, pressure, judgement };
      });
      const hurries = lacksRate && !hasHurried;
      hasHurried = lacksRate;
      timer = pollAgain(() => void run(sample), hurries ? RATE_ASK_MS : LOAD_SAMPLE_MS);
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

    let hiddenAtMs: number | null = null;
    const forgetNames = () => setState(current => (current.namesGone ? current : { ...current, sample: current.sample && withoutNames(current.sample), namesGone: true }));
    const onVisibility = () => {
      if (!visible()) {
        timer?.();
        timer = undefined;
        load.tellAgain();
        hasHurried = false;
        recordHistory(root, history => closedAt(history, Date.now()));
        forgetting ??= deadline(forgetNames, HIDDEN_KEEP_MS);
        hiddenAtMs ??= Date.now();
        return;
      }
      forgetting?.();
      forgetting = undefined;
      // A hidden page's timers may not have run.
      if (hiddenAtMs !== null && Date.now() - hiddenAtMs >= HIDDEN_KEEP_MS) forgetNames();
      hiddenAtMs = null;
      if (timer === undefined) void run(sample);
    };

    hearPids.current = () => {
      if (!lacksRate || busy || timer === undefined || asked.current.pids.every(pid => sentPids.includes(pid))) return;
      timer();
      hasHurried = false;
      void run(sample);
    };
    if (visible()) void run(sample);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      hearPids.current = () => undefined;
      timer?.();
      forgetting?.();
      recordHistory(root, history => closedAt(history, Date.now()));
      document.removeEventListener('visibilitychange', onVisibility);
      setState(NOT_ASKED);
    };
  }, [root, enabled]);

  const history = useSyncExternalStore(subscribeHistory, () => historyOf(root));
  return useMemo(() => {
    if (!enabled) return OFF;
    return { ...(state.root === root && root !== null ? state : LOAD_PENDING), history };
  }, [enabled, state, root, history]);
}
