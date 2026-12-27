import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({
  sent: [] as Array<Record<string, unknown>>,
  listener: null as ((line: string) => void) | null,
  mayHaveHand: [] as Array<boolean | undefined>,
  handTurns: [] as unknown[],
}));

/** The folder's project lines as the manifest reports them; a spec moves them as an agent would. */
const vault = vi.hoisted(() => ({ uncovered: null as number | null, unreadable: false }));

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
vi.mock('@/shared/lib/agent-chat/tauri-acp-session', () => ({
  prepareAcpAdapter: async () => 'ready',
  startAcpSession: async (_runtimeId: string, _cwd: string, options: { mayHaveHand?: boolean }) => {
    bridge.mayHaveHand.push(options.mayHaveHand);
    return 'acp-1-999';
  },
  sendAcpLine: async (_id: string, line: string, handTurn?: unknown) => {
    const message = JSON.parse(line) as Record<string, unknown>;
    bridge.sent.push(message);
    if (message.method === 'session/prompt') bridge.handTurns.push(handTurn ?? null);
  },
  stopAcpSession: async () => {},
  listenToAcpSession: async (_id: string, handlers: { onMessage?: (line: string) => void }) => {
    bridge.listener = handlers.onMessage ?? null;
    return () => {
      bridge.listener = null;
    };
  },
}));

vi.mock('@tauri-apps/api/core', async (original) => {
  const { invokeOf } = await import('@/tests/helpers/fake-operations');
  const { writeRuleFakes } = await import('@/tests/helpers/write-rule-stand-in');
  return { ...await original<typeof import('@tauri-apps/api/core')>(), invoke: invokeOf(writeRuleFakes) };
});

vi.mock('use-intl', () => {
  const t = (key: string, values?: Record<string, unknown>) => (values ? `${key}:${JSON.stringify(values)}` : key);
  return { useLocale: () => 'en', useTranslations: () => Object.assign(t, { rich: t }) };
});

const notMappedAreas = () => (vault.uncovered === null ? null : { remaining: 3, total: 9, abilitiesUncovered: vault.uncovered, abilitiesTotal: 120 });

/** The project note's line as the agent leaves it on disk, read at each request's end. */
vi.mock('@/shared/lib/open-vault/tauri-open-vault-validation', () => ({
  askValidation: async (_at: unknown, { slugs }: { slugs: string[] }) => ({
    type: 'notMapped',
    notes: slugs.map((slug) => ({ slug, read: !vault.unreadable, areas: vault.unreadable ? null : notMappedAreas() })),
  }),
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-map-analysis-record', async (original) => ({
  ...(await original<typeof import('@/shared/lib/vault-folder/native-vault/tauri-map-analysis-record')>()),
  widestMappedShare: (await import('@/tests/helpers/mapped-share-program')).askWidestMappedShare,
}));

const ASK = (ask: (at: unknown) => Promise<unknown>) => ask({ openId: 1, revision: 1 });
const GRANTED = { root: { rootPath: '/vault' }, fileHandles: new Map() };

vi.mock('@/entities/vault-session', async (original) => {
  const readVault = () => ({
    manifest: {
      docs: [{
        slug: 'project',
        path: 'project.md',
        frontmatter: { kind: 'project' },
        ...(vault.uncovered === null ? {} : { notMappedAreas: notMappedAreas()! }),
      }],
    },
  });
  return {
    ...(await original<typeof import('@/entities/vault-session')>()),
    useGrantedVaultFiles: () => GRANTED,
    useAskOpenFolder: () => ASK,
    heldFolderOf: () => ({ identity: { openId: 1, revision: 1 } }),
    useOpenFolderManifest: () => readVault().manifest,
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
  };
});

import { workRuns } from '@/features/work-run';

import { writeAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import { writeRule } from '@/tests/helpers/write-rule-stand-in';

import { folderHolder } from '@/shared/lib/agent-chat/folder-holds';

import { keptPanels } from '../model/kept-panels';
import { AcpChatPanel } from './AcpChatPanel';
import { AcpChatPanelKeeper } from './AcpChatPanelKeeper';

const FOLDER = '/vault';

const sentOf = (method: string) => bridge.sent.filter((message) => message.method === method);

function replyTo(method: string, result: unknown) {
  const call = [...bridge.sent].reverse().find((message) => message.method === method);
  bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: call?.id, result }));
}

