import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { KEYCHAIN_WAIT_MS } from '@/shared/lib/agent-chat/use-keychain-wait';

import ko from '../../../../messages/ko.json';
import type { AcpCheck } from '../model/acp-doctor';
import { useAgentDoctor } from './use-agent-doctor';

/** What the doctor shows before a download, and an install event that must outlive an older held one. */

const diagnoseAgent = vi.fn<(runtimeId: string) => Promise<AcpCheck[]>>();
const repairAgentCheck = vi.fn<(runtimeId: string, checkId: string, way?: string) => Promise<AcpCheck[]>>();
const resetAgentConnection = vi.fn<(runtimeId: string) => Promise<AcpCheck[]>>();
const agentInstallPlan = vi.fn<(runtimeId: string) => Promise<string | null>>();
const installAgentCli = vi.fn<(runtimeId: string) => Promise<AcpCheck[]>>();
const nodeInstallPlan = vi.fn<() => Promise<string | null>>();
const stopSignIn = vi.fn<() => Promise<void>>();
const installManagedNode = vi.fn<(runtimeId: string) => Promise<AcpCheck[]>>();
let emitProgress: ((progress: unknown) => void) | null = null;
const lastInstallProgress = vi.fn<(runtimeId: string) => Promise<unknown>>();

vi.mock('../model/acp-doctor', async () => {
  const actual = await vi.importActual<typeof import('../model/acp-doctor')>('../model/acp-doctor');
  return {
    ...actual,
    diagnoseAgent: (runtimeId: string) => diagnoseAgent(runtimeId),
    repairAgentCheck: (...asked: [string, string, string?]) => repairAgentCheck(...asked),
    resetAgentConnection: (runtimeId: string) => resetAgentConnection(runtimeId),
    agentInstallPlan: (runtimeId: string) => agentInstallPlan(runtimeId),
    installAgentCli: (runtimeId: string) => installAgentCli(runtimeId),
    stopSignIn: () => stopSignIn(),
    nodeInstallPlan: () => nodeInstallPlan(),
    installManagedNode: (runtimeId: string) => installManagedNode(runtimeId),
    lastInstallProgress: (runtimeId: string) => lastInstallProgress(runtimeId),
    listenInstallProgress: async (
      _runtimeId: string,
      onProgress: (progress: unknown) => void,
    ) => {
      emitProgress = onProgress;
      return () => {
        emitProgress = null;
      };
    },
  };
});

const onChanged = vi.fn();

function Harness({ runtimeId = 'claude-acp' }: { runtimeId?: string }) {
  const doctor = useAgentDoctor(runtimeId, onChanged);
  return (
    <IntlProvider locale="ko" messages={ko}>
      <div>
        {doctor.scanButton}
        <p data-testid="reset-note">{doctor.resetNote}</p>
        {doctor.result}
      </div>
    </IntlProvider>
  );
}

function renderHarness(runtimeId = 'claude-acp') {
  // `useTranslations` needs a provider around the component that calls it.
  return render(
    <IntlProvider locale="ko" messages={ko}>
      <Harness runtimeId={runtimeId} />
    </IntlProvider>,
  );
}

const ok = (id: string): AcpCheck => ({ id, state: 'ok', fixable: false, blocked: false });

beforeEach(() => {
  diagnoseAgent.mockReset();
  repairAgentCheck.mockReset();
  resetAgentConnection.mockReset();
  onChanged.mockReset();
  agentInstallPlan.mockReset();
  agentInstallPlan.mockResolvedValue(null);
  installAgentCli.mockReset();
  nodeInstallPlan.mockReset();
  nodeInstallPlan.mockResolvedValue(null);
  installManagedNode.mockReset();
  stopSignIn.mockReset();
  emitProgress = null;
  lastInstallProgress.mockReset();
  lastInstallProgress.mockResolvedValue(null);
});

describe('agent doctor screen', () => {
  it('shows the Node download URL and hash when Node is missing', async () => {
    diagnoseAgent.mockResolvedValue([
      { id: 'launcher', state: 'problem', fixable: false, blocked: false },
    ]);
    nodeInstallPlan.mockResolvedValue('https://nodejs.org/dist/v24.22.1/node-v24.22.1-darwin-arm64.tar.gz (89c682593d76)');
    renderHarness();

    fireEvent.click(screen.getByTestId('agent-doctor-scan'));
    await waitFor(() => expect(screen.getByTestId('agent-doctor-node-plan')).toBeVisible());

    const card = screen.getByTestId('agent-doctor-node-plan').textContent ?? '';
    expect(card).toContain('https://nodejs.org/dist/');
    expect(card).toContain('89c682593d76');
    expect(screen.getByTestId('agent-doctor-install-node')).toBeVisible();
  });
});

