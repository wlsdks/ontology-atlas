// What the panel holds: closing = stopping · the scope sheet comes first · the reflow contract.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { createChatDraftStore } from '@/shared/lib/agent-chat/chat-drafts';
import { EMPTY_BOX } from '@/shared/lib/agent-chat/message-box';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import messages from '../../../../messages/ko.json';

// The installed app's tool bridge: no held write is applied here.
vi.mock('@/shared/lib/llm-connection/tauri-vault-agent-tools', () => ({
  applyHeldWrite: vi.fn(async () => null),
  closeVaultAgentTools: vi.fn(async () => undefined),
}));
const at = vi.hoisted(() => ({ isInTerminal: false }));
vi.mock('@/shared/config/agent/claude-in-terminal', () => ({ get IS_CLAUDE_IN_TERMINAL() { return at.isInTerminal; } }));
const secrets = vi.hoisted(() => ({ stored: true, listeners: new Set<() => void>() }));

// The app's turn: nothing runs unless a test plays one.
vi.mock('@/shared/lib/llm-connection/tauri-agent-turn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/llm-connection/tauri-agent-turn')>()),
  runAgentTurn: vi.fn(async () => null),
}));

vi.mock('@/shared/lib/llm-connection/tauri-secrets', () => ({
  LOCAL_PROVIDER: 'local',
  LOCAL_DEFAULT_BASE_URL: 'http://localhost:11434',
  SECRET_PROVIDERS: ['anthropic', 'openai', 'gemini'],
  SECRET_PROVIDER_HOSTS: {
    anthropic: 'api.anthropic.com',
    openai: 'api.openai.com',
    gemini: 'generativelanguage.googleapis.com',
  },
  secretStatus: vi.fn(async (provider: string) => ({
    provider,
    stored: secrets.stored && provider === 'anthropic',
    last4: 'abcd',
  })),
  // The same contract as the real broadcast — a successful register or delete makes listeners re-query.
  subscribeSecretChange: (handler: () => void) => {
    secrets.listeners.add(handler);
    return () => secrets.listeners.delete(handler);
  },
}));

/** Imitate the moment a key is saved in the settings sheet. */
function emitSecretChange() {
  for (const listener of secrets.listeners) listener();
}

/**
 * The first words' raw material — the same gaps the "To-do" queue reads.
 * The test has to set the folder state directly to measure the three cases (empty
 * folder, folder with a queue, node selected).
 */
const conceptGaps = vi.hoisted(() => ({
  gaps: { documents: new Set<string>(), definition: new Set<string>(), domain: new Set<string>() },
}));

vi.mock('@/features/vault-ontology', () => ({
  useVaultConceptGaps: () => conceptGaps.gaps,
}));

/** git history — the basis for continuity across sessions. The default is "not a git folder". */
const gitBridge = vi.hoisted(() => ({ commits: [] as unknown[] }));
vi.mock('@/shared/lib/git/tauri-git', () => ({
  gitHistory: vi.fn(async () => gitBridge.commits),
}));

vi.mock('@/entities/vault-session/model/vault-provider/LocalVaultProvider', async (importOriginal) => {
  const readVault = () => ({
    fileHandles: new Map(),
    createDoc: vi.fn(),
    saveDoc: vi.fn(),
    refresh: vi.fn(),
  });
  return {
    ...(await importOriginal<typeof import('@/entities/vault-session/model/vault-provider/LocalVaultProvider')>()),
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
  };
});

/** What detection finds on this computer. */
const detection = vi.hoisted(() => ({ list: null as { id: string; state: string }[] | null }));
vi.mock('@/shared/lib/agent-chat/tauri-acp', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/agent-chat/tauri-acp')>()),
  detectAcpRuntimes: async () => detection.list,
}));

/** Where the panel's doors navigated — the no-key door goes to the Agents models tab. */
const navigation = vi.hoisted(() => ({ pushed: [] as string[] }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ push: (href: string) => navigation.pushed.push(href) }) };
});

/** The installed app's command channel: off unless a test stands in the app. */
const native = vi.hoisted(() => ({ on: false, setupPlan: null as unknown, calls: [] as string[] }));
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({
  nativeInvoke: () => (native.on ? vi.fn(async (command: string) => {
    native.calls.push(command);
    return command === 'acp_setup_plan' ? native.setupPlan : null;
  }) : null),
}));

/** The maps whose code the app's server reads, each with the project the person opened. */
const codeReach = vi.hoisted(() => ({ connected: new Map<string, string>(), otherwise: 'none', finalizedAt: null as string | null }));
vi.mock('@/shared/lib/open-vault/tauri-open-vault-tree-facts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/open-vault/tauri-open-vault-tree-facts')>()),
  readCodeReach: async (vaultPath: string) => {
    const projectRoot = codeReach.connected.get(vaultPath) ?? null;
    return { projectRoot, code: projectRoot ? 'connected' : codeReach.otherwise, finalizedAt: codeReach.finalizedAt };
  },
}));

/** Rust's plan for a Mac with neither Node.js nor Claude Code. */
const FROM_NOTHING = {
  runtimeId: 'claude-acp',
  facts: { program: false, runtime: 'missing', signIn: 'signed-out', atlasInstalled: false, removes: { program: false, node: false, signIn: 'none' }, pastChats: false },
  steps: [
    { kind: 'node', version: 'v24.22.1', size: { download: 53_062_778, disk: 209_072_128 }, commands: ['download https://nodejs.org/dist/v24.22.1/node-v24.22.1-darwin-arm64.tar.gz /app/runtimes/node/node.tar.gz'] },
    { kind: 'cli', version: '2.1.237', size: { download: 90_236_363, disk: 317_283_538 }, commands: ['/app/npm install --prefix /app/managed-node --global @anthropic-ai/claude-code@2.1.237'] },
    { kind: 'sign-in', version: null, size: null, commands: ['CLAUDE_CONFIG_DIR=/app/agent-config/claude-acp /app/claude auth login --claudeai'] },
  ],
  downloadBytes: 143_299_141,
  diskBytes: 669_655_007,
  running: false,
  signingIn: false,
  lastFailure: null,
};

