import { useCallback, useEffect, useRef, useState } from 'react';

import { announceAcpRuntimesChanged, onAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { beganDeleting, clearingErrorOf, isRefusal, keptAnOlderSignIn } from '@/shared/lib/agent-chat/clearing-error';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { pollAgain } from '@/shared/lib/scheduling/delays';
import { useKeychainWait } from '@/shared/lib/agent-chat/use-keychain-wait';
import type { SignInWay } from '@/shared/lib/agent-chat/sign-in-way';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import {
  listenSetupProgress,
  removeSetup,
  signOutOfTheApp,
  runSetup,
  setupErrorOf,
  setupPlan,
  shownLines,
  signInForTheApp,
  signInState,
  stopSetup,
  stopSignIn,
  type RemovedSetup,
  type SetupError,
  type SetupPlan,
  type SetupProgressEvent,
  type SignInState,
} from './agent-setup';
import { forgetRefusal, setRemoveError, useRemoveError } from './remove-error';
import { whileUnderWay } from './setup-under-way';

/** A plan read: the plan (null outside the app), or the failure the card words. */
type PlanRead = { plan: SetupPlan | null; error: SetupError | null };

/** How often the card asks whether the browser sign-in finished, while it waits on the browser. */
export const SIGN_IN_POLL_MS = 3_000;
/** How many times a silent `claude` is asked again before a sign-in counts as not finished. */
const SILENT_ASKS = 3;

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
 * signing in (closed, or ten minutes passed), or, with `oldKept`, did not start. A `waiting` names the press of this card it follows, or
 * `found` for one started before this card stood, or elsewhere.
 */
export type SetupPhase =
  | { kind: 'checking' | 'unsupported' | 'ready' | 'offer' | 'signIn' | 'removing' }
  | { kind: 'notFinished'; oldKept?: boolean }
  | { kind: 'waiting'; attempt: number | 'found' }
  | { kind: 'installing'; progress: SetupProgress | null }
  | { kind: 'failed'; error: SetupError };

/** The native calls the card makes; tests swap them. */
export interface AgentSetupDeps {
  plan: (runtimeId: string) => Promise<SetupPlan | null>;
  run: (runtimeId: string, shown: readonly string[]) => Promise<void>;
  stop: (runtimeId: string) => Promise<void>;
  signIn: (runtimeId: string, way: SignInWay) => Promise<boolean>;
  stopSignIn: () => Promise<void>;
  remove: (runtimeId: string) => Promise<RemovedSetup>;
  signOut: (runtimeId: string) => Promise<RemovedSetup>;
  /** Where the app's own folder stands, whatever the terminal's sign-in says. */
  signInState: (runtimeId: string) => Promise<SignInState>;
  listen: (runtimeId: string, onProgress: (progress: SetupProgressEvent) => void) => Promise<() => void>;
}

const NATIVE: AgentSetupDeps = {
  plan: setupPlan,
  run: runSetup,
  stop: stopSetup,
  signIn: signInForTheApp,
  stopSignIn,
  remove: removeSetup,
  signOut: signOutOfTheApp,
  signInState,
  listen: listenSetupProgress,
};

/** The phases that only say what the last plan found. */
const SETTLED: ReadonlySet<SetupPhase['kind']> = new Set(['ready', 'offer', 'signIn', 'notFinished']);

function installs(plan: SetupPlan): boolean {
  return plan.steps.some((step) => step.kind !== 'sign-in');
}

/** Asks where the sign-in stands, and asks a silent `claude` again; null once the asker has moved on. */
async function signInOutcome(ask: () => Promise<SignInState>, gone: () => boolean): Promise<Exclude<SignInState, 'unknown'> | null> {
  for (let silent = 0; ; silent += 1) {
    const state = await ask().catch((): SignInState => 'unknown');
    if (gone()) return null;
    if (state !== 'unknown') return state;
    if (silent === SILENT_ASKS) return 'ended';
    await new Promise<void>((resolve) => {
      pollAgain(resolve, SIGN_IN_POLL_MS);
    });
    if (gone()) return null;
  }
}

/** Null for an event that names no step, as the first and the last of a run do not. */
function progressOf(event: SetupProgressEvent | null | undefined): SetupProgress | null {
  if (!event || event.step === null || event.steps === null) return null;
  return { step: event.step, steps: event.steps, stepKind: event.stepKind, done: event.received, total: event.total };
}

function phaseOf({ plan, error }: PlanRead): SetupPhase {
  if (error) return { kind: 'failed', error };
  if (!plan) return { kind: 'unsupported' };
  if (plan.running) return { kind: 'installing', progress: progressOf(plan.progress) };
  if (installs(plan)) return { kind: 'offer' };
  if (plan.steps.length > 0) return plan.signingIn ? { kind: 'waiting', attempt: 'found' } : { kind: 'signIn' };
  return { kind: 'ready' };
}

/**
 * The setup card's state and presses. Rust builds the plan and runs it; this hook only follows
 * it. After an install the card asks how to sign in, since no browser opens before the person chose;
 * while the browser is open it asks again every `SIGN_IN_POLL_MS`, so a finished sign-in moves on
 * with no press.
 * `onReady` runs once, when a setup or sign-in started here ends ready. `onFound` runs when the card only
 * finds the agent ready, on opening, on Try again, or once a sign-in started elsewhere lands: the screens
 * beside it may still say otherwise, and the person is doing something else, so nothing opens.
 */
export function useAgentSetup(
  runtimeId: string,
  { onReady, onFound, onRemoved, onRemoveCutOff, deps = NATIVE }: {
    onReady?: () => void;
    onFound?: () => void;
    onRemoved?: (removed: RemovedSetup | null) => void;
    /** Remove stopped after it had begun to delete. */
    onRemoveCutOff?: () => void;
    deps?: AgentSetupDeps;
  } = {},
) {
  const [plan, setPlan] = useState<SetupPlan | null>(null);
  const [phase, setPhase] = useState<SetupPhase>({ kind: 'checking' });
  const [sheetOpen, setSheetOpen] = useState(false);
  const live = useRef(true);
  const attempt = useRef(0);
  const lastShown = useRef<string[] | null>(null);
  /** The last step the running install told this card itself, newer than anything the card asked for. */
  const heard = useRef<SetupProgress | null>(null);
  /** Try again was pressed and has not started its install yet; Stop takes it back. */
  const startingAgain = useRef(false);
  /** How this card last signed in, for opening the same page again; null for a sign-in it only found. */
  const lastWay = useRef<SignInWay | null>(null);
  const [endingSignIn, setEndingSignIn] = useState(false);
  const onReadyRef = useLatestRef(onReady);
  const onFoundRef = useLatestRef(onFound);
  const onRemovedRef = useLatestRef(onRemoved);
  const onRemoveCutOffRef = useLatestRef(onRemoveCutOff);
  const depsRef = useLatestRef(deps);

  const becomeReady = useCallback(() => {
    attempt.current += 1;
    setPhase({ kind: 'ready' });
    onReadyRef.current?.();
  }, [onReadyRef]);

  /** Takes the place the plan just read gives this card. */
  const stand = useCallback((read: PlanRead) => {
    const next = phaseOf(read);
    setPhase(next);
    if (next.kind === 'ready') onFoundRef.current?.();
  }, [onFoundRef]);

  const refresh = useCallback(async (): Promise<PlanRead> => {
    try {
      const next = await depsRef.current.plan(runtimeId);
      if (live.current) setPlan(next);
      return { plan: next, error: null };
    } catch (raw) {
      return { plan: null, error: setupErrorOf(raw) };
    }
  }, [runtimeId, depsRef]);

  const startSignIn = useCallback((way: SignInWay) => {
    lastWay.current = way;
    attempt.current += 1;
    const mine = attempt.current;
    setRemoveError(runtimeId, null);
    onRemovedRef.current?.(null);
    setPhase({ kind: 'waiting', attempt: mine });
    const gone = () => mine !== attempt.current || !live.current;
    const over = async (signedIn: boolean, failure: unknown = null) => {
      // The card went with its dock; the lists on other screens still have to hear.
      if (signedIn && !live.current) announceAcpRuntimesChanged(runtimeId);
      if (gone()) return;
      const state = signedIn ? 'signedIn' : await signInOutcome(() => depsRef.current.signInState(runtimeId), gone);
      if (state === 'signedIn') becomeReady();
      // Another window's press took this one's place.
      else if (state !== null) setPhase(state === 'waiting' ? { kind: 'waiting', attempt: 'found' } : { kind: 'notFinished', oldKept: keptAnOlderSignIn(failure) });
    };
    void whileUnderWay(runtimeId, 'signingIn', depsRef.current.signIn(runtimeId, way)).then((signedIn) => over(signedIn), (raw: unknown) => over(false, raw));
  }, [runtimeId, becomeReady, depsRef, onRemovedRef]);

  /** Follows an install to its end, whether this press started it or joined one in flight. */
  const follow = useCallback(
    async (shown: readonly string[], joined: SetupPlan | null = null) => {
      setRemoveError(runtimeId, null);
      if (!joined) heard.current = null;
      setPhase({ kind: 'installing', progress: heard.current ?? progressOf(joined?.progress) });
      try {
        await whileUnderWay(runtimeId, 'installing', depsRef.current.run(runtimeId, shown));
      } catch (raw) {
        if (!live.current) return;
        const error = setupErrorOf(raw);
        const read = await refresh();
        if (error.code === 'planChanged') {
          stand(read);
          setSheetOpen(read.plan !== null && installs(read.plan));
        } else if (error.code === 'stopped') {
          stand(read);
        } else {
          setPhase({ kind: 'failed', error });
        }
        return;
      }
      if (!live.current) {
        announceAcpRuntimesChanged();
        return;
      }
      const read = await refresh();
      const next = read.plan;
      if (read.error || (next && next.steps.length > 0)) {
        setPhase(phaseOf(read));
        // Installed but not signed in: the lists on screen still say it has to be installed.
        if (next && !installs(next)) announceAcpRuntimesChanged();
      }
      else becomeReady();
    },
    [runtimeId, refresh, stand, becomeReady, depsRef],
  );

  /* Listens before it asks, so no step can pass between the answer and the first event heard. */
  useEffect(() => {
    live.current = true;
    const mine = attempt.current;
    let left = false;
    let unlisten: (() => void) | null = null;
    const listening = depsRef.current.listen(runtimeId, (event) => {
      const progress = progressOf(event);
      if (left || !progress) return;
      heard.current = progress;
      setPhase((current) => (current.kind === 'installing' ? { kind: 'installing', progress } : current));
    }).then((stop) => {
      if (left) stop();
      else unlisten = stop;
    });
    const ask = async () => {
      const first = await refresh();
      // A press made meanwhile is newer than this answer.
      if (left || mine !== attempt.current) return;
      if (first.plan?.running) void follow([], first.plan);
      else stand(first);
    };
    void listening.then(ask, (error: unknown) => {
      // Without events the card still installs; it only names no step.
      reportWebviewError('unhandledrejection', error);
      void ask();
    });
    return () => {
      left = true;
      live.current = false;
      unlisten?.();
    };
  }, [runtimeId, refresh, stand, follow, depsRef]);

  const waiting = phase.kind === 'waiting' ? phase : null;
  useEffect(() => {
    if (!waiting) return undefined;
    const found = waiting.attempt === 'found';
    const mine = attempt.current;
    let left = false;
    let cancel: (() => void) | null = null;
    const gone = () => left || mine !== attempt.current || !live.current;
    const ask = async () => {
      const state = await signInOutcome(() => depsRef.current.signInState(runtimeId), gone);
      if (state === null) return;
      // The press this card made hears of its own end; one it found has only this question.
      if (state === 'waiting' || (state === 'ended' && !found)) cancel = pollAgain(() => void ask(), SIGN_IN_POLL_MS);
      else if (state === 'ended') setPhase({ kind: 'notFinished' });
      else if (!found) becomeReady();
      else {
        const read = await refresh();
        if (gone()) return;
        // The plan asks `claude` once more, and may get no answer to what was just answered.
        if (read.plan && !installs(read.plan)) stand({ plan: { ...read.plan, steps: [] }, error: null });
        else stand(read);
      }
    };
    cancel = pollAgain(() => void ask(), SIGN_IN_POLL_MS);
    return () => {
      left = true;
      cancel?.();
    };
  }, [waiting, runtimeId, becomeReady, stand, refresh, depsRef]);

  const install = useCallback(() => {
    if (!plan) return;
    const shown = shownLines(plan);
    lastShown.current = shown;
    setSheetOpen(false);
    void follow(shown);
  }, [plan, follow]);

  /** The same plan runs again with no second sheet; a changed plan is shown before it runs. */
  const tryAgain = useCallback(async () => {
    if (startingAgain.current) return;
    startingAgain.current = true;
    setPhase(lastShown.current ? { kind: 'installing', progress: null } : { kind: 'checking' });
    const read = await refresh();
    const stopped = !startingAgain.current;
    startingAgain.current = false;
    if (!live.current) return;
    if (stopped) {
      stand(read);
      return;
    }
    const next = read.plan;
    const shown = next ? shownLines(next) : null;
    if (next && installs(next) && shown && lastShown.current && shown.join('\n') === lastShown.current.join('\n')) {
      void follow(shown);
      return;
    }
    stand(read);
    setSheetOpen(next !== null && installs(next));
  }, [refresh, stand, follow]);

  /* What stands afterwards is read, not assumed: the person may have finished just before the press. */
  const cancelSignIn = useCallback(() => {
    attempt.current += 1;
    const mine = attempt.current;
    setEndingSignIn(true);
    const over = async () => {
      const read = await refresh();
      if (!live.current) return;
      setEndingSignIn(false);
      if (mine === attempt.current) stand(read);
    };
    void depsRef.current.stopSignIn().then(over, over);
  }, [refresh, stand, depsRef]);

  /* Another card's Remove or sign-in changes what this one may say. */
  const settled = SETTLED.has(phase.kind);
  useEffect(() => {
    if (!settled) return undefined;
    return onAcpRuntimesChanged(() => {
      const mine = attempt.current;
      void refresh().then((read) => {
        if (mine === attempt.current && live.current) setPhase((current) => (SETTLED.has(current.kind) ? phaseOf(read) : current));
      });
    });
  }, [settled, refresh]);

  const removeError = useRemoveError(runtimeId);
  useEffect(() => () => forgetRefusal(runtimeId), [runtimeId]);
  const [signingOut, setSigningOut] = useState(false);
  /** Takes away all that Atlas holds, or the sign-in alone. */
  const clear = useCallback(async (what: 'remove' | 'signOut') => {
    /* A refusal is the last thing said; the plan still holds why an install failed. */
    const before: SetupPhase = phase.kind === 'failed' && plan && installs(plan) ? { kind: 'offer' } : phase;
    const signInWent = plan !== null && plan.facts.removes.signIn !== 'none';
    /* Remove ends a sign-in that waits, and that ending is not one to report. */
    const signInAttempt = attempt.current;
    attempt.current += 1;
    setSigningOut(what === 'signOut');
    setPhase({ kind: 'removing' });
    setRemoveError(runtimeId, null);
    onRemovedRef.current?.(null);
    try {
      const removed = await depsRef.current[what](runtimeId);
      // The lists ask again below and may draw another card in place of this one, so the page is told first.
      onRemovedRef.current?.(removed);
    } catch (raw) {
      const error = { ...clearingErrorOf(raw), signInWent };
      if (isRefusal(error)) {
        // Nothing was touched, a waiting sign-in included.
        if (!live.current) return;
        setRemoveError(runtimeId, error);
        attempt.current = signInAttempt;
        setPhase(before);
        return;
      }
      setRemoveError(runtimeId, error);
      if (beganDeleting(error)) onRemoveCutOffRef.current?.();
    }
    announceAcpRuntimesChanged();
    const read = await refresh();
    if (live.current) setPhase(phaseOf(read));
  }, [runtimeId, plan, phase, refresh, depsRef, onRemovedRef, onRemoveCutOffRef]);

  return {
    plan,
    phase,
    sheetOpen,
    /* What the last Remove did is over once something is set up again. */
    openSheet: useCallback(() => {
      onRemovedRef.current?.(null);
      setSheetOpen(true);
    }, [onRemovedRef]),
    closeSheet: useCallback(() => setSheetOpen(false), []),
    install,
    stop: useCallback(() => {
      startingAgain.current = false;
      void depsRef.current.stop(runtimeId);
    }, [runtimeId, depsRef]),
    signIn: startSignIn,
    /** Opens the same page again, or asks how to sign in when this card did not start the one that waits. */
    signInAgain: useCallback(() => {
      if (lastWay.current) startSignIn(lastWay.current);
      else {
        attempt.current += 1;
        setPhase({ kind: 'signIn' });
      }
    }, [startSignIn]),
    cancelSignIn,
    /** Cancel was pressed; the sign-in takes a moment to end. */
    endingSignIn,
    tryAgain: () => void tryAgain(),
    remove: () => void clear('remove'),
    signOut: () => void clear('signOut'),
    /** What `removing` does now is a sign-out. */
    signingOut,
    removeError,
    waitsForKeychain: useKeychainWait(phase.kind === 'removing' && plan !== null && plan.facts.removes.signIn !== 'none'),
  };
}
