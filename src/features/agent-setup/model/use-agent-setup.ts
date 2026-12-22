import { useCallback, useEffect, useRef, useState } from 'react';

import { detectAcpRuntimes } from '@/shared/lib/agent-chat/tauri-acp';
import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { pollAgain } from '@/shared/lib/scheduling/delays';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import {
  listenSetupProgress,
  removeSetup,
  runSetup,
  setupErrorOf,
  setupPlan,
  shownLines,
  signInForTheApp,
  stopSetup,
  stopSignIn,
  type SetupError,
  type SetupPlan,
  type SetupProgressEvent,
} from './agent-setup';

/** A plan read: the plan (null outside the app), or the failure the card words. */
type PlanRead = { plan: SetupPlan | null; error: SetupError | null };

/** How often the card asks whether the browser sign-in finished, while it waits on the browser. */
export const SIGN_IN_POLL_MS = 3_000;

export interface SetupProgress {
  step: number;
  steps: number;
  stepKind: 'node' | 'cli' | 'connector' | null;
  done: number | null;
  total: number | null;
}

/**
 * Where the card stands. `offer` has something to install, `signIn` only a sign-in left, `ready`
 * nothing; `waiting` is a browser sign-in in progress, `notFinished` one that ended without
 * signing in (closed, or ten minutes passed).
 */
export type SetupPhase =
  | { kind: 'checking' | 'unsupported' | 'ready' | 'offer' | 'signIn' | 'waiting' | 'notFinished' | 'removing' }
  | { kind: 'installing'; progress: SetupProgress | null }
  | { kind: 'failed'; error: SetupError };

/** The native calls the card makes; tests swap them. */
export interface AgentSetupDeps {
  plan: (runtimeId: string) => Promise<SetupPlan | null>;
  run: (runtimeId: string, shown: readonly string[]) => Promise<void>;
  stop: (runtimeId: string) => Promise<void>;
  signIn: (runtimeId: string) => Promise<void>;
  stopSignIn: () => Promise<void>;
  remove: (runtimeId: string) => Promise<void>;
  /** Whether the app's folder is signed in now: detection, asked again, says the agent is ready. */
  signedIn: (runtimeId: string) => Promise<boolean>;
  listen: (runtimeId: string, onProgress: (progress: SetupProgressEvent) => void) => Promise<() => void>;
}

const NATIVE: AgentSetupDeps = {
  plan: setupPlan,
  run: runSetup,
  stop: stopSetup,
  signIn: signInForTheApp,
  stopSignIn,
  remove: removeSetup,
  signedIn: async (runtimeId) => {
    const runtimes = await detectAcpRuntimes({ probeLogin: true, force: true });
    return runtimes?.find((runtime) => runtime.id === runtimeId)?.state === 'ready';
  },
  listen: listenSetupProgress,
};

function installs(plan: SetupPlan): boolean {
  return plan.steps.some((step) => step.kind !== 'sign-in');
}

function phaseOf({ plan, error }: PlanRead): SetupPhase {
  if (error) return { kind: 'failed', error };
  if (!plan) return { kind: 'unsupported' };
  if (plan.running) return { kind: 'installing', progress: null };
  if (installs(plan)) return { kind: 'offer' };
  if (plan.steps.length > 0) return { kind: 'signIn' };
  return { kind: 'ready' };
}

/**
 * The setup card's state and presses. Rust builds the plan and runs it; this hook only follows
 * it. Install goes straight on to the browser sign-in the sheet listed, and while the browser is
 * open the card asks again every `SIGN_IN_POLL_MS`, so a finished sign-in moves on with no press.
 * `onReady` runs once, when a setup or sign-in started here ends ready; never on mount.
 */
