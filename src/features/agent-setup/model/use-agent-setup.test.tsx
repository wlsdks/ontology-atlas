import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { onAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';

import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import ko from '../../../../messages/ko.json';
import zh from '../../../../messages/zh.json';
import { AgentSetupCard } from '../ui/AgentSetupCard';
import type { SetupPlan } from './agent-setup';
import { SIGN_IN_POLL_MS, useAgentSetup, type AgentSetupDeps } from './use-agent-setup';

/** The app's command channel, for what the card asks Rust when nothing stands in for it. */
const native = vi.hoisted(() => ({ invoke: null as null | ((command: string) => Promise<unknown>) }));
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({ nativeInvoke: () => native.invoke }));

const signInOnly: SetupPlan = {
  runtimeId: 'claude-acp',
  facts: { program: true, runtime: true, signIn: 'signed-out', atlasInstalled: true },
  steps: [{ kind: 'sign-in', version: null, size: null, commands: ['claude auth login --claudeai'] }],
  downloadBytes: 0,
  diskBytes: 0,
  running: false,
};

const fromNothing: SetupPlan = {
  ...signInOnly,
  facts: { program: false, runtime: false, signIn: 'signed-out', atlasInstalled: false },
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
    signIn: vi.fn(() => new Promise<void>(() => undefined)),
    stopSignIn: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    signedIn: vi.fn(async () => {
      state.probes += 1;
      return state.browserDone;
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

  it('leaves a waiting sign-in waiting when a working chat refuses Remove', async () => {
    const { state, deps } = fakeComputer(signInOnly);
    vi.mocked(deps.remove).mockRejectedValueOnce({ code: 'busy', folder: 'shop' });
    const onReady = vi.fn();
    const changed = vi.fn();
    const stop = onAcpRuntimesChanged(changed);
    const { result } = renderHook(() => useAgentSetup('claude-acp', { onReady, deps }));
    await settle();
    act(() => result.current.signIn());
    act(() => result.current.remove());
    await settle();
    expect(result.current.phase.kind).toBe('waiting');
    expect(result.current.removeError).toEqual({ code: 'busy', folder: 'shop' });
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
      return command === 'acp_setup_signed_in' ? false : new Promise(() => undefined);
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
    const { state, deps } = fakeComputer(signInOnly);
    vi.mocked(deps.remove).mockImplementationOnce(async () => {
      state.plan = { ...fromNothing };
      throw { code: 'failed', detail: raw };
    });
    let shown = showCard(deps, LANGUAGES[0]);
    const swap = onAcpRuntimesChanged(() => {
      shown.unmount();
      shown = showCard(deps, LANGUAGES[0]);
    });
    await settle();
    fireEvent.click(screen.getByTestId('agent-setup-remove'));
    await settle();
    await settle();
    swap();
    expect(screen.getByTestId('agent-setup-remove-error')).toHaveTextContent(en.agentSetup.remove.failed);
    expect(shown.container).not.toHaveTextContent('Permission denied');
    fireEvent.click(screen.getByRole('button', { name: en.acpChat.trouble.details }));
    expect(screen.getByText(raw)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('agent-setup-remove'));
    await settle();
    await settle();
    expect(screen.queryByTestId('agent-setup-remove-error')).toBeNull();
    expect(screen.queryByTestId('agent-setup-remove')).toBeNull();
  });

  it('names the folder of the chat that refused Remove, and does not repeat it to a later visit', async () => {
    const { deps } = fakeComputer(signInOnly);
    vi.mocked(deps.remove).mockRejectedValueOnce({ code: 'busy', folder: 'shop' });
    const shown = showCard(deps, LANGUAGES[0]);
    await settle();
    fireEvent.click(screen.getByTestId('agent-setup-remove'));
    await settle();
    expect(screen.getByTestId('agent-setup-remove-error')).toHaveTextContent('Claude is still working in shop, or waiting there for your answer.');
    shown.unmount();
    showCard(deps, LANGUAGES[0]);
    await settle();
    expect(screen.queryByTestId('agent-setup-remove-error')).toBeNull();
  });

  /** A copied sign-in, or a program whose connector is missing: something to remove, whatever is left to set up. */
  it.each<[string, SetupPlan['steps']]>([
    ['nothing left', []],
    ['only the connector left', [{ kind: 'connector', version: null, size: null, commands: [] }]],
    ['everything left', fromNothing.steps],
  ])('offers Remove on both cards with %s to set up, and says whose sign-in the chats use', async (_, steps) => {
    const plan: SetupPlan = { ...signInOnly, steps, facts: { ...signInOnly.facts, signIn: 'terminal' } };
    for (const card of ['removable', 'removeOnly'] as const) {
      const { deps } = fakeComputer(plan);
      const shown = render(
        <IntlProvider locale="en" messages={en}>
          <AgentSetupCard runtimeId="claude-acp" {...{ [card]: true }} deps={deps} />
        </IntlProvider>,
      );
      await settle();
      expect(screen.getByTestId('agent-setup-remove')).toBeInTheDocument();
      expect(screen.getByTestId('agent-setup-copied-sign-in')).toHaveTextContent(en.agentSetup.signIn.copied);
      shown.unmount();
    }
  });

  it('draws nothing for a ready agent Atlas holds nothing of', async () => {
    const { deps } = fakeComputer({ ...signInOnly, steps: [], facts: { program: true, runtime: true, signIn: 'app', atlasInstalled: false } });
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
  expect(words.agentSetup.sheet.leaves).toContain('Anthropic');
});
