import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { onAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';

import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import ko from '../../../../messages/ko.json';
import zh from '../../../../messages/zh.json';
import { KEYCHAIN_WAIT_MS } from '@/shared/lib/agent-chat/use-keychain-wait';

import { AgentSetupCard } from '../ui/AgentSetupCard';
import { signInForTheApp, signOutOfTheApp, type RemovedSetup, type SetupError, type SetupPlan, type SetupProgressEvent, type SignInState } from './agent-setup';
import { setRemoveError } from './remove-error';
import { useSetupUnderWay } from './setup-under-way';
import { forgetSheetRequest, requestSetupSheet } from './sheet-request';
import { SIGN_IN_POLL_MS, useAgentSetup, type AgentSetupDeps } from './use-agent-setup';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

/** The app's command channel, for what the card asks Rust when nothing stands in for it. */
const native = vi.hoisted(() => ({ invoke: null as null | ((command: string) => Promise<unknown>) }));
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({ nativeInvoke: () => native.invoke }));

const NOTHING_KEPT: RemovedSetup = { nodeKept: null, chatsEnded: false };

const signInOnly: SetupPlan = {
  runtimeId: 'claude-acp',
  facts: { program: true, runtime: 'found', signIn: 'signed-out', atlasInstalled: true, removes: { program: true, node: true, signIn: 'none' }, pastChats: false },
  steps: [{ kind: 'sign-in', version: null, size: null, commands: ['claude auth login --claudeai'] }],
  downloadBytes: 0,
  diskBytes: 0,
  running: false,
  signingIn: false,
  lastFailure: null,
};

const fromNothing: SetupPlan = {
  ...signInOnly,
  facts: { ...signInOnly.facts, program: false, runtime: 'missing', atlasInstalled: false, removes: { program: false, node: false, signIn: 'none' } },
  steps: [
    { kind: 'node', version: 'v24.22.1', size: { download: 53_062_778, disk: 209_072_128 }, commands: ['download …', 'sha256 …', 'tar …'] },
    { kind: 'cli', version: '2.1.237', size: { download: 90_236_363, disk: 317_283_538 }, commands: ['npm install …'] },
    ...signInOnly.steps,
  ],
};

/**
 * The browser sign-in as the app sees it: the CLI's own process never reports back (as when the
 * person closes the tab after signing in), and the status probe answers "signed in" from the
 * moment the browser finished.
 */
function fakeComputer(first: SetupPlan) {
  const state = { plan: first, browserDone: false, probes: 0 };
  const deps: AgentSetupDeps = {
    plan: vi.fn(async () => state.plan),
    run: vi.fn(async () => {
      state.plan = signInOnly;
    }),
    stop: vi.fn(async () => undefined),
    signIn: vi.fn(() => new Promise<boolean>(() => undefined)),
    stopSignIn: vi.fn(async () => undefined),
    remove: vi.fn(async () => NOTHING_KEPT),
    signOut: vi.fn(async () => ({ ...NOTHING_KEPT, signedOut: 'done' as const })),
    signInState: vi.fn(async (): Promise<SignInState> => {
      state.probes += 1;
      return state.browserDone ? 'signedIn' : 'waiting';
    }),
    listen: vi.fn(async () => () => undefined),
  };
  return { state, deps };
}

const stepEvent = (event: Partial<SetupProgressEvent>): SetupProgressEvent => ({
  runtimeId: 'claude-acp', job: 'setup', received: null, total: null, step: null, steps: null, stepKind: null, ...event,
});