/** Whether the folder's audit log exists yet; a fresh folder has none. */
const logFile = vi.hoisted(() => ({ exists: true }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-files')>()),
  tauriVaultFileExists: async () => logFile.exists,
}));

import { applyHeldWrite } from '@/shared/lib/llm-connection/tauri-vault-agent-tools';
import { runAgentTurn } from '@/shared/lib/llm-connection/tauri-agent-turn';
import { conversations } from '../model/conversation-store';
import { AGENTS_PAGE_SELECTION_KEY } from '@/shared/lib/agent-chat/agents-page-selection';
import { folderHolds } from '@/shared/lib/agent-chat/folder-holds';
import { onAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { readArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { useDirectConnections } from '@/shared/lib/llm-connection/use-direct-connections';
import { VaultAgentPanel } from './VaultAgentPanel';

type PanelProps = Parameters<typeof VaultAgentPanel>[0];

/** The page's part: what this computer has set up answers, the first in default order. */
function PanelOnThisComputer(props: Omit<PanelProps, 'provider' | 'localEndpoint'> & Partial<Pick<PanelProps, 'provider' | 'localEndpoint'>>) {
  const direct = useDirectConnections();
  return (
    <VaultAgentPanel
      {...props}
      provider={props.provider === undefined ? (direct.providers?.[0] ?? null) : props.provider}
      localEndpoint={props.localEndpoint === undefined ? direct.localEndpoint : props.localEndpoint}
    />
  );
}

beforeEach(() => {
  navigation.pushed.length = 0;
  detection.list = null;
  native.on = false;
  native.setupPlan = null;
  native.calls.length = 0;
  logFile.exists = true;
  codeReach.finalizedAt = null;
});

let draftStore = createChatDraftStore(null);
beforeEach(() => {
  draftStore = createChatDraftStore(null);
});

function renderPanel(overrides: Partial<PanelProps> = {}) {
  return render(panelElement(overrides));
}

function panelElement(overrides: Partial<PanelProps> = {}) {
  return (
    <IntlProvider locale="ko" messages={messages}>
      <PanelOnThisComputer
        open
        onClose={vi.fn()}
        vaultPath="/vault"
        insight={null}
        manifest={{ docs: [] } as never}
        screenContext={{
          focusedSlug: 'capabilities/payment',
          focusedTitle: '결제 처리',
          focusedKind: 'capability',
          lenses: [],
          projectTitle: null,
          visibleNodeCount: 12,
        }}
        onFocusNode={vi.fn()}
        draftStore={draftStore}
        {...overrides}
      />
    </IntlProvider>
  );
}

const payNode = {
  id: 'capability:payment',
  kind: 'capability',
  title: '결제 처리',
  evidenceIds: ['capabilities/payment'],
  hasOwnDocument: true,
  agentSlug: 'capabilities/payment',
  ref: null,
} as never;

const refundNode = {
  id: 'capability:refund',
  kind: 'capability',
  title: '환불',
  evidenceIds: ['capabilities/refund'],
  hasOwnDocument: true,
  agentSlug: 'capabilities/refund',
  ref: null,
} as never;

/** Payment Processing has no meaning and Refund has no domain: the two concepts in the queue. */
function loadQueueFolder() {
  conceptGaps.gaps = {
    documents: new Set(['capabilities/payment', 'capabilities/refund']),
    definition: new Set(['capabilities/payment']),
    domain: new Set(['capabilities/refund']),
  };
}

describe('VaultAgentPanel', () => {
  beforeEach(() => {
    conversations.reset();
    conceptGaps.gaps = { documents: new Set(), definition: new Set(), domain: new Set() };
    gitBridge.commits = [];
  });

  it('with no folder it first tells the user to open one', () => {
    renderPanel({ vaultPath: null });
    expect(screen.getByTestId('vault-agent-notice')).toBeInTheDocument();
    expect(screen.queryByTestId('vault-agent-input')).not.toBeInTheDocument();
  });

  it('says the first words while nobody answers, and shows who could once the person goes in', () => {
    const enter = vi.fn();
    const words = { title: '모루가 이 폴더를 읽고 답하거나 고쳐요', more: null, questions: ['이 폴더에 무엇이 들어 있는지 알려 줘'] };
    const panel = (hasEntered: boolean) => panelElement({ provider: null, takesFocusOnOpen: false, folderTalk: { words, enter, hasEntered, isLooking: false } });
    const { rerender } = render(panel(false));
    expect(screen.queryByTestId('agent-setup-card')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '폴더 대화' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: words.questions[0]! }));
    expect(screen.getByTestId('vault-agent-input')).toHaveValue(words.questions[0]);
    expect(enter).toHaveBeenCalled();
    rerender(panel(true));
    expect(screen.queryByTestId('talk-first-words')).not.toBeInTheDocument();
  });

  it('when only the path is restored and there is no manifest, it does not open a hidden folder agent on the sample map', async () => {
    renderPanel({
      vaultPath: '/restored-but-unreadable-vault',
      manifest: null,
      insight: { nodes: [payNode], edges: [] } as never,
    });
    await waitFor(() =>
      expect(
        screen.getByTestId('vault-agent-panel').querySelector('[data-agent-panel-stage]'),
      ).toHaveAttribute('data-agent-panel-stage', 'no-folder'),
    );
    expect(screen.getByTestId('vault-agent-notice')).toBeInTheDocument();
    expect(screen.queryByTestId('agent-scope-sheet')).not.toBeInTheDocument();
    expect(screen.queryByTestId('vault-agent-input')).not.toBeInTheDocument();
    expect(screen.queryByTestId('agent-meta-handoff')).not.toBeInTheDocument();
  });

  it('before the first turn the scope sheet stands first and there is no input', async () => {
    // Before sending, it states once what goes where.
    renderPanel();
    expect(await screen.findByTestId('agent-scope-sheet')).toBeInTheDocument();
    expect(screen.getByTestId('agent-scope-audit-path')).toHaveTextContent(
      '.ontology-atlas/llm-audit.jsonl',
    );
    expect(screen.queryByTestId('vault-agent-input')).not.toBeInTheDocument();
  });

  it('offers Build from code only after the scope sheet is accepted, and pressing it sends only then', async () => {
    // Build from code sends the code's structure to the provider, so it must never stand in for Got it.
    native.on = true;
    vi.mocked(runAgentTurn).mockClear();
    codeReach.connected.set('/project/atlas', '/project');
    renderPanel({ vaultPath: '/project/atlas' });
    expect(await screen.findByTestId('agent-scope-sheet')).toBeInTheDocument();
    expect(screen.queryByTestId('construction-action')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('agent-scope-accept'));
    fireEvent.click(await screen.findByTestId('construction-action'));
    await waitFor(() => expect(runAgentTurn).toHaveBeenCalledTimes(1));
  });

  it('says that another conversation works in the folder, offers its Stop, and keeps what was typed for after it', async () => {
    vi.mocked(runAgentTurn).mockClear();
    renderPanel();
    fireEvent.click(await screen.findByTestId('agent-scope-accept'));
    const input = await screen.findByTestId('vault-agent-input');
    const stop = vi.fn();
    const hold = { key: 'library:/vault:claude', folder: '/vault', waiting: false, stop, yields: true };
    act(() => folderHolds.tell('kept-panels', [hold]));
    fireEvent.change(input, { target: { value: 'Tighten the payment note.' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByTestId('acp-folder-busy')).toHaveTextContent(messages.vaultAgentPanel.folderBusy);
    expect(input).toHaveValue('Tighten the payment note.');
    fireEvent.click(screen.getByTestId('acp-folder-busy-stop'));
    expect(stop).toHaveBeenCalledTimes(1);
    act(() => folderHolds.tell('kept-panels', [{ ...hold, waiting: true }]));
    expect(screen.getByTestId('acp-folder-busy')).toHaveTextContent(messages.vaultAgentPanel.folderWaiting);
    expect(runAgentTurn).not.toHaveBeenCalled();

    act(() => folderHolds.tell('kept-panels', []));
    expect(screen.queryByTestId('acp-folder-busy')).toBeNull();
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(runAgentTurn).toHaveBeenCalledTimes(1));
  });

  describe('a build that ended before the map was finished', () => {
    /** What the server's finalize leaves on disk, for the look after it. */
    const leavesItsTime = () => { codeReach.finalizedAt = '2999-01-01T00:00:00.000Z'; };
    /** Each turn's last call, in order: a finalize that went through, one left on a card, or none. */
    async function playing(...endings: ('finalized' | 'finalize held' | 'nothing')[]) {
      native.on = true;
      codeReach.connected.set('/project/atlas', '/project');
      const call = { name: 'finalize_project_meaning', args: { projectSlug: 'projects/p' } };
      vi.mocked(runAgentTurn).mockReset().mockImplementation(async (args) => {
        const ending = endings.shift();
        if (ending === 'finalized') {
          leavesItsTime();
          await args.onEvent({ seq: 1, kind: 'toolResult', callId: 'c1', ...call, target: 'projects/p', sentChars: 10, outcome: 'ok', summary: call.name, applied: true });
        }
        if (ending === 'finalize held') await args.onEvent({ seq: 1, kind: 'writeHeld', heldId: 'h1', callId: 'c1', ...call, shown: '{}', shownKind: 'arguments' });
        await args.onEvent({ seq: 2, kind: 'done' });
        return 'ended';
      });
      const view = renderPanel({ vaultPath: '/project/atlas' });
      fireEvent.click(await screen.findByTestId('agent-scope-accept'));
      fireEvent.click(await screen.findByTestId('construction-action'));
      await waitFor(() => expect(screen.getByTestId('agent-turn')).toHaveAttribute('data-turn-status', 'done'));
      return view;
    }
    const unfinished = () => screen.queryByTestId('agent-build-unfinished');

    it('offers the build again under the last turn, with what a press sends, and once more on return', async () => {
      const view = await playing('nothing', 'finalized');
      expect(await screen.findByTestId('agent-build-unfinished')).toHaveTextContent(messages.vaultAgentPanel.construction.unfinished);
      expect(screen.getByTestId('construction-action')).toHaveTextContent('24');

      view.unmount();
      renderPanel({ vaultPath: '/project/atlas' });
      expect(await screen.findByTestId('agent-turn')).toHaveAttribute('data-turn-status', 'done');
      expect(await screen.findByTestId('agent-build-unfinished')).toBeInTheDocument();

      fireEvent.click(await screen.findByTestId('construction-action'));
      await waitFor(() => expect(runAgentTurn).toHaveBeenCalledTimes(2));
      expect(vi.mocked(runAgentTurn).mock.calls[1]![0].turn).toMatchObject({ construction: true });
      await waitFor(() => expect(unfinished()).toBeNull());
      expect(screen.queryByTestId('construction-action')).toBeNull();
    });

    it('goes by the finalize on disk: one from before says nothing, another agent\'s ends it, and an undo of that one brings it back', async () => {
      codeReach.finalizedAt = '2020-01-01T00:00:00.000Z';
      await playing('nothing');
      const lookAgain = async (finalizedAt: string | null) => {
        codeReach.finalizedAt = finalizedAt;
        await act(async () => { lookAtGitAgain(); });
      };
      expect(await screen.findByTestId('agent-build-unfinished')).toBeInTheDocument();
      await lookAgain('2999-01-01T00:00:00.000Z');
      expect(unfinished()).toBeNull();
      expect(screen.queryByTestId('construction-action')).toBeNull();
      await lookAgain(null);
      expect(unfinished()).toBeInTheDocument();
    });

    it('waits while its writes are on a card, and is over once the finalize there was applied', async () => {
      vi.mocked(applyHeldWrite).mockImplementationOnce(async () => {
        leavesItsTime();
        return { isError: false, text: '{}' } as never;
      });
      await playing('finalize held');
      expect(unfinished()).toBeNull();
      fireEvent.click(await screen.findByTestId('agent-tool-approval-apply'));
      await waitFor(() => expect(screen.getByTestId('agent-tool-approval')).toHaveAttribute('data-approval-status', 'applied'));
      expect(unfinished()).toBeNull();
    });
  });

  it.each([
    ['none', 'construction-connect-source'],
    ['out-of-reach', 'construction-out-of-reach'],
    ['unknown', null],
  ])('with code the server answers %s for, it offers no build and shows only %s', async (code, shown) => {
    native.on = true;
    codeReach.otherwise = code;
    renderPanel({ vaultPath: '/notes', onConnectSource: vi.fn() });
    fireEvent.click(await screen.findByTestId('agent-scope-accept'));
    await screen.findByTestId('agent-empty-stage');
    if (shown) await screen.findByTestId(shown);
    const others = ['construction-action', 'construction-connect-source', 'construction-out-of-reach'].filter((id) => id !== shown);
    for (const other of others) expect(screen.queryByTestId(other)).not.toBeInTheDocument();
    codeReach.otherwise = 'none';
  });

  it('takes and gives back its width at once: the panel slides, and no width animates', () => {
    const { rerender } = renderPanel();
    const panel = screen.getByTestId('vault-agent-panel');
    expect(panel).toHaveAttribute('data-agent-panel-state', 'open');
    expect(panel.style.width).toBe('var(--agent-panel-width)');
    expect(panel.style.transitionProperty).toBe('');

    rerender(panelElement({ open: false, manifest: null }));
    expect(screen.getByTestId('vault-agent-panel').style.width).toBe('0px');
  });

  it("offers the person's own Claude Code and no download where chats run in a terminal", async () => {
    secrets.stored = false;
    native.on = true;
    at.isInTerminal = true;
    onTestFinished(() => { at.isInTerminal = false; });
    renderPanel();
    fireEvent.click(await screen.findByTestId('vault-agent-claude-in-terminal'));
    expect(navigation.pushed.at(-1)).toContain('/agents');
    expect(screen.queryByTestId('agent-setup-card')).not.toBeInTheDocument();
  });

  it('with nothing connected it offers Claude set up by Atlas first, and folds the other ways under it', async () => {
    secrets.stored = false;
    native.on = true;
    native.setupPlan = FROM_NOTHING;
    renderPanel();
    const card = await screen.findByTestId('agent-setup-card');
    await waitFor(() => expect(card).toHaveAttribute('data-setup-phase', 'offer'));
    expect(within(card).getByTestId('agent-setup-account')).toHaveTextContent(messages.agentSetup.card.account);
    expect(within(card).getByTestId('agent-setup-action')).toHaveTextContent(messages.agentSetup.card.setUp);
    expect(screen.getByTestId('agent-connection-identity')).toHaveAttribute('data-connection-kind', 'none');
    expect(screen.queryByTestId('vault-agent-open-settings')).not.toBeInTheDocument();

    fireEvent.click(within(card).getByTestId('agent-setup-action'));
    const sheet = await screen.findByTestId('agent-setup-sheet');
    expect([...sheet.querySelectorAll('[data-step]')].map((step) => step.getAttribute('data-step'))).toEqual(['node', 'cli', 'sign-in']);
    fireEvent.click(within(sheet).getByTestId('agent-setup-commands-toggle'));
    expect(within(sheet).getByTestId('agent-setup-commands')).toHaveTextContent(FROM_NOTHING.steps[1]!.commands[0]!);
    fireEvent.click(within(sheet).getByTestId('agent-setup-cancel'));

    fireEvent.click(screen.getByTestId('vault-agent-other-ways'));
    const key = await screen.findByTestId('vault-agent-open-settings');
    expect(key).toHaveAccessibleName(messages.vaultAgentPanel.choose.key);
    fireEvent.click(key);
    expect(navigation.pushed).toEqual(['/agents/?tab=models']);
    secrets.stored = true;
  });

  it('with a key the block names the provider without a model and keeps its log one press away', async () => {
    renderPanel();
    const block = await screen.findByTestId('agent-connection-identity');
    await waitFor(() => expect(block).toHaveAttribute('data-connection-kind', 'key'));
    expect(within(block).getByTestId('agent-connection-name')).toHaveTextContent(messages.vaultAgentPanel.provider.anthropic);
    expect(within(block).queryByTestId('agent-connection-model')).not.toBeInTheDocument();
    expect(await within(block).findByTestId('agent-connection-log')).toBeInTheDocument();
  });

  it('offers no Log while the folder has no audit log yet', async () => {
    logFile.exists = false;
    renderPanel();
    const block = await screen.findByTestId('agent-connection-identity');
    await waitFor(() => expect(block).toHaveAttribute('data-connection-kind', 'key'));
    expect(within(block).queryByTestId('agent-connection-log')).not.toBeInTheDocument();
  });

  it('gives Codex, which signs in only from the terminal, a sentence and no press', async () => {
    secrets.stored = false;
    renderPanel();
    fireEvent.click(await screen.findByTestId('vault-agent-other-ways'));
    const codex = await screen.findByTestId('vault-agent-codex-terminal');
    expect(codex).toHaveTextContent(messages.agentSetup.codex.terminal);
    expect(within(codex).queryByRole('button')).toBeNull();
    expect(screen.getByTestId('vault-agent-codex-account')).toHaveTextContent(messages.agentSetup.codex.account);
    secrets.stored = true;
  });

  it('with Codex here and no Node.js, opens Codex on the Agents page instead of naming the terminal', async () => {
    secrets.stored = false;
    detection.list = [{ id: 'codex-acp', state: 'node-missing' }];
    renderPanel();
    fireEvent.click(await screen.findByTestId('vault-agent-other-ways'));
    const setUp = await screen.findByTestId('vault-agent-codex-set-up');
    expect(setUp).toHaveTextContent(messages.agentSetup.codex.needsNode);
    expect(screen.queryByTestId('vault-agent-codex-terminal')).toBeNull();
    expect(screen.getByTestId('vault-agent-codex-account')).toHaveTextContent(messages.agentSetup.codex.account);
    fireEvent.click(setUp);
    expect(navigation.pushed).toEqual(['/agents/?tab=agents']);
    expect(readArrivalMemory(AGENTS_PAGE_SELECTION_KEY)).toBe('codex-acp');
    secrets.stored = true;
  });

  it('offers Open chat when it finds Claude ready, and opens nothing until it is pressed', async () => {
    secrets.stored = false;
    native.on = true;
    native.setupPlan = { ...FROM_NOTHING, facts: { ...FROM_NOTHING.facts, program: true, runtime: true, signIn: 'app' }, steps: [] };
    const told = vi.fn();
    const stop = onAcpRuntimesChanged(told);
    renderPanel();
    const press = await screen.findByTestId('agent-setup-open-chat');
    expect(told).not.toHaveBeenCalled();
    fireEvent.click(press);
    expect(told).toHaveBeenCalledWith('claude-acp');
    stop();
    secrets.stored = true;
  });

  it('asks nothing about Claude while the dock is shut, and draws no card nobody can see', async () => {
    secrets.stored = false;
    native.on = true;
    native.setupPlan = FROM_NOTHING;
    const { rerender } = renderPanel({ open: false });
    await screen.findByTestId('agent-choose-connection');
    expect(native.calls).not.toContain('acp_setup_plan');
    expect(screen.queryByTestId('agent-setup-card')).toBeNull();

    rerender(panelElement({ open: true }));
    await waitFor(() => expect(screen.getByTestId('agent-setup-card')).toHaveAttribute('data-setup-phase', 'offer'));
    rerender(panelElement({ open: false }));
    await waitFor(() => expect(screen.queryByTestId('agent-setup-card')).toBeNull());
    expect(native.calls, 'shutting the dock stops no install').not.toContain('acp_setup_stop');
    secrets.stored = true;
  });

  it('after entering a key and coming back it comes alive without a refresh', async () => {
    // Demanding F5 from a user who just registered a key is a defect.
    secrets.stored = false;
    renderPanel();
    expect(await screen.findByTestId('agent-choose-connection')).toBeInTheDocument();

    secrets.stored = true;
    emitSecretChange();
    expect(await screen.findByTestId('agent-scope-sheet')).toBeInTheDocument();
    expect(screen.queryByTestId('agent-choose-connection')).not.toBeInTheDocument();
  });

  it('an empty conversation gets first-words chips first, rather than handing over a blank page', async () => {
    loadQueueFolder();
    renderPanel({ insight: { nodes: [payNode, refundNode], edges: [] } as never });
    fireEvent.click(await screen.findByTestId('agent-scope-accept'));

    const chips = await screen.findAllByTestId('agent-first-words-chip');
    expect(chips.map((chip) => chip.dataset.firstWordsSlot)).toEqual(['screen', 'screen', 'standing']);
    expect(chips[0]).toHaveTextContent('결제 처리');
    expect(chips[1], 'never another concept than the one on screen').toHaveTextContent('결제 처리');
  });

  it('pressing a chip sends nothing, because it prefills rather than sends', async () => {
    // This slice's core contract. A chip calling the model would be a transmission
    // without consent, and it spends someone else's money (BYOK charges).
    loadQueueFolder();
    vi.mocked(runAgentTurn).mockClear();

    renderPanel({ insight: { nodes: [payNode], edges: [] } as never });
    fireEvent.click(await screen.findByTestId('agent-scope-accept'));
    const chip = (await screen.findAllByTestId('agent-first-words-chip'))[0];
    const chipText = chip.textContent ?? '';
    fireEvent.click(chip);

    const input = screen.getByTestId('vault-agent-input') as HTMLTextAreaElement;
    expect(input.value).toBe(chipText);
    expect(runAgentTurn).not.toHaveBeenCalled();
    // A chip survives being pressed — it is a stateless control, so pressing again seats it again.
    expect(screen.getAllByTestId('agent-first-words-chip').length).toBeGreaterThan(0);
  });

  it('an empty folder does not force the chips up to three', async () => {
    renderPanel({ insight: { nodes: [], edges: [] } as never });
    fireEvent.click(await screen.findByTestId('agent-scope-accept'));
    const chips = await screen.findAllByTestId('agent-first-words-chip');
    expect(chips).toHaveLength(1);
    expect(chips[0].dataset.firstWordsIntent).toBe('empty-vault');
  });

  it('takes a question before anyone can answer it, keeps it for the agent to come, and sends nothing', async () => {
    secrets.stored = false;
    native.on = true;
    native.setupPlan = FROM_NOTHING;
    vi.mocked(runAgentTurn).mockClear();
    loadQueueFolder();
    const waiting = () => draftStore.read().box.draft;
    draftStore.write({ box: { ...EMPTY_BOX, draft: 'Which parts of' }, prefillNonce: null });
    renderPanel({ insight: { nodes: [payNode, refundNode], edges: [] } as never });
    const box = await screen.findByTestId<HTMLTextAreaElement>('vault-agent-input');
    expect(box, 'the words the dock kept').toHaveValue('Which parts of');
    fireEvent.click(screen.getAllByTestId('agent-first-words-chip')[0]!);
    expect(box.value).toContain('결제 처리');
    expect(waiting()).toBe(box.value);
    expect(screen.getByTestId('chat-words-aside')).toHaveTextContent('Which parts of');
    expect(screen.getByTestId('vault-agent-send')).toBeDisabled();
    expect(screen.getByTestId('vault-agent-seat')).toHaveTextContent(messages.vaultAgentPanel.locked.draftWaits);

    const setUp = await screen.findByTestId('agent-setup-action');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(setUp, 'Enter goes to the press that makes someone ready').toHaveFocus();
    expect(runAgentTurn).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: '' } });
    expect(box, 'the chip’s sentence is gone, so the person’s own are back').toHaveValue('Which parts of');
    fireEvent.change(box, { target: { value: '' } });
    expect(waiting()).toBe('');
    secrets.stored = true;
  });

  it('the write-consent promise can be read where the user decides whether to entrust a key', async () => {
    // A safeguard in the code is not enough — if "files change only after I confirm"
    // is not on screen at **the moment** a person decides whether to entrust their key
    // and docs folder, that safeguard does nothing for the decision.
    secrets.stored = false;
    renderPanel();
    expect(await screen.findByTestId('vault-agent-consent-promise')).toHaveTextContent(
      messages.vaultAgentPanel.locked.consentPromise,
    );
    secrets.stored = true;
  });

  it('the scope sheet says that the granted scope includes writing', async () => {
    // Speaking only of reading, sending and logging while omitting writing makes it consent with an unknown scope.
    renderPanel();
    expect(await screen.findByTestId('agent-scope-consent')).toHaveTextContent(
      messages.vaultAgentPanel.scope.consent,
    );
  });

  it('the first words handed over from outside land in the input without sending', async () => {
    vi.mocked(runAgentTurn).mockClear();
    renderPanel({ prefillRequest: { text: '「환불」의 소속을 찾아 줘', nonce: 1 } });
    fireEvent.click(await screen.findByTestId('agent-scope-accept'));
    const input = screen.getByTestId('vault-agent-input') as HTMLTextAreaElement;
    expect(input.value).toBe('「환불」의 소속을 찾아 줘');
    expect(runAgentTurn).not.toHaveBeenCalled();
  });

  it('titles the dock with the concept on screen, or the whole ontology', () => {
    const { unmount } = renderPanel({ subjectTitle: '결제 처리' });
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('결제 처리');
    unmount();
    renderPanel({ subjectTitle: null });
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(messages.analysisWorkbench.wholeProject);
  });

  it('expanding resume shows the boundary together with the absolute folder path and the request sentence', async () => {
    renderPanel();
    fireEvent.click(await screen.findByTestId('agent-scope-accept'));

    fireEvent.click(screen.getByTestId('vault-agent-more'));
    fireEvent.click(screen.getByTestId('agent-meta-handoff'));
    const packet = await screen.findByTestId('agent-handoff-packet');
    expect(packet).toHaveTextContent("cd '/vault'");
    // The concept being viewed rides in the request sentence — it has to resolve in the vault the moment it is pasted.
    expect(packet).toHaveTextContent('capabilities/payment');
    expect(screen.getByTestId('agent-handoff-copy')).toBeInTheDocument();
    // Why it is being handed over sits with the handing over.
    expect(screen.getByTestId('agent-handoff-card')).toHaveTextContent(
      messages.vaultAgentPanel.boundary,
    );
  });

  it('a side branch opens only one at a time, so transient surfaces do not stack', async () => {
    renderPanel();
    fireEvent.click(await screen.findByTestId('agent-scope-accept'));

    fireEvent.click(screen.getByTestId('vault-agent-more'));
    fireEvent.click(screen.getByTestId('agent-meta-prompt'));
    expect(screen.getByTestId('agent-prompt-disclosure')).toBeInTheDocument();
    expect(screen.queryByTestId('agent-handoff-card')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('agent-meta-handoff'));
    expect(screen.getByTestId('agent-handoff-card')).toBeInTheDocument();
    expect(screen.queryByTestId('agent-prompt-disclosure')).not.toBeInTheDocument();

    // Closing is not one frame: the box stays through the exit window, `inert` and
    // `pointer-events-none`.
    fireEvent.click(screen.getByTestId('agent-meta-handoff'));
    const exiting = screen.getByTestId('agent-meta-disclosure');
    expect(exiting).toHaveAttribute('data-surface-state', 'exiting');
    expect(exiting).toHaveAttribute('inert');
    expect(exiting, 'the exiting frame cannot be pressed').toHaveClass('pointer-events-none');
    await waitFor(() =>
      expect(screen.queryByTestId('agent-handoff-card')).not.toBeInTheDocument(),
    );
  });

  describe('choosing who answers', () => {
    const LOCAL = { baseUrl: 'http://127.0.0.1:11434', model: 'llama3.2' };
    const ANSWERERS = {
      codingAgents: [{ id: 'claude-acp', label: 'Claude Code' }],
      direct: [
        { provider: 'anthropic' as const, label: 'Anthropic', kind: 'API 키' },
        { provider: 'local' as const, label: 'llama3.2', kind: '로컬 모델' },
      ],
    };

    it('asks for consent again for a newly chosen connection, and switching back carries none over', async () => {
      vi.mocked(runAgentTurn).mockClear();
      const view = renderPanel({ provider: 'anthropic', localEndpoint: null });
      fireEvent.click(await screen.findByTestId('agent-scope-accept'));
      expect(screen.getByTestId('vault-agent-input')).toBeInTheDocument();

      view.rerender(panelElement({ provider: 'local', localEndpoint: LOCAL }));
      expect(screen.getByTestId('agent-scope-sheet')).toBeInTheDocument();
      expect(screen.queryByTestId('vault-agent-input')).not.toBeInTheDocument();

      view.rerender(panelElement({ provider: 'anthropic', localEndpoint: null }));
      expect(screen.getByTestId('agent-scope-sheet')).toBeInTheDocument();
      expect(screen.queryByTestId('vault-agent-input')).not.toBeInTheDocument();
      expect(runAgentTurn).not.toHaveBeenCalled();
    });

    it('asks again in another folder, so its code is never sent on the first folder\'s consent', async () => {
      native.on = true;
      vi.mocked(runAgentTurn).mockClear();
      codeReach.connected.set('/project-a/atlas', '/project-a');
      codeReach.connected.set('/project-b/atlas', '/project-b');
      const view = renderPanel({ vaultPath: '/project-a/atlas', provider: 'anthropic', localEndpoint: null });
      fireEvent.click(await screen.findByTestId('agent-scope-accept'));
      expect(await screen.findByTestId('construction-action')).toBeInTheDocument();

      view.rerender(panelElement({ vaultPath: '/project-b/atlas', provider: 'anthropic', localEndpoint: null }));
      expect(screen.getByTestId('agent-scope-sheet')).toBeInTheDocument();
      expect(screen.queryByTestId('construction-action')).not.toBeInTheDocument();
      expect(runAgentTurn).not.toHaveBeenCalled();
    });

    it('asks again for another model or address of the local runner', async () => {
      const view = renderPanel({ provider: 'local', localEndpoint: LOCAL });
      fireEvent.click(await screen.findByTestId('agent-scope-accept'));
      view.rerender(panelElement({ provider: 'local', localEndpoint: { ...LOCAL, model: 'qwen3' } }));
      expect(screen.getByTestId('agent-scope-sheet')).toBeInTheDocument();
    });

    it('asks again after the coding agent answered in between', async () => {
      const view = renderPanel({ provider: 'anthropic', localEndpoint: null });
      fireEvent.click(await screen.findByTestId('agent-scope-accept'));
      view.rerender(panelElement({ open: false, provider: null, localEndpoint: null }));
      view.rerender(panelElement({ provider: 'anthropic', localEndpoint: null }));
      expect(screen.getByTestId('agent-scope-sheet')).toBeInTheDocument();
    });

    it('offers every answerer from the consent sheet, so a wrong choice is undone before anything is sent', async () => {
      const onChoose = vi.fn();
      renderPanel({ provider: 'anthropic', localEndpoint: null, answerers: { ...ANSWERERS, onChoose } });
      await screen.findByTestId('agent-scope-sheet');
      const picker = screen.getByTestId('vault-agent-answerer');
      expect(picker).toHaveTextContent('Anthropic');
      fireEvent.keyDown(picker, { key: 'ArrowDown' });
      expect(within(screen.getByRole('listbox')).getAllByRole('group')).toHaveLength(2);
      fireEvent.click(screen.getByRole('option', { name: /Claude Code/ }));
      expect(onChoose).toHaveBeenCalledWith('runtime:claude-acp');
    });

    it('keeps the answerer while a turn runs: every other choice waits for the turn to end', async () => {
      const onChoose = vi.fn();
      vi.mocked(runAgentTurn).mockReset().mockImplementation(() => new Promise(() => undefined));
      renderPanel({ provider: 'anthropic', localEndpoint: null, answerers: { ...ANSWERERS, onChoose } });
      fireEvent.click(await screen.findByTestId('agent-scope-accept'));
      const input = screen.getByTestId('vault-agent-input');
      fireEvent.change(input, { target: { value: '결제 처리를 설명해 줘' } });
      fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 });
      await screen.findByTestId('vault-agent-stop');
      fireEvent.keyDown(screen.getByTestId('vault-agent-answerer'), { key: 'ArrowDown' });
      const local = screen.getByRole('option', { name: /llama3.2/ });
      expect(local).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(local);
      expect(onChoose).not.toHaveBeenCalled();
    });
  });

  it('the box names the concept on screen in its placeholder', async () => {
    renderPanel({ subjectTitle: '결제 처리' });
    fireEvent.click(await screen.findByTestId('agent-scope-accept'));
    expect(screen.getByTestId('vault-agent-input')).toHaveAttribute(
      'placeholder',
      messages.acpChat.composerPlaceholderSubject.replace('{subject}', '결제 처리'),
    );
  });

  describe('an answer being written when the panel closes', () => {
    const ANSWER = '결제 처리는 두 규칙을 모두 지켜요.';

    async function startAnswer() {
      let finish!: () => void;
      let signal: AbortSignal | undefined;
      vi.mocked(runAgentTurn).mockReset().mockImplementation((args) => {
        signal = args.signal;
        return new Promise((resolve) => {
          // The runner answers a stop with its cancelled event, as the app's does.
          args.signal?.addEventListener('abort', () => {
            void (async () => {
              await args.onEvent({ seq: 1, kind: 'cancelled' });
              resolve('ended');
            })();
          });
          finish = () => {
            void (async () => {
              await args.onEvent({ seq: 1, kind: 'sent', roundsUsed: 1, sentChars: 10, auditCount: 1 });
              await args.onEvent({ seq: 2, kind: 'text', paragraphs: [{ text: ANSWER, citations: [] }], grounding: 'unread', sources: [], nextStep: null });
              await args.onEvent({ seq: 3, kind: 'done' });
              resolve('ended');
            })();
          };
        });
      });
      const view = renderPanel();
      fireEvent.click(await screen.findByTestId('agent-scope-accept'));
      const input = screen.getByTestId('vault-agent-input');
      fireEvent.change(input, { target: { value: '결제 처리의 규칙을 확인해 줘' } });
      fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 });
      await waitFor(() => expect(runAgentTurn).toHaveBeenCalledTimes(1));
      return { view, finish: () => finish(), aborted: () => signal?.aborted ?? false };
    }

    it('keeps writing it while the panel is put away for another surface, and shows it on return', async () => {
      const { view, finish, aborted } = await startAnswer();
      view.rerender(panelElement({ open: false, putAway: true }));
      await act(async () => finish());
      view.rerender(panelElement({ open: true }));
      expect(await screen.findByText(ANSWER)).toBeInTheDocument();
      expect(aborted()).toBe(false);
    });

    it('Stop ends it, leaves the stopped line with Ask again, and returns focus to the box', async () => {
      await startAnswer();
      fireEvent.click(screen.getByTestId('vault-agent-stop'));
      expect(await screen.findByTestId('agent-stopped')).toHaveTextContent(messages.vaultAgentPanel.notice.aborted);
      const input = screen.getByTestId('vault-agent-input') as HTMLTextAreaElement;
      await waitFor(() => expect(input).toHaveFocus());
      fireEvent.click(screen.getByTestId('agent-ask-again'));
      expect(input.value).toBe('결제 처리의 규칙을 확인해 줘');
      expect(runAgentTurn).toHaveBeenCalledTimes(1);
    });

    it('keeps writing it when the page goes, and the page that comes back needs no second consent', async () => {
      const { view, finish, aborted } = await startAnswer();
      view.unmount();
      // The map draws its dock shut first, then opens it.
      const back = renderPanel({ open: false });
      back.rerender(panelElement({ open: true }));
      expect(aborted()).toBe(false);
      expect(await screen.findByTestId('vault-agent-stop')).toBeInTheDocument();
      await act(async () => finish());
      expect(await screen.findAllByText(ANSWER)).toHaveLength(1);
      fireEvent.change(screen.getByTestId('vault-agent-input'), { target: { value: '다음 질문' } });
      back.unmount();
      renderPanel();
      expect(await screen.findByTestId('vault-agent-input')).toHaveValue('다음 질문');
      expect(runAgentTurn).toHaveBeenCalledTimes(1);
    });

    it('stops it when the person closes the panel', async () => {
      const { view, aborted } = await startAnswer();
      view.rerender(panelElement({ open: false }));
      await waitFor(() => expect(aborted()).toBe(true));
    });
  });

  it.each(['agent-tool-approval-apply', 'agent-tool-approval-cancel'])('returns focus to the box when %s settles the card and its buttons go', async (button) => {
    vi.mocked(runAgentTurn).mockReset().mockImplementation(async (args) => {
      await args.onEvent({ seq: 1, kind: 'sent', roundsUsed: 1, sentChars: 10, auditCount: 1 });
      await args.onEvent({
        seq: 2, kind: 'writeHeld', heldId: 'h1', callId: 'c1', name: 'patch_concept', args: { slug: 'x' }, shown: '{}', shownKind: 'arguments',
      });
      await args.onEvent({ seq: 3, kind: 'done' });
      return 'ended';
    });
    renderPanel();
    fireEvent.click(await screen.findByTestId('agent-scope-accept'));
    const input = screen.getByTestId('vault-agent-input') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: '결제 처리의 정의를 채워 줘' } });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 });
    const decide = await screen.findByTestId(button);
    decide.focus();
    fireEvent.click(decide);
    await waitFor(() => expect(screen.getByTestId('agent-tool-approval')).not.toHaveAttribute('data-approval-status', 'applying'));
    expect(screen.queryByTestId(button)).toBeNull();
    await waitFor(() => expect(input).toHaveFocus());
  });

  it('holds every Enter that belongs to an IME composition and sends on the next plain Enter', async () => {
    onTestFinished(vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel').mockRestore);
    vi.mocked(runAgentTurn).mockClear();
    renderPanel();
    fireEvent.click(await screen.findByTestId('agent-scope-accept'));
    const input = screen.getByTestId('vault-agent-input') as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: '결제 처리의 정의를 채워 줘' } });

    fireEvent.keyDown(input, { key: 'Enter', isComposing: true, keyCode: 229 });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    fireEvent.compositionEnd(input, { data: '줘' });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 });
    expect(input.value).toBe('결제 처리의 정의를 채워 줘');
    expect(runAgentTurn).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'Enter', keyCode: 13 });
    expect(input.value).toBe('');
    await waitFor(() => expect(runAgentTurn).toHaveBeenCalledTimes(1));
  });
});