/** Answers the newest `initialize` and `session/new` the panel sent, as an agent starting up. */
async function agentStarts(count: number, becomes: 'ready' | 'thinking' = 'ready') {
  await waitFor(() => expect(sentOf('initialize')).toHaveLength(count));
  replyTo('initialize', { protocolVersion: 1 });
  await waitFor(() => expect(sentOf('session/new')).toHaveLength(count));
  replyTo('session/new', { sessionId: `s-${count}` });
  await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', becomes));
}

function renderMapConversation(props: { openingRequest?: { text: string; nonce: number } } = {}) {
  return render(
    <>
      <AcpChatPanelKeeper />
      <AcpChatPanel
        resumeLatest={false}
        keepKey={`map:${FOLDER}:claude-acp`}
        runtimeId="claude-acp"
        runtimeLabel="Claude Agent"
        vaultRoot={FOLDER}
        {...props}
      />
    </>,
  );
}

afterEach(() => {
  cleanup();
  act(() => workRuns.reset());
  keptPanels.reset();
  window.localStorage.clear();
  bridge.sent = [];
  bridge.listener = null;
  bridge.mayHaveHand = [];
  bridge.handTurns = [];
  vault.uncovered = null;
  vault.unreadable = false;
  writeRule.reset();
});

describe('which requests may use the apps of the person', () => {
  it("lets the person's own request, and none of a mapping run", async () => {
    vault.uncovered = 96;
    renderMapConversation({ openingRequest: { text: 'Open the calendar.', nonce: 1 } });
    await agentStarts(1, 'thinking');
    await waitFor(() => expect(bridge.handTurns).toEqual([{ limit: 'follows', by: 'person' }]));
    replyTo('session/prompt', { stopReason: 'end_turn' });
    fireEvent.click(await screen.findByTestId('mapping-run-action'));
    await agentStarts(2, 'thinking');
    await waitFor(() => expect(bridge.handTurns).toHaveLength(2));
    expect(bridge.handTurns[1]).toBeNull();
    act(() => workRuns.stopRun(`mapping:${FOLDER}`));
  });

  it.each([
    ['a repair', { fixId: 'fix-1' }],
    ['a job being taught', { job: 'jobs/refund' }],
  ])('starts the agent of %s without them', async (_name, props) => {
    render(<AcpChatPanel resumeLatest={false} runtimeId="claude-acp" runtimeLabel="Claude Agent" vaultRoot={FOLDER} {...props} />);
    await waitFor(() => expect(sentOf('initialize')).toHaveLength(1));
    expect(bridge.mayHaveHand).toEqual([false]);
  });
});