/** Holds what the card listens with, so a test says when an event comes. */
function eventsOf(deps: AgentSetupDeps) {
  const events = { emit: (_: SetupProgressEvent): void => undefined };
  vi.mocked(deps.listen).mockImplementation(async (_, onProgress) => {
    events.emit = onProgress;
    return () => undefined;
  });
  return { emit: (event: SetupProgressEvent) => events.emit(event) };
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('useAgentSetup', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** Acceptance 4: a sign-in started from the card opens the chat within 5 s of the browser finishing, with no press. */
  it('moves on by itself within 5 s of the browser sign-in finishing', async () => {
    const { state, deps } = fakeComputer(signInOnly);
    const onReady = vi.fn();
    const { result } = renderHook(() => useAgentSetup('claude-acp', { onReady, deps }));
    await settle();
    expect(result.current.phase.kind).toBe('signIn');

    act(() => result.current.signIn('plan'));
    expect(result.current.phase.kind).toBe('waiting');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SIGN_IN_POLL_MS * 3);
    });
    expect(onReady).not.toHaveBeenCalled();

    state.browserDone = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(result.current.phase.kind).toBe('ready');
  });

  /** No browser opens before the person said how they sign in, also after an install. */
  it('goes from Install to the ways to sign in, and opens a browser only for the one chosen', async () => {
    const { deps } = fakeComputer(fromNothing);
    const { result } = renderHook(() => useAgentSetup('claude-acp', { deps }));
    await settle();
    expect(result.current.phase.kind).toBe('offer');

    act(() => result.current.openSheet());
    act(() => result.current.install());
    await settle();
    await settle();
    expect(deps.run).toHaveBeenCalledWith('claude-acp', fromNothing.steps.flatMap((step) => step.commands));
    expect(result.current.phase.kind).toBe('signIn');
    expect(deps.signIn).not.toHaveBeenCalled();
    act(() => result.current.signIn('sso'));
    expect(deps.signIn).toHaveBeenCalledExactlyOnceWith('claude-acp', 'sso');
    expect(result.current.phase.kind).toBe('waiting');
    act(() => result.current.signInAgain());
    expect(deps.signIn).toHaveBeenLastCalledWith('claude-acp', 'sso');
  });

  it('asks how again for a page some other card opened', async () => {
    const { deps } = fakeComputer({ ...signInOnly, signingIn: true });
    const { result } = renderHook(() => useAgentSetup('claude-acp', { deps }));
    await settle();
    expect(result.current.phase).toEqual({ kind: 'waiting', attempt: 'found' });
    act(() => result.current.signInAgain());
    expect(result.current.phase.kind).toBe('signIn');
    expect(deps.signIn).not.toHaveBeenCalled();
  });

  it('says what failed, and Try again runs the same plan without a second sheet', async () => {
    const { deps } = fakeComputer(fromNothing);
    vi.mocked(deps.run).mockRejectedValueOnce({ code: 'hashMismatch', server: 'nodejs', detail: null });
    const { result } = renderHook(() => useAgentSetup('claude-acp', { deps }));
    await settle();
    act(() => result.current.install());
    await settle();
    await settle();
    expect(result.current.phase).toEqual({ kind: 'failed', error: { code: 'hashMismatch', server: 'nodejs', detail: null } });

    act(() => result.current.tryAgain());
    await settle();
    await settle();
    expect(deps.run).toHaveBeenCalledTimes(2);
    expect(result.current.sheetOpen).toBe(false);
  });

  it('says a plan Rust could not read instead of calling the computer unsupported', async () => {
    const { deps } = fakeComputer(fromNothing);
    vi.mocked(deps.plan).mockRejectedValueOnce('install-failed:could not read the app folder');
    const { result } = renderHook(() => useAgentSetup('claude-acp', { deps }));
    await settle();
    expect(result.current.phase).toEqual({ kind: 'failed', error: { code: 'installFailed', detail: 'install-failed:could not read the app folder' } });
  });

  /** Remove ends a sign-in that waits on the browser. That ending is Remove's, so nothing says "Claude is installed". */
  it('goes from a waiting sign-in through Remove to the setup, never to an unfinished sign-in', async () => {
    const { state, deps } = fakeComputer(signInOnly);
    let endSignIn: (reason: string) => void = () => undefined;
    vi.mocked(deps.signIn).mockReturnValueOnce(new Promise((_, reject) => { endSignIn = reject; }));
    vi.mocked(deps.remove).mockImplementationOnce(async () => {
      endSignIn('login-failed:exit');
      state.plan = fromNothing;
      return NOTHING_KEPT;
    });
    const seen = new Set<string>();
    const { result } = renderHook(() => {
      const setup = useAgentSetup('claude-acp', { deps });
      seen.add(setup.phase.kind);
      return setup;
    });
    await settle();
    act(() => result.current.signIn('plan'));
    act(() => result.current.remove());
    await settle();
    await settle();
    expect(result.current.phase.kind).toBe('offer');
    expect(seen).not.toContain('notFinished');
  });

  /** The person closed the browser page and opens it again: the second wait must be followed like the first. */
  it('moves on by itself after the sign-in page was opened again', async () => {
    const { state, deps } = fakeComputer(signInOnly);
    const onReady = vi.fn();
    const { result } = renderHook(() => useAgentSetup('claude-acp', { onReady, deps }));
    await settle();
    act(() => result.current.signIn('plan'));
    act(() => result.current.signIn('plan'));
    expect(deps.signIn).toHaveBeenCalledTimes(2);
    state.browserDone = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('goes back to the sign-in when the person cancels it, as often as they do', async () => {
    const { deps } = fakeComputer(signInOnly);
    const { result } = renderHook(() => useAgentSetup('claude-acp', { deps }));
    await settle();
    for (const round of [1, 2]) {
      act(() => result.current.signIn('plan'));
      expect(result.current.phase.kind).toBe('waiting');
      act(() => result.current.cancelSignIn());
      await settle();
      expect(deps.stopSignIn).toHaveBeenCalledTimes(round);
      expect(result.current.phase.kind).toBe('signIn');
    }
  });

  /** Rust takes a second to end it; a silent button gets pressed twice, and a new page opened meanwhile would be ended too. */
  it('answers the Cancel press at once, and holds both presses until the sign-in has ended', async () => {
    const { deps } = fakeComputer(signInOnly);
    let ended!: () => void;
    vi.mocked(deps.stopSignIn).mockReturnValueOnce(new Promise((resolve) => { ended = resolve; }));
    render(
      <IntlProvider locale="en" messages={en}>
        <AgentSetupCard runtimeId="claude-acp" deps={deps} />
      </IntlProvider>,
    );
    await settle();
    fireEvent.click(screen.getByTestId('sign-in-way-plan'));
    fireEvent.click(screen.getByTestId('agent-setup-cancel-sign-in'));
    expect(screen.getByTestId('agent-setup-cancel-sign-in')).toHaveTextContent(en.agentSetup.signIn.stopping);
    expect(screen.getByTestId('agent-setup-cancel-sign-in')).toBeDisabled();
    expect(screen.getByTestId('agent-setup-action')).toBeDisabled();
    ended();
    await settle();
    expect(screen.getByTestId('sign-in-way-plan')).toBeEnabled();
  });

  describe('an install found running', () => {
    const second = stepEvent({ step: 2, steps: 3, stepKind: 'cli' });
    const third = stepEvent({ step: 3, steps: 3, stepKind: 'connector' });
    const found = async (progress: SetupPlan['progress'], during: (emit: (event: SetupProgressEvent) => void) => void = () => undefined) => {
      const { deps } = fakeComputer({ ...fromNothing, running: true, progress });
      const { emit } = eventsOf(deps);
      vi.mocked(deps.run).mockReturnValue(new Promise(() => undefined));
      vi.mocked(deps.plan).mockImplementation(async () => {
        during(emit);
        return { ...fromNothing, running: true, progress };
      });
      const { result } = renderHook(() => useAgentSetup('claude-acp', { deps }));
      await settle();
      return { emit, step: () => (result.current.phase.kind === 'installing' ? result.current.phase.progress?.step ?? null : result.current.phase.kind) };
    };

    it('comes back at the step that runs, and follows it from there', async () => {
      const card = await found(second);
      expect(card.step()).toBe(2);
      act(() => card.emit(stepEvent({})));
      expect(card.step(), 'an event that names no step says nothing').toBe(2);
      act(() => card.emit(third));
      expect(card.step()).toBe(3);
    });

    it('keeps the step it heard while the older answer was on its way', async () => {
      const card = await found(second, (emit) => emit(third));
      expect(card.step()).toBe(3);
    });

    it.each([['no event yet', null], ['a plan without the field', undefined], ['an event that names no step', stepEvent({})]] as const)(
      'says it starts for %s', async (_, progress) => {
        expect((await found(progress)).step()).toBeNull();
      });
  });

  /** The dock takes the card with it when it shuts; the map beside it must still know, and hear the end. */
  it('stays under way after the card has gone, through the install and through the sign-in', async () => {
    const { deps } = fakeComputer(fromNothing);
    let installed!: () => void;
    let signedIn!: (worked: boolean) => void;
    vi.mocked(deps.run).mockReturnValue(new Promise((resolve) => { installed = resolve; }));
    vi.mocked(deps.signIn).mockReturnValue(new Promise((resolve) => { signedIn = resolve; }));
    const changed = vi.fn();
    const stopListening = onAcpRuntimesChanged(changed);
    const map = renderHook(() => useSetupUnderWay('claude-gone'));
    expect(map.result.current).toBeNull();

    const installing = renderHook(() => useAgentSetup('claude-gone', { deps }));
    await settle();
    act(() => installing.result.current.install());
    installing.unmount();
    expect(map.result.current).toBe('installing');
    installed();
    await settle();
    expect(map.result.current).toBeNull();
    expect(changed).toHaveBeenLastCalledWith(null);

    const signing = renderHook(() => useAgentSetup('claude-gone', { deps: { ...deps, plan: async () => signInOnly } }));
    await settle();
    act(() => signing.result.current.signIn('plan'));
    signing.unmount();
    expect(map.result.current).toBe('signingIn');
    signedIn(true);
    await settle();
    expect(map.result.current).toBeNull();
    expect(changed).toHaveBeenLastCalledWith('claude-gone');
    stopListening();
  });

  it('is still under way when the page opened again and only the first press ended', async () => {
    const { deps } = fakeComputer(signInOnly);
    let endFirst!: () => void;
    vi.mocked(deps.signIn).mockReturnValueOnce(new Promise((_, reject) => { endFirst = () => reject(new Error('repair-failed:sign-in')); }));
    let endSecond!: () => void;
    vi.mocked(deps.signIn).mockReturnValueOnce(new Promise((_, reject) => { endSecond = () => reject(new Error('repair-failed:sign-in')); }));
    const map = renderHook(() => useSetupUnderWay('claude-gone'));
    const { result } = renderHook(() => useAgentSetup('claude-gone', { deps }));
    await settle();
    act(() => result.current.signIn('plan'));
    act(() => result.current.signIn('plan'));
    endFirst();
    await settle();
    expect(map.result.current).toBe('signingIn');
    endSecond();
    await settle();
    expect(map.result.current).toBeNull();
  });

  describe('Try again', () => {
    const failed = async () => {
      const { state, deps } = fakeComputer(fromNothing);
      vi.mocked(deps.run).mockRejectedValueOnce({ code: 'installFailed', detail: null });
      const { result } = renderHook(() => useAgentSetup('claude-acp', { deps }));
      await settle();
      act(() => result.current.install());
      await settle();
      expect(result.current.phase.kind).toBe('failed');
      return { state, deps, result };
    };

    it('answers at once and runs once, however often it is pressed', async () => {
      const { deps, result } = await failed();
      vi.mocked(deps.run).mockReturnValue(new Promise(() => undefined));
      act(() => {
        result.current.tryAgain();
        result.current.tryAgain();
      });
      expect(result.current.phase.kind).toBe('installing');
      await settle();
      await settle();
      expect(deps.run).toHaveBeenCalledTimes(2);
      expect(result.current.phase.kind, 'the second press leaves the running install alone').toBe('installing');
    });

    it('shows a plan that changed instead of running it', async () => {
      const { state, deps, result } = await failed();
      state.plan = { ...fromNothing, steps: fromNothing.steps.slice(1) };
      act(() => result.current.tryAgain());
      await settle();
      expect(result.current.phase.kind).toBe('offer');
      expect(result.current.sheetOpen).toBe(true);
      expect(deps.run).toHaveBeenCalledTimes(1);
    });

    it('installs nothing after a Stop pressed before it began', async () => {
      const { deps, result } = await failed();
      act(() => result.current.tryAgain());
      act(() => result.current.stop());
      await settle();
      expect(result.current.phase.kind).toBe('offer');
      expect(deps.run).toHaveBeenCalledTimes(1);
    });
  });

  /** They left while the browser was open. Offering "Sign in" again would open a second page over the first. */
  it('finds a sign-in that still waits, and refreshes in place when it finishes', async () => {
    const waiting: SetupPlan = { ...signInOnly, signingIn: true };
    const { state, deps } = fakeComputer(waiting);
    const onReady = vi.fn();
    const onFound = vi.fn();
    const { result } = renderHook(() => useAgentSetup('claude-acp', { onReady, onFound, deps }));
    await settle();
    expect(result.current.phase.kind).toBe('waiting');
    state.browserDone = true;
    state.plan = { ...signInOnly, steps: [], facts: { ...signInOnly.facts, signIn: 'app' } };
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(result.current.phase.kind).toBe('ready');
    expect(onFound).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
  });

  /** Detection said set it up and the plan says it is ready: the screen beside the card must hear, and no chat opens. */
  it('tells the screen when it finds the agent ready, on opening and on Try again', async () => {
    const ready: SetupPlan = { ...signInOnly, steps: [], facts: { ...signInOnly.facts, signIn: 'app' } };
    const onReady = vi.fn();
    const onFound = vi.fn();
    const opened = renderHook(() => useAgentSetup('claude-acp', { onReady, onFound, deps: fakeComputer(ready).deps }));
    await settle();
    expect(opened.result.current.phase.kind).toBe('ready');
    expect(onFound).toHaveBeenCalledTimes(1);

    const { state, deps } = fakeComputer(fromNothing);
    vi.mocked(deps.run).mockRejectedValueOnce('network');
    const { result } = renderHook(() => useAgentSetup('claude-acp', { onReady, onFound, deps }));
    await settle();
    act(() => result.current.install());
    await settle();
    await settle();
    expect(result.current.phase.kind).toBe('failed');
    state.plan = ready;
    act(() => result.current.tryAgain());
    await settle();
    expect(result.current.phase.kind).toBe('ready');
    expect(onFound).toHaveBeenCalledTimes(2);
    expect(onReady).not.toHaveBeenCalled();
  });

  /** `claude` is slow while it writes the sign-in it just made: the sign-in's own answer stands. */
  it('takes a sign-in that worked at its word when the status check is silent', async () => {
    const { deps } = fakeComputer(signInOnly);
    vi.mocked(deps.signIn).mockResolvedValueOnce(true);
    vi.mocked(deps.signInState).mockResolvedValue('unknown');
    const onReady = vi.fn();
    const { result } = renderHook(() => useAgentSetup('claude-acp', { onReady, deps }));
    await settle();
    act(() => result.current.signIn('plan'));
    await settle();
    expect(result.current.phase.kind).toBe('ready');
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('reads the sign-in\'s own check, where no answer is not signed out', async () => {
    const asked = vi.fn(async (): Promise<unknown> => [{ id: 'login', state: 'unknown' }]);
    native.invoke = asked;
    await expect(signInForTheApp('claude-acp', 'plan')).resolves.toBe(true);
    asked.mockResolvedValueOnce([{ id: 'login', state: 'problem' }]);
    await expect(signInForTheApp('claude-acp', 'plan')).resolves.toBe(false);
    native.invoke = null;
  });

  it.each(['pressed', 'found'] as const)('asks a silent status check again before a %s sign-in is not finished', async (started) => {
    const { state, deps } = fakeComputer(started === 'found' ? { ...signInOnly, signingIn: true } : signInOnly);
    vi.mocked(deps.signInState).mockResolvedValue('unknown');
    const begin = async () => {
      const { result } = renderHook(() => useAgentSetup('claude-acp', { deps }));
      await settle();
      if (started === 'pressed') {
        vi.mocked(deps.signIn).mockRejectedValueOnce(new Error('repair-failed:sign-in'));
        act(() => result.current.signIn('plan'));
      }
      await act(async () => {
        await vi.advanceTimersByTimeAsync(SIGN_IN_POLL_MS + 1);
      });
      expect(result.current.phase.kind).toBe('waiting');
      return result;
    };
    const signedIn = await begin();
    // The plan behind it is as silent, so it still lists the sign-in.
    state.plan = { ...signInOnly };
    vi.mocked(deps.signInState).mockResolvedValue('signedIn');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SIGN_IN_POLL_MS + 1);
    });
    expect(signedIn.current.phase.kind).toBe('ready');
    cleanup();

    state.plan = started === 'found' ? { ...signInOnly, signingIn: true } : signInOnly;
    vi.mocked(deps.signInState).mockResolvedValue('unknown');
    const silent = await begin();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SIGN_IN_POLL_MS * 4);
    });
    expect(silent.current.phase.kind).toBe('notFinished');
  });

  it('says why no sign-in started over an older one that could not be deleted', async () => {
    const { deps } = fakeComputer(signInOnly);
    vi.mocked(deps.signIn).mockRejectedValue('repair-failed:sign-in-kept:keychain did not delete the item');
    vi.mocked(deps.signInState).mockResolvedValue('ended');
    render(<IntlProvider locale="en" messages={en}><AgentSetupCard runtimeId="claude-acp" deps={deps} /></IntlProvider>);
    await settle();
    fireEvent.click(screen.getByTestId('sign-in-way-plan'));
    await settle();
    expect(screen.getByTestId('agent-setup-line')).toHaveTextContent(en.agentSetup.signIn.oldKept);
    expect(screen.getByTestId('sign-in-way-plan')).toBeEnabled();
  });

  it('does not wait for ever for a sign-in it found that has ended', async () => {
    const { deps } = fakeComputer({ ...signInOnly, signingIn: true });
    vi.mocked(deps.signInState).mockResolvedValue('ended');
    const { result } = renderHook(() => useAgentSetup('claude-acp', { deps }));
    await settle();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SIGN_IN_POLL_MS + 1);
    });
    expect(result.current.phase.kind).toBe('notFinished');
  });

  it('leaves a waiting sign-in waiting when a working chat refuses Remove', async () => {
    const { state, deps } = fakeComputer(signInOnly);
    vi.mocked(deps.remove).mockRejectedValueOnce({ code: 'busy', folder: 'work/shop', chatsEnded: false });
    const onReady = vi.fn();
    const changed = vi.fn();
    const stop = onAcpRuntimesChanged(changed);
    const { result } = renderHook(() => useAgentSetup('claude-acp', { onReady, deps }));
    await settle();
    act(() => result.current.signIn('plan'));
    act(() => result.current.remove());
    await settle();
    expect(result.current.phase.kind).toBe('waiting');
    expect(result.current.removeError).toMatchObject({ code: 'busy', folder: 'work/shop' });
    expect(changed).not.toHaveBeenCalled();
    state.browserDone = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    expect(onReady).toHaveBeenCalledTimes(1);
    stop();
  });

  /** Detection also counts the terminal's sign-in, which would end the wait for one never made. */
  it('asks only the app\'s own folder whether the browser sign-in finished', async () => {
    const asked: string[] = [];
    native.invoke = async (command) => {
      asked.push(command);
      if (command === 'acp_setup_plan') return signInOnly;
      if (command === 'acp_detect_runtimes') return [{ id: 'claude-acp', state: 'ready' }];
      return command === 'acp_setup_signed_in' ? 'ended' : new Promise(() => undefined);
    };
    const onReady = vi.fn();
    const { result, unmount } = renderHook(() => useAgentSetup('claude-acp', { onReady }));
    await settle();
    act(() => result.current.signIn('plan'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SIGN_IN_POLL_MS + 1);
    });
    expect(asked).toContain('acp_setup_signed_in');
    expect(result.current.phase.kind).toBe('waiting');
    expect(onReady).not.toHaveBeenCalled();
    unmount();
    native.invoke = null;
  });

  it('tells the lists of agents once the program is installed, before the sign-in, and again once it is removed', async () => {
    const { deps } = fakeComputer(fromNothing);
    const changed = vi.fn();
    const stop = onAcpRuntimesChanged(changed);
    const { result } = renderHook(() => useAgentSetup('claude-acp', { deps }));
    await settle();
    act(() => result.current.install());
    await settle();
    await settle();
    expect(result.current.phase.kind).toBe('signIn');
    expect(changed).toHaveBeenCalledTimes(1);
    act(() => result.current.remove());
    await settle();
    await settle();
    expect(changed).toHaveBeenCalledTimes(2);
    stop();
  });
});