describe('signing in without a scan', () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <IntlProvider locale="ko" messages={ko}>{children}</IntlProvider>
  );
  const pressed = async () => {
    const { result } = renderHook(() => useAgentDoctor('claude-acp'), { wrapper });
    let worked: string | undefined;
    await act(async () => { worked = await result.current.signIn('console'); });
    return worked;
  };

  it('answers whether the folder is signed in now', async () => {
    repairAgentCheck.mockResolvedValueOnce([ok('login')]);
    expect(await pressed()).toBe('signedIn');
    repairAgentCheck.mockResolvedValueOnce([{ ...ok('login'), state: 'problem' }]);
    expect(await pressed()).toBe('notFinished');
    repairAgentCheck.mockRejectedValueOnce('repair-failed:sign-in');
    expect(await pressed()).toBe('notFinished');
    expect(repairAgentCheck).toHaveBeenCalledWith('claude-acp', 'login', 'console');
  });
});

describe.each([
  ['the program', 'cli', 'agent-doctor-install', () => installAgentCli, () => agentInstallPlan],
  ['Node.js', 'launcher', 'agent-doctor-install-node', () => installManagedNode, () => nodeInstallPlan],
] as const)('an install of %s that failed', (_, id, press, install, plan) => {
  it('says so once, with the program\'s own words behind Details only', async () => {
    const raw = 'install-failed:npm error code ENOTFOUND registry.npmjs.org';
    diagnoseAgent.mockResolvedValue([{ ...ok(id), state: 'problem' }]);
    plan().mockResolvedValue('npm install');
    install().mockRejectedValue(raw);
    const { container } = renderHarness('codex-acp');
    fireEvent.click(screen.getByTestId('agent-doctor-scan'));
    fireEvent.click(await screen.findByTestId(press));
    act(() => emitProgress?.({ runtimeId: 'codex-acp', job: id === 'cli' ? 'cli' : 'node', stage: 'failed', received: null, total: null, note: null, at: Date.now() }));
    expect(await screen.findByRole('alert')).toHaveTextContent(ko.acpChat.doctor.installFailed);
    expect(screen.queryByTestId('agent-doctor-progress')).toBeNull();
    expect(container).not.toHaveTextContent('ENOTFOUND');
    fireEvent.click(screen.getByRole('button', { name: ko.acpChat.trouble.details }));
    expect(screen.getByText(raw)).toBeInTheDocument();
  });
});

describe('a sign-in started from the check', () => {
  const signedOut: AcpCheck = { ...ok('login'), state: 'problem', fixable: true };

  it('asks how before anything opens, and passes the way on', async () => {
    diagnoseAgent.mockResolvedValue([signedOut]);
    repairAgentCheck.mockReturnValueOnce(new Promise(() => undefined));
    renderHarness();
    fireEvent.click(screen.getByTestId('agent-doctor-scan'));
    fireEvent.click(await screen.findByTestId('agent-doctor-fix-login'));
    expect(screen.getByTestId('agent-doctor-next-login-sign-in')).toHaveTextContent(ko.acpChat.doctor.signInHint);
    expect(repairAgentCheck).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('sign-in-way-sso'));
    expect(repairAgentCheck).toHaveBeenCalledExactlyOnceWith('claude-acp', 'login', 'sso');
  });

  it('can be cancelled, says at once that it ends, and calls the cancel no failure', async () => {
    diagnoseAgent.mockResolvedValue([signedOut]);
    let end!: () => void;
    repairAgentCheck.mockReturnValueOnce(new Promise((_, reject) => { end = () => reject(new Error('repair-failed:sign-in')); }));
    stopSignIn.mockResolvedValue(undefined);
    renderHarness();
    fireEvent.click(screen.getByTestId('agent-doctor-scan'));
    fireEvent.click(await screen.findByTestId('agent-doctor-fix-login'));
    fireEvent.click(screen.getByTestId('sign-in-way-plan'));
    const cancel = await screen.findByTestId('agent-doctor-cancel-sign-in');
    expect(cancel).toHaveTextContent(ko.agentSetup.signIn.stop);
    fireEvent.click(cancel);
    expect(cancel).toBeDisabled();
    expect(cancel).toHaveTextContent(ko.agentSetup.signIn.stopping);
    expect(screen.getByTestId('agent-doctor-fix-login').textContent).toBe(ko.acpChat.doctor.signIn);
    expect(screen.getByTestId('agent-doctor-fix-login')).toBeDisabled();
    expect(stopSignIn).toHaveBeenCalledOnce();
    await act(async () => end());
    expect(screen.queryByTestId('agent-doctor-cancel-sign-in')).toBeNull();
    expect(screen.queryByTestId('agent-doctor-failure')).toBeNull();
    expect(screen.getByTestId('agent-doctor-fix-login')).toBeEnabled();

    repairAgentCheck.mockRejectedValueOnce(new Error('repair-failed:sign-in'));
    fireEvent.click(screen.getByTestId('agent-doctor-fix-login'));
    fireEvent.click(screen.getByTestId('sign-in-way-plan'));
    expect(await screen.findByTestId('agent-doctor-failure')).toBeVisible();
  });

  it('can be cancelled again when the first cancel did not reach it', async () => {
    diagnoseAgent.mockResolvedValue([signedOut]);
    repairAgentCheck.mockReturnValueOnce(new Promise(() => undefined));
    stopSignIn.mockRejectedValueOnce('sign-in-still-running');
    renderHarness();
    fireEvent.click(screen.getByTestId('agent-doctor-scan'));
    fireEvent.click(await screen.findByTestId('agent-doctor-fix-login'));
    fireEvent.click(screen.getByTestId('sign-in-way-plan'));
    await act(async () => fireEvent.click(screen.getByTestId('agent-doctor-cancel-sign-in')));
    expect(screen.getByTestId('agent-doctor-cancel-sign-in')).toBeEnabled();
  });
});

