import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { onAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';

import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import ko from '../../../../messages/ko.json';
import zh from '../../../../messages/zh.json';
import { KEYCHAIN_WAIT_MS } from '@/shared/lib/agent-chat/use-keychain-wait';

import { AgentSetupCard } from '../ui/AgentSetupCard';
import { signInForTheApp, type RemovedSetup, type SetupPlan, type SignInState } from './agent-setup';
import { setRemoveError } from './remove-error';
import { SIGN_IN_POLL_MS, useAgentSetup, type AgentSetupDeps } from './use-agent-setup';

/** The app's command channel, for what the card asks Rust when nothing stands in for it. */
const native = vi.hoisted(() => ({ invoke: null as null | ((command: string) => Promise<unknown>) }));
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({ nativeInvoke: () => native.invoke }));

const NOTHING_KEPT: RemovedSetup = { nodeKeptFor: null, chatsEnded: false };

const signInOnly: SetupPlan = {
  runtimeId: 'claude-acp',
  facts: { program: true, runtime: true, signIn: 'signed-out', atlasInstalled: true, removes: { program: true, node: true, signIn: 'none' }, pastChats: false },
  steps: [{ kind: 'sign-in', version: null, size: null, commands: ['claude auth login --claudeai'] }],
  downloadBytes: 0,
  diskBytes: 0,
  running: false,
  signingIn: false,
};

const fromNothing: SetupPlan = {
  ...signInOnly,
  facts: { ...signInOnly.facts, program: false, runtime: false, atlasInstalled: false, removes: { program: false, node: false, signIn: 'none' } },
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
    signInState: vi.fn(async (): Promise<SignInState> => {
      state.probes += 1;
      return state.browserDone ? 'signedIn' : 'waiting';
    }),
    listen: vi.fn(async () => () => undefined),
  };
  return { state, deps };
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

    act(() => result.current.signIn());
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

  /** Acceptance 2: from nothing, Install is the last Atlas press; the browser sign-in starts by itself. */
  it('goes from Install straight to the browser sign-in the sheet listed', async () => {
    const { deps } = fakeComputer(fromNothing);
    const { result } = renderHook(() => useAgentSetup('claude-acp', { deps }));
    await settle();
    expect(result.current.phase.kind).toBe('offer');

    act(() => result.current.openSheet());
    act(() => result.current.install());
    await settle();
    await settle();
    expect(deps.run).toHaveBeenCalledWith('claude-acp', fromNothing.steps.flatMap((step) => step.commands));
    expect(deps.signIn).toHaveBeenCalledTimes(1);
    expect(result.current.phase.kind).toBe('waiting');
  });

  it('never reports ready for an agent that was already ready when the card mounted', async () => {
    const { deps } = fakeComputer({ ...signInOnly, steps: [], facts: { ...signInOnly.facts, signIn: 'app' } });
    const onReady = vi.fn();
    const { result } = renderHook(() => useAgentSetup('claude-acp', { onReady, deps }));
    await settle();
    expect(result.current.phase.kind).toBe('ready');
    expect(onReady).not.toHaveBeenCalled();
  });

  it('says what failed, and Try again runs the same plan without a second sheet', async () => {
    const { deps } = fakeComputer(fromNothing);
    vi.mocked(deps.run).mockRejectedValueOnce('hash-mismatch');
    const { result } = renderHook(() => useAgentSetup('claude-acp', { deps }));
    await settle();
    act(() => result.current.install());
    await settle();
    await settle();
    expect(result.current.phase).toEqual({ kind: 'failed', error: { code: 'hashMismatch' } });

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
    expect(result.current.phase).toEqual({ kind: 'failed', error: { code: 'installFailed', raw: 'install-failed:could not read the app folder' } });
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
    act(() => result.current.signIn());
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
    act(() => result.current.signIn());
    act(() => result.current.signIn());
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
      act(() => result.current.signIn());
      expect(result.current.phase.kind).toBe('waiting');
      act(() => result.current.cancelSignIn());
      await settle();
      expect(deps.stopSignIn).toHaveBeenCalledTimes(round);
      expect(result.current.phase.kind).toBe('signIn');
    }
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
    act(() => result.current.signIn());
    await settle();
    expect(result.current.phase.kind).toBe('ready');
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('reads the sign-in\'s own check, where no answer is not signed out', async () => {
    const asked = vi.fn(async (): Promise<unknown> => [{ id: 'login', state: 'unknown' }]);
    native.invoke = asked;
    await expect(signInForTheApp('claude-acp')).resolves.toBe(true);
    asked.mockResolvedValueOnce([{ id: 'login', state: 'problem' }]);
    await expect(signInForTheApp('claude-acp')).resolves.toBe(false);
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
        act(() => result.current.signIn());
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
    act(() => result.current.signIn());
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
    act(() => result.current.signIn());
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
    expect(result.current.phase.kind).toBe('waiting');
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
    const { deps } = fakeComputer({ ...signInOnly, facts: { ...signInOnly.facts, removes: { program: false, node: false, signIn: 'copied' } } });
    showCard(deps, LANGUAGES[0]);
    await settle();
    const row = screen.getByTestId('agent-setup-removal');
    expect(row).toHaveTextContent(en.agentSetup.remove.heldSignIn);
    fireEvent.click(screen.getByTestId('agent-setup-remove'));
    const [keep, remove] = within(screen.getByTestId('agent-setup-remove-confirm')).getAllByRole('button').slice(-2);
    expect(keep).toHaveTextContent(en.agentSetup.remove.cancel);
    expect(remove).toHaveTextContent(en.agentSetup.remove.confirm);
    expect([keep, remove]).not.toContain(document.activeElement);
    expect(screen.getByTestId('agent-setup-remove-confirm')).toContainElement(document.activeElement as HTMLElement);
  });

  /** Two silent minutes would look like a hang while a password dialog stands behind the window. */
  it.each([
    ['MacIntel', 'copied', true],
    ['MacIntel', 'none', false],
    ['Win32', 'copied', false],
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
    fireEvent.click(screen.getByTestId('agent-setup-action'));
    expect(screen.queryByTestId('agent-setup-account')).toBeNull();
    fireEvent.click(screen.getByTestId('agent-setup-cancel-sign-in'));
    await settle();
    expect(deps.stopSignIn).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('agent-setup-action')).toHaveTextContent(en.agentSetup.signIn.action);
  });

  /** A copied sign-in, or a program whose connector is missing: something to remove, whatever is left to set up. */
  it.each<[string, SetupPlan['steps']]>([
    ['nothing left', []],
    ['only the connector left', [{ kind: 'connector', version: null, size: null, commands: [] }]],
    ['everything left', fromNothing.steps],
  ])('offers Remove on both cards with %s to set up, and asks before it removes anything', async (_, steps) => {
    const plan: SetupPlan = { ...signInOnly, steps, facts: { ...signInOnly.facts, signIn: 'terminal' } };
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

/** Atlas signs in with a Claude plan only, and signing in is a transfer like the downloads. */
it.each(Object.entries({ en, ja, ko, zh }))('promises no Console sign-in and names where signing in goes, in %s', (_, words) => {
  expect(JSON.stringify([words.agentSetup, words.mapStart])).not.toContain('Console');
  expect(words.agentSetup.sheet.signInGoes).toContain('Anthropic');
});