describe('the map conversation maps the rest of the code from one press', () => {
  it('stays busy and holds the folder between requests, so a parked panel is kept and another dock waits', async () => {
    vault.uncovered = 96;
    renderMapConversation();
    await agentStarts(1);
    fireEvent.click(await screen.findByTestId('mapping-run-action'));
    await agentStarts(2);
    await waitFor(() => expect(sentOf('session/prompt')).toHaveLength(1));
    expect(JSON.stringify(sentOf('session/prompt')[0])).toContain('suggest.mapArea.prompt');
    // The agent receives the whole request; the conversation shows one line of it.
    const requests = () => [...document.querySelectorAll('[data-acp-entry="user"]')].map((entry) => entry.textContent);
    await waitFor(() => expect(requests()).toEqual(['suggest.mapArea.line:{"part":1}']));
    // What was sent stays inspectable, as every request the app writes is: in a dialog, opened when asked for.
    expect(screen.queryByText(/suggest\.mapArea\.prompt/)).toBeNull();
    fireEvent.click(screen.getByTestId('acp-chat-request-full'));
    expect(within(await screen.findByTestId('acp-chat-request-dialog')).getByText(/suggest\.mapArea\.prompt/)).toBeInTheDocument();

    vault.uncovered = 72;
    replyTo('session/prompt', { stopReason: 'end_turn' });
    await waitFor(() => expect(sentOf('initialize')).toHaveLength(3));
    // Between requests no turn runs, yet the panel reports itself busy and holding the folder.
    expect(keptPanels.read()[0]).toMatchObject({ key: `map:${FOLDER}:claude-acp`, busy: true, outlives: true, readOnly: false });
    expect(folderHolder(`library:${FOLDER}:claude-acp`, FOLDER)).not.toBeNull();

    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(sentOf('session/new')).toHaveLength(3));
    replyTo('session/new', { sessionId: 's-3' });
    await waitFor(() => expect(sentOf('session/prompt')).toHaveLength(2));
    expect(JSON.stringify(sentOf('session/prompt')[1])).toContain('\\"mapped\\":48');

    act(() => workRuns.stopRun(`mapping:${FOLDER}`));
    await waitFor(() => expect(sentOf('session/cancel')).toHaveLength(1));
    replyTo('session/prompt', { stopReason: 'cancelled' });
    await waitFor(() => expect(screen.getByTestId('mapping-run-row')).toHaveAttribute('data-mapping-state', 'stopped'));
    expect(keptPanels.read()[0]?.busy).toBe(false);
    expect(folderHolder(`library:${FOLDER}:claude-acp`, FOLDER)).toBeNull();
  });

  it('runs on while every write asks, also where its agent must begin anew first', async () => {
    writeAskBeforeEveryWrite(true);
    vault.uncovered = 96;
    renderMapConversation();
    await agentStarts(1);
    fireEvent.click(await screen.findByTestId('mapping-run-action'));
    await waitFor(() => expect(sentOf('session/new')).toHaveLength(1));
    writeRule.keptAllow = 'goes-unasked';
    await agentStarts(2);
    await waitFor(() => expect(sentOf('initialize')).toHaveLength(3));
    writeRule.keptAllow = 'none';
    await agentStarts(3, 'thinking');
    await waitFor(() => expect(sentOf('session/prompt')).toHaveLength(1));
    expect(keptPanels.read()[0]?.busy).toBe(true);
    vault.uncovered = 72;
    replyTo('session/prompt', { stopReason: 'end_turn' });
    await agentStarts(4, 'thinking');
    await waitFor(() => expect(sentOf('session/prompt')).toHaveLength(2));
    act(() => workRuns.stopRun(`mapping:${FOLDER}`));
  });

  it('sends nothing more once it is stopped while its agent begins anew', async () => {
    writeAskBeforeEveryWrite(true);
    vault.uncovered = 96;
    renderMapConversation();
    await agentStarts(1);
    fireEvent.click(await screen.findByTestId('mapping-run-action'));
    await waitFor(() => expect(sentOf('session/new')).toHaveLength(1));
    writeRule.keptAllow = 'goes-unasked';
    await agentStarts(2);
    await waitFor(() => expect(sentOf('initialize')).toHaveLength(3));
    writeRule.keptAllow = 'none';
    act(() => workRuns.stopRun(`mapping:${FOLDER}`));
    await waitFor(() => expect(screen.getByTestId('mapping-run-row')).toHaveAttribute('data-mapping-state', 'stopped'));
    await agentStarts(3);
    await act(async () => {});
    expect(sentOf('session/prompt')).toEqual([]);
    expect(document.querySelectorAll('[data-acp-entry="user"]')).toHaveLength(0);
    expect(keptPanels.read()[0]?.busy).toBe(false);
  });

  it('gives its place to a permission card, and stands again once the card is answered', async () => {
    vault.uncovered = 96;
    renderMapConversation();
    await agentStarts(1);
    expect(await screen.findByTestId('mapping-run-row')).toBeInTheDocument();

    act(() => bridge.listener?.(JSON.stringify({
      jsonrpc: '2.0',
      id: 41,
      method: 'session/request_permission',
      params: {
        sessionId: 's-1',
        toolCall: { toolCallId: 'run-1', kind: 'execute', title: 'rm -rf build', rawInput: { command: 'rm -rf build' } },
        options: [
          { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'no', name: 'Reject', kind: 'reject_once' },
        ],
      },
    })));
    const reject = await screen.findByTestId('acp-permission-reject');
    expect(screen.queryByTestId('mapping-run-row')).toBeNull();
    fireEvent.click(reject);
    expect(await screen.findByTestId('mapping-run-row')).toBeInTheDocument();
  });
});
