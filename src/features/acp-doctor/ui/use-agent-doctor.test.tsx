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
const repairAgentCheck = vi.fn<(runtimeId: string, checkId: string) => Promise<AcpCheck[]>>();
const resetAgentConnection = vi.fn<(runtimeId: string) => Promise<AcpCheck[]>>();
const agentInstallPlan = vi.fn<(runtimeId: string) => Promise<string | null>>();
const installAgentCli = vi.fn<(runtimeId: string) => Promise<AcpCheck[]>>();
const nodeInstallPlan = vi.fn<() => Promise<string | null>>();
const installManagedNode = vi.fn<(runtimeId: string) => Promise<AcpCheck[]>>();
let emitProgress: ((progress: unknown) => void) | null = null;
const lastInstallProgress = vi.fn<(runtimeId: string) => Promise<unknown>>();

vi.mock('../model/acp-doctor', async () => {
  const actual = await vi.importActual<typeof import('../model/acp-doctor')>('../model/acp-doctor');
  return {
    ...actual,
    diagnoseAgent: (runtimeId: string) => diagnoseAgent(runtimeId),
    repairAgentCheck: (runtimeId: string, checkId: string) => repairAgentCheck(runtimeId, checkId),
    resetAgentConnection: (runtimeId: string) => resetAgentConnection(runtimeId),
    agentInstallPlan: (runtimeId: string) => agentInstallPlan(runtimeId),
    installAgentCli: (runtimeId: string) => installAgentCli(runtimeId),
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
    let worked: boolean | undefined;
    await act(async () => { worked = await result.current.signIn(); });
    return worked;
  };

  it('answers whether the folder is signed in now', async () => {
    repairAgentCheck.mockResolvedValueOnce([ok('login')]);
    expect(await pressed()).toBe(true);
    repairAgentCheck.mockResolvedValueOnce([{ ...ok('login'), state: 'problem' }]);
    expect(await pressed()).toBe(false);
    repairAgentCheck.mockRejectedValueOnce('repair-failed:sign-in');
    expect(await pressed()).toBe(false);
    expect(repairAgentCheck).toHaveBeenCalledWith('claude-acp', 'login');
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

    release(done);
    await waitFor(() =>
      expect(screen.getByTestId('agent-doctor-progress')).toHaveAttribute(
        'data-stage',
        'installing',
      ),
    );
  });

  const words = ko.acpChat.doctor;
  const scanned = async (checks: AcpCheck[]) => {
    diagnoseAgent.mockResolvedValue(checks);
    renderHarness();
    fireEvent.click(screen.getByTestId('agent-doctor-scan'));
    return screen.findByTestId('agent-doctor-reset');
  };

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