export function useAgentSetup(runtimeId: string, { onReady, deps = NATIVE }: { onReady?: () => void; deps?: AgentSetupDeps } = {}) {
  const [plan, setPlan] = useState<SetupPlan | null>(null);
  const [phase, setPhase] = useState<SetupPhase>({ kind: 'checking' });
  const [sheetOpen, setSheetOpen] = useState(false);
  const live = useRef(true);
  const attempt = useRef(0);
  const lastShown = useRef<string[] | null>(null);
  const onReadyRef = useLatestRef(onReady);
  const depsRef = useLatestRef(deps);

  const becomeReady = useCallback(() => {
    attempt.current += 1;
    setPhase({ kind: 'ready' });
    onReadyRef.current?.();
  }, [onReadyRef]);

  const refresh = useCallback(async (): Promise<PlanRead> => {
    try {
      const next = await depsRef.current.plan(runtimeId);
      if (live.current) setPlan(next);
      return { plan: next, error: null };
    } catch (raw) {
      return { plan: null, error: setupErrorOf(raw) };
    }
  }, [runtimeId, depsRef]);

  const startSignIn = useCallback(() => {
    attempt.current += 1;
    const mine = attempt.current;
    setPhase({ kind: 'waiting' });
    depsRef.current.signIn(runtimeId).then(
      async () => {
        if (mine !== attempt.current || !live.current) return;
        if (await depsRef.current.signedIn(runtimeId).catch(() => false)) becomeReady();
        else if (mine === attempt.current && live.current) setPhase({ kind: 'notFinished' });
      },
      () => {
        if (mine === attempt.current && live.current) setPhase({ kind: 'notFinished' });
      },
    );
  }, [runtimeId, becomeReady, depsRef]);

  /** Follows an install to its end, whether this press started it or joined one in flight. */
  const follow = useCallback(
    async (shown: readonly string[]) => {
      setPhase({ kind: 'installing', progress: null });
      try {
        await depsRef.current.run(runtimeId, shown);
      } catch (raw) {
        if (!live.current) return;
        const error = setupErrorOf(raw);
        const read = await refresh();
        if (error.code === 'planChanged') {
          setPhase(phaseOf(read));
          setSheetOpen(read.plan !== null && installs(read.plan));
        } else if (error.code === 'stopped') {
          setPhase(phaseOf(read));
        } else {
          setPhase({ kind: 'failed', error });
        }
        return;
      }
      if (!live.current) return;
      const read = await refresh();
      const next = read.plan;
      if (read.error || (next && installs(next))) setPhase(phaseOf(read));
      else if (next && next.steps.length > 0) {
        // Installed but not signed in: the lists on screen still say it has to be installed.
        announceAcpRuntimesChanged();
        startSignIn();
      }
      else becomeReady();
    },
    [runtimeId, refresh, startSignIn, becomeReady, depsRef],
  );

  useEffect(() => {
    live.current = true;
    void refresh().then((first) => {
      if (!live.current) return;
      setPhase(phaseOf(first));
      if (first.plan?.running) void follow([]);
    });
    return () => {
      live.current = false;
    };
  }, [refresh, follow]);

  const installing = phase.kind === 'installing';
  useEffect(() => {
    if (!installing) return undefined;
    let stop: (() => void) | null = null;
    let cancelled = false;
    void depsRef.current
      .listen(runtimeId, (progress) => {
        if (progress.step === null || progress.steps === null) return;
        setPhase((current) =>
          current.kind === 'installing'
            ? {
                kind: 'installing',
                progress: { step: progress.step!, steps: progress.steps!, stepKind: progress.stepKind, done: progress.received, total: progress.total },
              }
            : current,
        );
      })
      .then((unlisten) => {
        if (cancelled) unlisten();
        else stop = unlisten;
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [installing, runtimeId, depsRef]);

  const waiting = phase.kind === 'waiting';
  useEffect(() => {
    if (!waiting) return undefined;
    const mine = attempt.current;
    let cancel: (() => void) | null = null;
    const ask = async () => {
      const yes = await depsRef.current.signedIn(runtimeId).catch(() => false);
      if (mine !== attempt.current || !live.current) return;
      if (yes) becomeReady();
      else cancel = pollAgain(() => void ask(), SIGN_IN_POLL_MS);
    };
    cancel = pollAgain(() => void ask(), SIGN_IN_POLL_MS);
    return () => {
      cancel?.();
    };
  }, [waiting, runtimeId, becomeReady, depsRef]);

  const install = useCallback(() => {
    if (!plan) return;
    const shown = shownLines(plan);
    lastShown.current = shown;
    setSheetOpen(false);
    void follow(shown);
  }, [plan, follow]);

  /** The same plan runs again with no second sheet; a changed plan is shown before it runs. */
  const tryAgain = useCallback(async () => {
    const read = await refresh();
    if (!live.current) return;
    const next = read.plan;
    const shown = next ? shownLines(next) : null;
    if (next && installs(next) && shown && lastShown.current && shown.join('\n') === lastShown.current.join('\n')) {
      void follow(shown);
      return;
    }
    setPhase(phaseOf(read));
    setSheetOpen(next !== null && installs(next));
  }, [refresh, follow]);

  /* A sign-in process that would not stop ends with its own browser page; the new one starts either way. */
  const signInAgain = useCallback(() => {
    const again = () => startSignIn();
    void depsRef.current.stopSignIn().then(again, again);
  }, [startSignIn, depsRef]);

  const [removeError, setRemoveError] = useState<string | null>(null);
  const remove = useCallback(async () => {
    setPhase({ kind: 'removing' });
    setRemoveError(null);
    try {
      await depsRef.current.remove(runtimeId);
    } catch (raw) {
      if (live.current) setRemoveError(typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : String(raw));
    }
    announceAcpRuntimesChanged();
    const read = await refresh();
    if (live.current) setPhase(phaseOf(read));
  }, [runtimeId, refresh, depsRef]);

  return {
    plan,
    phase,
    sheetOpen,
    openSheet: useCallback(() => setSheetOpen(true), []),
    closeSheet: useCallback(() => setSheetOpen(false), []),
    install,
    stop: useCallback(() => void depsRef.current.stop(runtimeId), [runtimeId, depsRef]),
    signIn: startSignIn,
    signInAgain,
    tryAgain: () => void tryAgain(),
    remove: () => void remove(),
    /** What Rust said when Remove failed; the files it could not delete are still there. */
    removeError,
  };
}
