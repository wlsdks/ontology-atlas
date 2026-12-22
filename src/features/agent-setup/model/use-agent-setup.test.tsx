import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { onAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';

import en from '../../../../messages/en.json';
import ko from '../../../../messages/ko.json';
import { AgentSetupCard } from '../ui/AgentSetupCard';
import type { SetupPlan } from './agent-setup';
import { SIGN_IN_POLL_MS, useAgentSetup, type AgentSetupDeps } from './use-agent-setup';

const signInOnly: SetupPlan = {
  runtimeId: 'claude-acp',
  facts: { program: true, runtime: true, signedIn: false, atlasInstalled: true },
  steps: [{ kind: 'sign-in', version: null, size: null, commands: ['claude auth login --claudeai'] }],
  downloadBytes: 0,
  diskBytes: 0,
  running: false,
};

const fromNothing: SetupPlan = {
  ...signInOnly,
  facts: { program: false, runtime: false, signedIn: false, atlasInstalled: false },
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
    const { deps } = fakeComputer({ ...signInOnly, steps: [], facts: { ...signInOnly.facts, signedIn: true } });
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

  it('keeps what Remove could not delete on screen, in Rust\'s words', async () => {
    const { deps } = fakeComputer(signInOnly);
    vi.mocked(deps.remove).mockRejectedValueOnce('running');
    const { result } = renderHook(() => useAgentSetup('claude-acp', { deps }));
    await settle();
    act(() => result.current.remove());
    await settle();
    await settle();
    expect(result.current.removeError).toBe('running');
    expect(result.current.phase.kind).toBe('signIn');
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

  it('says what a failed Remove left, never the operating system\'s words', async () => {
    const raw = 'remove-failed:Permission denied (os error 13)';
    const { deps } = fakeComputer(signInOnly);
    vi.mocked(deps.remove).mockRejectedValueOnce(raw);
    const { container } = showCard(deps, LANGUAGES[0]);
    await settle();
    fireEvent.click(screen.getByTestId('agent-setup-remove'));
    await settle();
    await settle();
    expect(screen.getByTestId('agent-setup-remove-error')).toHaveTextContent(en.agentSetup.remove.failed);
    expect(container).not.toHaveTextContent('Permission denied');
    fireEvent.click(screen.getByRole('button', { name: en.acpChat.trouble.details }));
    expect(screen.getByText(raw)).toBeInTheDocument();
  });
});