/** The settings sheet unmounts when closed and `done` is a single event, so it is fetched on mount. */
describe('completion that survives unmount', () => {
  const done = {
    runtimeId: 'claude-acp',
    job: 'cli' as const,
    stage: 'done' as const,
    received: null,
    total: null,
    note: null,
    at: Date.now(),
  };

  it('keeps a subscription event that arrived before the held progress', async () => {
    diagnoseAgent.mockResolvedValue([ok('cli')]);
    // Rust holds an old completion while a new install is running.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the test controls when it resolves
    let release!: (value: any) => void;
    lastInstallProgress.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    renderHarness();
    await waitFor(() => expect(emitProgress).not.toBeNull());

    emitProgress?.({
      runtimeId: 'claude-acp',
      job: 'cli',
      stage: 'installing',
      received: null,
      total: null,
      note: 'reify',
      at: Date.now(),
    });
    await screen.findByTestId('agent-doctor-progress');

    await act(async () => release(done));
    expect(screen.getByTestId('agent-doctor-progress')).toHaveAttribute('data-stage', 'installing');
  });

  const words = ko.acpChat.doctor;
  const scanned = async (checks: AcpCheck[]) => {
    diagnoseAgent.mockResolvedValue(checks);
    renderHarness();
    fireEvent.click(screen.getByTestId('agent-doctor-scan'));
    return screen.findByTestId('agent-doctor-reset');
  };

  it.each<[unknown, boolean]>([
    [{ code: 'leftBehind', detail: 'x', chatsEnded: true }, false],
    [{ code: 'signInKept', by: 'file', detail: 'x', chatsEnded: true }, false],
    [{ code: 'failed', detail: 'x', chatsEnded: true }, false],
    [{ code: 'busy', folder: 'work/shop', chatsEnded: false }, true],
    [{ code: 'installing', runtimeId: 'codex-acp', chatsEnded: false }, true],
  ])('after a Reconnect that ended with %j, stands on the old check: %s', async (raw, stands) => {
    const reset = await scanned([{ ...ok('login'), detail: 'app' }]);
    resetAgentConnection.mockRejectedValue(raw);
    fireEvent.click(reset);
    await screen.findByTestId('agent-doctor-failure');
    expect(screen.getByTestId('reset-note')).toHaveTextContent(stands ? words.resetNote : words.resetNoteChats);
    expect(screen.getByTestId('agent-doctor-reset'), 'the sentence asks for it again').toBeEnabled();
  });

  it('says before the press what Reconnect ends, the sign-in only where it was made in Atlas', async () => {
    await scanned([{ ...ok('login'), detail: 'app' }]);
    expect(screen.getByTestId('reset-note')).toHaveTextContent(words.resetNote);
    cleanup();
    await scanned([ok('login')]);
    expect(screen.getByTestId('reset-note')).toHaveTextContent(words.resetNoteChats);
  });

  it.each<[unknown, string]>([
    [{ code: 'busy', folder: 'work/shop', chatsEnded: false }, words.resetBusy.replace('{agent}', 'Claude Code').replace('{folder}', 'work/shop')],
    [{ code: 'installing', runtimeId: 'codex-acp', chatsEnded: false }, words.resetInstalling.replace('{agent}', 'Codex')],
    [{ code: 'chatStillRunning', detail: 'x', chatsEnded: true }, words.resetFailedChat],
    [{ code: 'signInKept', by: 'keychain', detail: 'x', chatsEnded: true }, words.resetFailedKeychain],
    [{ code: 'leftBehind', detail: 'x', chatsEnded: true }, words.resetFailed],
  ])('words a Reconnect that stopped at %j and has the lists ask again', async (raw, sentence) => {
    const press = await scanned([ok('login')]);
    resetAgentConnection.mockRejectedValue(raw);
    fireEvent.click(press);
    expect(await screen.findByTestId('agent-doctor-failure')).toHaveTextContent(sentence);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('says a long Reconnect may wait for the keychain, on a Mac', async () => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    const press = await scanned([ok('login')]);
    resetAgentConnection.mockReturnValue(new Promise(() => undefined));
    vi.useFakeTimers();
    fireEvent.click(press);
    expect(screen.queryByTestId('agent-doctor-reset-waiting')).toBeNull();
    act(() => void vi.advanceTimersByTime(KEYCHAIN_WAIT_MS + 1));
    expect(screen.getByTestId('agent-doctor-reset-waiting')).toHaveTextContent(ko.agentSetup.remove.waitingKeychain);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
});