describe('AgentSetupCard, stopped', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const showCard = (deps: AgentSetupDeps, [locale, messages]: readonly [string, typeof en]) =>
    render(
      <IntlProvider locale={locale} messages={messages}>
        <AgentSetupCard runtimeId="claude-acp" removable deps={deps} />
      </IntlProvider>,
    );
  const pressRemove = () => {
    fireEvent.click(screen.getByTestId('agent-setup-remove'));
    fireEvent.click(screen.getByTestId('agent-setup-remove-confirmed'));
  };
  const LANGUAGES = [['en', en], ['ko', ko as unknown as typeof en]] as const;

  it.each(LANGUAGES.flatMap((language) => ['install-failed:npm error code E404', 'plan-mismatch'].map((raw) => [language[0], raw, language] as const)))(
    'says in %s that Claude could not be set up, with %s whole under Details', async (_, raw, language) => {
      const { deps } = fakeComputer(fromNothing);
      vi.mocked(deps.plan).mockRejectedValueOnce(raw);
      const { container } = showCard(deps, language);
      await settle();
      expect(screen.getByRole('alert')).toHaveTextContent(language[1].agentSetup.error.installFailed);
      expect(container).not.toHaveTextContent(raw);
      fireEvent.click(screen.getByRole('button', { name: language[1].acpChat.trouble.details }));
      expect(screen.getByText(raw)).toBeInTheDocument();
    });

  /** A person who left comes back to the reason, whole under Details, and Try again shows the steps before it runs. */
  it.each(LANGUAGES.map((language) => [language[0], language] as const))('says in %s what stopped an install that failed while nobody looked', async (_, language) => {
    const lastFailure = { code: 'refused', server: 'npm', status: 403, detail: 'npm error code E403' } as const;
    const { deps } = fakeComputer({ ...fromNothing, lastFailure });
    for (let visit = 0; visit < 2; visit += 1) {
      const shown = showCard(deps, language);
      await settle();
      const words = language[1].agentSetup.error;
      expect(screen.getByRole('alert')).toHaveTextContent(words.refusedNotAllowed.replace('{server}', words.servers.npm).replace('{status}', '403'));
      expect(screen.getByTestId('agent-setup-action')).toHaveTextContent(words.tryAgain);
      fireEvent.click(screen.getByRole('button', { name: language[1].acpChat.trouble.details }));
      expect(screen.getByText('npm error code E403')).toBeInTheDocument();
      if (visit === 0) shown.unmount();
    }
    fireEvent.click(screen.getByTestId('agent-setup-action'));
    await settle();
    expect(deps.run).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  describe('the sheet the map asked for', () => {
    afterEach(forgetSheetRequest);
    const showDock = (deps: AgentSetupDeps, opensOnRequest = true) =>
      render(
        <IntlProvider locale="en" messages={en}>
          <AgentSetupCard runtimeId="claude-acp" opensOnRequest={opensOnRequest} deps={deps} />
        </IntlProvider>,
      );

    it('opens once the card knows what to install, and once only', async () => {
      const { deps } = fakeComputer(fromNothing);
      requestSetupSheet('claude-acp');
      const first = showDock(deps);
      expect(screen.queryByRole('dialog')).toBeNull();
      await settle();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      first.unmount();
      showDock(deps);
      await settle();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it.each<[string, SetupPlan]>([
      ['an install runs', { ...fromNothing, running: true }],
      ['the last install failed', { ...fromNothing, lastFailure: { code: 'installFailed', detail: null } }],
      ['only the sign-in is left', signInOnly],
    ])('stays shut when %s, then and later', async (_, plan) => {
      const { state, deps } = fakeComputer(plan);
      vi.mocked(deps.run).mockReturnValue(new Promise(() => undefined));
      requestSetupSheet('claude-acp');
      const first = showDock(deps);
      await settle();
      expect(screen.queryByRole('dialog')).toBeNull();
      first.unmount();
      state.plan = fromNothing;
      showDock(deps);
      await settle();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('is not for a card on another page', async () => {
      requestSetupSheet('claude-acp');
      showDock(fakeComputer(fromNothing).deps, false);
      await settle();
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  /** Rust keeps the reason until the next Install, so it is still in the plan after a Remove that did not finish. */
  it.each(['came back', 'just failed'] as const)('says only what Remove answered, not beside why an install failed that %s', async (when) => {
    const lastFailure = { code: 'refused', server: 'npm', status: 403, detail: 'npm error code E403' } as const;
    const holds = { ...fromNothing, lastFailure, facts: { ...fromNothing.facts, atlasInstalled: true, removes: { program: true, node: true, signIn: 'none' as const } } };
    const { state, deps } = fakeComputer(when === 'came back' ? holds : { ...holds, lastFailure: null });
    vi.mocked(deps.run).mockImplementation(async () => {
      state.plan = holds;
      throw lastFailure;
    });
    vi.mocked(deps.remove).mockRejectedValueOnce({ code: 'busy', folder: 'shop', chatsEnded: false });
    render(
      <IntlProvider locale="en" messages={en}>
        <AgentSetupCard runtimeId="claude-acp" removable deps={deps} />
      </IntlProvider>,
    );
    await settle();
    if (when === 'just failed') {
      fireEvent.click(screen.getByTestId('agent-setup-action'));
      fireEvent.click(screen.getByRole('button', { name: en.agentSetup.sheet.install }));
      await settle();
    }
    expect(screen.getByRole('alert')).toHaveTextContent('403');
    fireEvent.click(screen.getByTestId('agent-setup-remove'));
    fireEvent.click(screen.getByTestId('agent-setup-remove-confirmed'));
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent('shop');
    expect(screen.getByTestId('agent-setup-action')).toHaveTextContent(en.agentSetup.card.setUp);
    act(() => setRemoveError('claude-acp', null));
  });

  it.each([
    [{ because: 'anotherAgent', runtimeId: 'codex-acp' }, 'doneNode'],
    [{ because: 'inUse' }, 'doneNodeInUse'],
    [null, null],
  ] as const)('says why Node.js stayed: %o', async (nodeKept, said) => {
    const { deps } = fakeComputer({ ...signInOnly, lastFailure: { code: 'installFailed', detail: 'x' } });
    render(
      <IntlProvider locale="en" messages={en}>
        <AgentSetupCard runtimeId="claude-acp" removable removed={{ nodeKept, chatsEnded: false }} deps={deps} />
      </IntlProvider>,
    );
    await settle();
    const line = screen.getByTestId('agent-setup-removed');
    for (const key of ['doneNode', 'doneNodeInUse'] as const) {
      if (key === said) expect(line).toHaveTextContent(en.agentSetup.remove[key]);
      else expect(line).not.toHaveTextContent(en.agentSetup.remove[key]);
    }
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says that an older Node.js of Atlas\'s own needs a security update', async () => {
    const { deps } = fakeComputer({ ...fromNothing, facts: { ...fromNothing.facts, runtime: 'update' } });
    const { container } = showCard(deps, LANGUAGES[0]);
    await settle();
    const row = container.querySelector('[data-fact="runtime"]');
    expect(row).toHaveTextContent(en.agentSetup.card.factUpdate.replace('{thing}', en.agentSetup.card.things.runtime));
    expect(row).toHaveAttribute('data-found', 'false');
  });

  it('says nothing of a Node.js of the person\'s that the agents cannot use', async () => {
    const { deps } = fakeComputer({ ...fromNothing, facts: { ...fromNothing.facts, runtime: 'unusable' } });
    const { container } = showCard(deps, LANGUAGES[0]);
    await settle();
    expect(container.querySelectorAll('[data-fact]')).toHaveLength(2);
    expect(screen.getByTestId('agent-setup-facts')).not.toHaveTextContent('Node.js');
  });

  it('draws a moving bar, and no count, for a step that counts no bytes', async () => {
    const { deps } = fakeComputer(fromNothing);
    vi.mocked(deps.run).mockReturnValueOnce(new Promise(() => undefined));
    const { emit } = eventsOf(deps);
    showCard(deps, LANGUAGES[0]);
    await settle();
    fireEvent.click(screen.getByTestId('agent-setup-action'));
    fireEvent.click(screen.getByRole('button', { name: en.agentSetup.sheet.install }));
    await settle();
    act(() => emit(stepEvent({ step: 2, steps: 3, stepKind: 'cli', total: 253_494_318 })));
    expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');
    expect(screen.getByTestId('agent-setup-progress').textContent?.match(/\d+ MB/g)).toEqual(['86 MB']);
  });

  it.each(['node', 'cli'] as const)('reads an install of %s started from Check connection as no step', async (job) => {
    const elsewhere = stepEvent({ job, received: 4_000_000, total: 51_000_000 });
    const { deps } = fakeComputer({ ...fromNothing, running: true, progress: elsewhere });
    const { emit } = eventsOf(deps);
    vi.mocked(deps.run).mockReturnValue(new Promise(() => undefined));
    showCard(deps, LANGUAGES[0]);
    await settle();
    const shown = () => screen.getByTestId('agent-setup-progress').innerHTML;
    expect(screen.getByRole('progressbar')).toHaveAccessibleName(en.agentSetup.progress.starting);
    expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');

    act(() => emit(stepEvent({ step: 2, steps: 3, stepKind: 'cli' })));
    const atStepTwo = shown();
    expect(atStepTwo).toContain('2');
    act(() => emit(elsewhere));
    expect(shown(), 'neither the words nor the bar go back').toBe(atStepTwo);
  });

  it('says what a failed Remove left, never the operating system\'s words, and still does on the card that replaces it', async () => {
    const raw = 'left-behind:/app/runtimes/node: Permission denied (os error 13)';
    const { state, deps } = fakeComputer({ ...signInOnly, facts: { ...signInOnly.facts, removes: { program: true, node: true, signIn: 'app' } } });
    vi.mocked(deps.remove).mockImplementationOnce(async () => {
      state.plan = { ...fromNothing };
      throw { code: 'leftBehind', detail: raw, chatsEnded: true };
    });
    let shown = showCard(deps, LANGUAGES[0]);
    const swap = onAcpRuntimesChanged(() => {
      shown.unmount();
      shown = showCard(deps, LANGUAGES[0]);
    });
    await settle();
    pressRemove();
    await settle();
    await settle();
    swap();
    expect(screen.getByTestId('agent-setup-remove-error')).toHaveTextContent(en.agentSetup.remove.failedFiles);
    expect(shown.container).not.toHaveTextContent('Permission denied');
    fireEvent.click(screen.getByRole('button', { name: en.acpChat.trouble.details }));
    expect(screen.getByText(raw)).toBeInTheDocument();

    pressRemove();
    await settle();
    await settle();
    expect(screen.queryByTestId('agent-setup-remove-error')).toBeNull();
    expect(screen.queryByTestId('agent-setup-remove')).toBeNull();
  });

  it.each([
    [{ code: 'busy', folder: 'work/shop', chatsEnded: false }, 'Claude is still working in work/shop, or waiting there for your answer.'],
    [{ code: 'installing', runtimeId: 'codex-acp', chatsEnded: false }, 'Atlas is still installing Codex.'],
  ])('says what refused Remove, %j, and does not repeat it to a later visit', async (refusal, sentence) => {
    const { deps } = fakeComputer(signInOnly);
    vi.mocked(deps.remove).mockRejectedValueOnce(refusal);
    const shown = showCard(deps, LANGUAGES[0]);
    await settle();
    pressRemove();
    await settle();
    expect(screen.getByTestId('agent-setup-remove-error')).toHaveTextContent(sentence);
    shown.unmount();
    showCard(deps, LANGUAGES[0]);
    await settle();
    expect(screen.queryByTestId('agent-setup-remove-error')).toBeNull();
  });

  /** Each says what is still here. A refusal changed nothing, so the card is where it was, and the next visit does not repeat it. */
  it.each<[unknown, string]>([
    [{ code: 'installing', runtimeId: 'claude-acp', chatsEnded: false }, en.agentSetup.remove.installing.replace('{agent}', 'Claude Code')],
    [{ code: 'installing', runtimeId: 'codex-acp', chatsEnded: false }, en.agentSetup.remove.installing.replace('{agent}', 'Codex')],
    [{ code: 'chatStillRunning', detail: 'x', chatsEnded: true }, en.agentSetup.remove.failedChat],
    [{ code: 'signInKept', by: 'keychain', detail: 'x', chatsEnded: true }, en.agentSetup.remove.failedKeychain],
    [{ code: 'signInKept', by: 'file', detail: 'x', chatsEnded: true }, en.agentSetup.remove.failedSignIn],
    [{ code: 'signInKept', by: 'browser', detail: 'x', chatsEnded: true }, en.agentSetup.remove.failedSignIn],
    [{ code: 'leftBehind', detail: 'x', chatsEnded: true }, en.agentSetup.remove.failed],
    ['unknown command acp_setup_remove', en.agentSetup.remove.failed],
  ])('words %j', async (raw, sentence) => {
    const { deps } = fakeComputer(signInOnly);
    vi.mocked(deps.remove).mockRejectedValueOnce(raw);
    showCard(deps, LANGUAGES[0]);
    await settle();
    pressRemove();
    await settle();
    await settle();
    expect(screen.getByTestId('agent-setup-remove-error')).toHaveTextContent(sentence);
    expect(screen.getByTestId('agent-setup-remove')).toBeEnabled();
    cleanup();
    setRemoveError('claude-acp', null);
  });

  it('names what goes, and asks with neither press under the first Enter', async () => {
    const { deps } = fakeComputer({ ...signInOnly, facts: { ...signInOnly.facts, removes: { program: true, node: false, signIn: 'app' } } });
    showCard(deps, LANGUAGES[0]);
    await settle();
    const row = screen.getByTestId('agent-setup-removal');
    expect(row).toHaveTextContent(en.agentSetup.remove.heldBoth);
    fireEvent.click(screen.getByTestId('agent-setup-remove'));
    const [keep, remove] = within(screen.getByTestId('agent-setup-remove-confirm')).getAllByRole('button').slice(-2);
    expect(keep).toHaveTextContent(en.agentSetup.remove.cancel);
    expect(remove).toHaveTextContent(en.agentSetup.remove.confirm);
    expect([keep, remove]).not.toContain(document.activeElement);
    expect(screen.getByTestId('agent-setup-remove-confirm')).toContainElement(document.activeElement as HTMLElement);
  });

  /** A person whose Node.js is their own read that Remove deletes it, and feared for it. */
  it.each(
    (['app', 'none'] as const).flatMap((signIn) => [[true, true], [true, false], [false, true], ...(signIn === 'none' ? [[false, false]] : [])].flatMap(([program, node]) =>
      Object.entries({ en, ja, ko, zh }).map(([locale, words]) => [locale, { program: program!, node: node!, signIn }, words as typeof en] as const),
    )),
  )('in %s, names only what goes when Remove takes %j', async (locale, removes, words) => {
    const { deps } = fakeComputer({ ...signInOnly, facts: { ...signInOnly.facts, removes } });
    showCard(deps, [locale, words]);
    await settle();
    const names = (text: string) => ({
      program: text.includes('Claude Code'),
      node: text.includes('Node.js'),
      signIn: /sign-in|로그인|サインイン|登录/.test(text),
    });
    const goes = { program: removes.program, node: removes.node, signIn: removes.signIn !== 'none' };
    fireEvent.click(screen.getByTestId('agent-setup-remove'));
    const dialog = screen.getByTestId('agent-setup-remove-confirm');
    const [body] = dialog.querySelectorAll('p');
    if (goes.program || goes.node) expect(names(body!.textContent!)).toEqual(goes);
    fireEvent.click(screen.getByTestId('agent-setup-remove-more'));
    expect(dialog.textContent!.includes('Node.js')).toBe(removes.node);
    const onlyFiles = !goes.program && !goes.node && !goes.signIn;
    expect(dialog.textContent!.includes(words.agentSetup.remove.moreSettings), 'said once').toBe(!onlyFiles);
    expect(screen.getByTestId('agent-setup-remove').parentElement!.textContent!.includes('Claude Code'), 'the row').toBe(goes.program && goes.signIn);
  });

  /** The answer after the deletion is what the person reads: the computer may be signed in some other way. */
  it.each([
    ['problem', en.agentSetup.signOut.done],
    ['ok', en.agentSetup.signOut.doneComputer],
    ['unknown', en.agentSetup.signOut.doneUnknown],
  ])('signs out of the chats alone after one question, and a login that reads %s after it is told as it is', async (state, sentence) => {
    const { deps } = fakeComputer({ ...signInOnly, steps: [], facts: { ...signInOnly.facts, signIn: 'app', removes: { program: false, node: false, signIn: 'app' } } });
    const asked = vi.fn(async () => [{ id: 'login', state }]);
    native.invoke = asked as never;
    deps.signOut = signOutOfTheApp;
    const Page = () => {
      const [removed, setRemoved] = useState<RemovedSetup | null>(null);
      return <AgentSetupCard runtimeId="claude-acp" removeOnly removed={removed} onRemoved={setRemoved} deps={deps} />;
    };
    render(<IntlProvider locale="en" messages={en}><Page /></IntlProvider>);
    await settle();
    expect(screen.queryByTestId('agent-setup-remove'), 'nothing else is held').toBeNull();
    fireEvent.click(screen.getByTestId('agent-setup-sign-out'));
    expect(asked).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('agent-setup-sign-out-confirmed'));
    await settle();
    expect(asked).toHaveBeenCalledExactlyOnceWith('acp_reset_connection', { runtimeId: 'claude-acp' });
    expect(deps.remove).not.toHaveBeenCalled();
    expect(screen.getByTestId('agent-setup-removed')).toHaveTextContent(sentence);
  });

  it.each([
    ['offers Sign out beside the computer\'s own sign-in, since Atlas\'s may be the one that pays', 'app', 1],
    ['offers no Sign out where only the computer\'s own sign-in answers', 'none', 0],
  ] as const)('%s, and says that one stays', async (_, signIn, offered) => {
    const { deps } = fakeComputer({ ...signInOnly, steps: [], facts: { ...signInOnly.facts, signIn: 'computer', removes: { program: true, node: true, signIn } } });
    render(<IntlProvider locale="en" messages={en}><AgentSetupCard runtimeId="claude-acp" removeOnly deps={deps} /></IntlProvider>);
    await settle();
    expect(screen.queryAllByTestId('agent-setup-sign-out')).toHaveLength(offered);
    expect(screen.getByTestId('agent-setup-signed-in-by-computer')).toHaveTextContent(en.agentSetup.signOut.computer);
  });

  it('says on Agents that Claude is set up to chat, not that it answers there', async () => {
    render(<IntlProvider locale="en" messages={en}><AgentSetupCard runtimeId="claude-acp" deps={fakeComputer(signInOnly).deps} /></IntlProvider>);
    await settle();
    expect(screen.getByTestId('agent-setup-card')).toHaveTextContent(en.agentSetup.card.titleOnAgents);
    expect(screen.getByTestId('agent-setup-card')).not.toHaveTextContent(en.agentSetup.card.title);
  });

  it('beside a chat ends in the way to Agents, never in the ways to sign in', async () => {
    const { deps } = fakeComputer(signInOnly);
    render(<IntlProvider locale="en" messages={en}><AgentSetupCard runtimeId="claude-acp" signsInOnAgents deps={deps} /></IntlProvider>);
    await settle();
    expect(screen.getByTestId('connect-in-agents')).toHaveTextContent(en.agentSetup.inAgents.open);
    expect(screen.getByTestId('agent-setup-card')).toHaveTextContent(en.agentSetup.card.title);
    expect(screen.queryByTestId('sign-in-ways')).toBeNull();
  });

  it('says that a Claude of their own still answers only once the plan was read again', async () => {
    const own: SetupPlan = { ...signInOnly, steps: [], facts: { ...signInOnly.facts, signIn: 'app' } };
    const { deps } = fakeComputer(own);
    let read!: (plan: SetupPlan) => void;
    const Page = () => {
      const [removed, setRemoved] = useState<RemovedSetup | null>(null);
      return <AgentSetupCard runtimeId="claude-acp" removeOnly removed={removed} onRemoved={setRemoved} deps={deps} />;
    };
    render(<IntlProvider locale="en" messages={en}><Page /></IntlProvider>);
    await settle();
    vi.mocked(deps.plan).mockReturnValue(new Promise((resolve) => { read = resolve; }));
    pressRemove();
    await settle();
    expect(screen.getByTestId('agent-setup-removed')).not.toHaveTextContent(en.agentSetup.remove.doneOwn);
    read(own);
    await settle();
    expect(screen.getByTestId('agent-setup-removed')).toHaveTextContent(en.agentSetup.remove.doneOwn);
  });

  /** Two silent minutes would look like a hang while a password dialog stands behind the window. */
  it.each([
    ['MacIntel', 'app', true],
    ['MacIntel', 'none', false],
    ['Win32', 'app', false],
  ] as const)('on %s with sign-in %s, says a long Remove may wait for the keychain: %s', async (platform, signIn, said) => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
    const { deps } = fakeComputer({ ...signInOnly, facts: { ...signInOnly.facts, removes: { program: true, node: true, signIn } } });
    vi.mocked(deps.remove).mockReturnValueOnce(new Promise(() => undefined));
    showCard(deps, LANGUAGES[0]);
    await settle();
    pressRemove();
    expect(screen.queryByTestId('agent-setup-remove-waiting')).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(KEYCHAIN_WAIT_MS + 1);
    });
    expect(screen.queryByTestId('agent-setup-remove-waiting') !== null).toBe(said);
    vi.restoreAllMocks();
  });

  it('lets the person end a sign-in that waits, and does not talk of plans meanwhile', async () => {
    const { deps } = fakeComputer(signInOnly);
    showCard(deps, LANGUAGES[0]);
    await settle();
    fireEvent.click(screen.getByTestId('sign-in-way-plan'));
    expect(screen.queryByTestId('agent-setup-account')).toBeNull();
    fireEvent.click(screen.getByTestId('agent-setup-cancel-sign-in'));
    await settle();
    expect(deps.stopSignIn).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('sign-in-way-plan')).toBeEnabled();
  });

  /** A sign-in, or a program whose connector is missing: something to remove, whatever is left to set up. */
  it.each<[string, SetupPlan['steps']]>([
    ['nothing left', []],
    ['only the connector left', [{ kind: 'connector', version: null, size: null, commands: [] }]],
    ['everything left', fromNothing.steps],
  ])('offers Remove on both cards with %s to set up, and asks before it removes anything', async (_, steps) => {
    const plan: SetupPlan = { ...signInOnly, steps, facts: { ...signInOnly.facts, signIn: 'app' } };
    for (const card of ['removable', 'removeOnly'] as const) {
      const { deps } = fakeComputer(plan);
      const shown = render(
        <IntlProvider locale="en" messages={en}>
          <AgentSetupCard runtimeId="claude-acp" {...{ [card]: true }} deps={deps} />
        </IntlProvider>,
      );
      await settle();
      fireEvent.click(screen.getByTestId('agent-setup-remove'));
      fireEvent.click(screen.getByTestId('agent-setup-remove-cancel'));
      await settle();
      expect(deps.remove).not.toHaveBeenCalled();
      pressRemove();
      expect(deps.remove).toHaveBeenCalledTimes(1);
      shown.unmount();
    }
  });

  it('draws nothing for a ready agent Atlas holds nothing of', async () => {
    const { deps } = fakeComputer({ ...signInOnly, steps: [], facts: { ...signInOnly.facts, signIn: 'app', atlasInstalled: false, removes: fromNothing.facts.removes } });
    const { container } = render(
      <IntlProvider locale="en" messages={en}>
        <AgentSetupCard runtimeId="claude-acp" removeOnly deps={deps} />
      </IntlProvider>,
    );
    await settle();
    expect(container).toBeEmptyDOMElement();
  });
});

/** Every way the tool offers is named before anything is installed, and signing in is a transfer like the downloads. */
it.each(Object.entries({ en, ja, ko, zh }))('says a Console sign-in works too and names where signing in goes, in %s', (_, words) => {
  expect(words.agentSetup.card.account).toContain('Console');
  expect(words.agentSetup.sheet.signInGoes).toContain('Anthropic');
});

/** Every reason Rust sends has its own sentence in every language, each value filled in, and none names the button below it. */
describe.each(Object.entries({ en, ja, ko, zh }))('the reasons of a failed install in %s', (locale, words) => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const servers = ['nodejs', 'npm'] as const;
  const reasons: SetupError[] = [
    ...(['diskFull', 'noPermission', 'installFailed'] as const).map((code) => ({ code, detail: 'x' })),
    ...(['app', 'npm-cache'] as const).map((disk) => ({ code: 'noRoom' as const, need: 2 ** 31, free: 2 ** 20, disk, detail: null })),
    ...servers.flatMap((server) =>
      (['offline', 'notFound', 'timedOut', 'dropped', 'certificate', 'proxy', 'hashMismatch'] as const).map((code) => ({ code, server, detail: 'x' })),
    ),
    ...[401, 403, 503].map((status) => ({ code: 'refused' as const, server: 'npm' as const, status, detail: 'x' })),
    ...(['node', 'cli'] as const).map((program) => ({ code: 'doesNotStart' as const, program, detail: 'x' })),
  ];

  it('are all different', async () => {
    const said = new Set<string>();
    for (const lastFailure of reasons) {
      const { deps } = fakeComputer({ ...fromNothing, lastFailure });
      const shown = render(
        <IntlProvider locale={locale} messages={words}>
          <AgentSetupCard runtimeId="claude-acp" deps={deps} />
        </IntlProvider>,
      );
      await settle();
      const sentence = screen.getByRole('alert').textContent ?? '';
      expect(sentence).not.toMatch(/[{}]|agentSetup/);
      expect(sentence).not.toContain(words.agentSetup.error.tryAgain);
      said.add(sentence);
      shown.unmount();
    }
    expect(said.size).toBe(reasons.length);
  });
});
