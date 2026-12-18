import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, describe, expect, it, vi } from 'vitest';

const bridge = vi.hoisted(() => ({
  sent: [] as Array<Record<string, unknown>>,
  listener: null as ((line: string) => void) | null,
}));

/** The folder's project lines as the manifest reports them; a spec moves them as an agent would. */
const vault = vi.hoisted(() => ({ uncovered: null as number | null, unreadable: false }));

vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({
  prepareAcpAdapter: async () => 'ready',
  startAcpSession: async () => 'acp-1-999',
  sendAcpLine: async (_id: string, line: string) => {
    bridge.sent.push(JSON.parse(line));
  },
  stopAcpSession: async () => {},
  acpPermissionVerdict: async () => 'ask',
  listenToAcpSession: async (_id: string, handlers: { onMessage?: (line: string) => void }) => {
    bridge.listener = handlers.onMessage ?? null;
    return () => {
      bridge.listener = null;
    };
  },
}));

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

import { writeAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import { workRuns } from '@/features/work-run';

import { folderHolder, keptPanels } from '../model/kept-panels';
import { AcpChatPanel } from './AcpChatPanel';
import { AcpChatPanelKeeper } from './AcpChatPanelKeeper';

const FOLDER = '/vault';

const sentOf = (method: string) => bridge.sent.filter((message) => message.method === method);

function replyTo(method: string, result: unknown) {
  const call = [...bridge.sent].reverse().find((message) => message.method === method);
  bridge.listener?.(JSON.stringify({ jsonrpc: '2.0', id: call?.id, result }));
}

/** Answers the newest `initialize` and `session/new` the panel sent, as an agent starting up. */
async function agentStarts(count: number) {
  await waitFor(() => expect(sentOf('initialize')).toHaveLength(count));
  replyTo('initialize', { protocolVersion: 1 });
  await waitFor(() => expect(sentOf('session/new')).toHaveLength(count));
  replyTo('session/new', { sessionId: `s-${count}` });
  await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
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
  vault.uncovered = null;
  vault.unreadable = false;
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

  it('stops with the line lost, not finished, when the project note cannot be read at a request\'s end', async () => {
    // What the line last said one request could close: a note read as empty would call the run finished.
    vault.uncovered = 31;
    renderMapConversation();
    await agentStarts(1);
    fireEvent.click(await screen.findByTestId('mapping-run-action'));
    await agentStarts(2);
    await waitFor(() => expect(sentOf('session/prompt')).toHaveLength(1));
    vault.unreadable = true;
    replyTo('session/prompt', { stopReason: 'end_turn' });
    await waitFor(() => expect(screen.getByTestId('mapping-run-row')).toHaveAttribute('data-mapping-state', 'stopped'));
    expect(workRuns.read().runs.get(`mapping:${FOLDER}`)).toMatchObject({ run: { stopReason: 'lineLost' } });
  });

  it('ends the run when the person stops the connection its next request waits on', async () => {
    vault.uncovered = 96;
    renderMapConversation();
    await agentStarts(1);
    fireEvent.click(await screen.findByTestId('mapping-run-action'));
    await waitFor(() => expect(sentOf('initialize')).toHaveLength(2));
    fireEvent.click(await screen.findByTestId('acp-chat-stop-connecting'));
    await waitFor(() => expect(screen.getByTestId('mapping-run-row')).toHaveAttribute('data-mapping-state', 'stopped'));
    expect(workRuns.read().runs.get(`mapping:${FOLDER}`)).toMatchObject({ run: { stopReason: 'press' } });
    expect(keptPanels.read()[0]?.busy).toBe(false);
    expect(sentOf('session/prompt')).toHaveLength(0);
  });

  it('shows the row once a first build sent from a door writes the line, though that turn gets no next steps', async () => {
    const view = renderMapConversation({ openingRequest: { text: 'Build the first map of this code.', nonce: 1 } });
    await agentStarts(1);
    await waitFor(() => expect(sentOf('session/prompt')).toHaveLength(1));
    expect(screen.queryByTestId('mapping-run-row')).toBeNull();

    vault.uncovered = 96;
    replyTo('session/prompt', { stopReason: 'end_turn' });
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    view.rerender(
      <>
        <AcpChatPanelKeeper />
        <AcpChatPanel resumeLatest={false} keepKey={`map:${FOLDER}:claude-acp`} runtimeId="claude-acp" runtimeLabel="Claude Agent" vaultRoot={FOLDER} />
      </>,
    );
    expect(await screen.findByTestId('mapping-run-row')).toHaveAttribute('data-mapping-state', 'notStarted');
  });

  it.each([
    [false, 'approvalAuto'],
    [true, 'approvalLine'],
  ])('with Ask before every write %s, says the run\'s writes go through as %s, though the conversation on screen is in plan mode', async (ask, copy) => {
    // A run's requests open new conversations in the tool's opening mode, where the write rules answer.
    writeAskBeforeEveryWrite(ask);
    try {
      vault.uncovered = 96;
      renderMapConversation();
      await waitFor(() => expect(sentOf('initialize')).toHaveLength(1));
      replyTo('initialize', { protocolVersion: 1 });
      await waitFor(() => expect(sentOf('session/new')).toHaveLength(1));
      replyTo('session/new', { sessionId: 's-1', modes: { currentModeId: 'plan', availableModes: [{ id: 'default', name: 'Default' }, { id: 'plan', name: 'Plan' }] } });
      await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
      expect(await screen.findByTestId('mapping-run-approval')).toHaveTextContent(copy);
    } finally {
      window.localStorage.clear();
    }
  });

  it('keeps the row as the one next step: repairs to the map wait while code is left to map', async () => {
    vault.uncovered = 96;
    render(
      <>
        <AcpChatPanelKeeper />
        <AcpChatPanel
          resumeLatest={false}
          keepKey={`map:${FOLDER}:claude-acp`}
          runtimeId="claude-acp"
          runtimeLabel="Claude Agent"
          vaultRoot={FOLDER}
          suggestions={[
            { kind: 'readRules', params: { count: 27, total: 29, named: 0, slugs: '' } },
            { kind: 'check', params: { count: 85 } },
          ]}
        />
      </>,
    );
    await agentStarts(1);
    expect(await screen.findByTestId('mapping-run-row')).toBeInTheDocument();
    expect(screen.queryByTestId('acp-chat-suggestion-readRules')).toBeNull();
    expect(screen.queryByTestId('acp-chat-suggestion-check')).toBeNull();
  });

  it('sets the row on the empty conversation\'s stage, where nothing else asks to be pressed', async () => {
    vault.uncovered = 96;
    render(
      <>
        <AcpChatPanelKeeper />
        <AcpChatPanel resumeLatest={false} keepKey={`map:${FOLDER}:claude-acp`} runtimeId="claude-acp" runtimeLabel="Claude Agent" vaultRoot={FOLDER} />
      </>,
    );
    await agentStarts(1);
    const row = await screen.findByTestId('mapping-run-row');
    expect(screen.getByTestId('acp-chat-stage-next-step')).toContainElement(row);
  });

  it('offers no row outside the map conversation', async () => {
    vault.uncovered = 96;
    render(
      <>
        <AcpChatPanelKeeper />
        <AcpChatPanel resumeLatest={false} keepKey={`library:${FOLDER}:claude-acp`} runtimeId="claude-acp" runtimeLabel="Claude Agent" vaultRoot={FOLDER} />
      </>,
    );
    await agentStarts(1);
    expect(screen.queryByTestId('mapping-run-row')).toBeNull();
  });
});
