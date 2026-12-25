import { act, fireEvent, renderHook, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ko from '../../../../messages/ko.json';
import { forgetSheetRequest, requestSetupSheet } from '@/features/agent-setup';
import { useSheetRequested } from '@/features/agent-setup/model/sheet-request';
import { selectOnAgentsPage, signInOnAgentsPage } from '@/shared/lib/agent-chat/agents-page-selection';
import { onAgentReady } from '@/shared/lib/agent-chat/runtimes-changed';
import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';
import { agentsSearch } from '@/shared/lib/navigation/screen-searches';
import { renderScreenInRouter } from '@/tests/helpers/app-router';
import { waitFor } from '@/tests/helpers/wait-for';
import type { McpFacts } from '../model/agent-paths';
import { AgentsPage } from './AgentsPage';

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { navigateRecorder } = await import('@/tests/helpers/navigate-recorder');
  return { ...(await importOriginal<typeof import('@tanstack/react-router')>()), useNavigate: () => navigateRecorder({ push: vi.fn() }) };
});

vi.mock('@/widgets/app-settings-menu', () => ({
  ModelConnections: () => <div data-testid="model-connections" />,
  AgentSetupSection: ({ openerLabel }: { openerLabel: string }) => <button type="button">{openerLabel}</button>,
  buildMcpFirstCallsPacket: () => 'packet',
}));

vi.mock('@/features/mcp-connectors', () => ({
  useVaultConnectors: () => ({ status: 'ready', connectors: [], unread: { count: 0, hasSecret: false } }),
  ConnectorsPanel: () => <div data-testid="connectors-panel" />,
}));

const doctor = vi.hoisted(() => ({ scan: vi.fn(), forget: vi.fn() }));
vi.mock('@/features/acp-doctor', () => ({
  useAgentDoctor: (runtimeId: string) => ({
    result: null,
    scan: doctor.scan,
    scanning: false,
    forget: doctor.forget,
    resetNote: null,
    scanButton: <button type="button" data-testid={`doctor-scan-${runtimeId}`} />,
  }),
  listenInstallProgress: async () => () => undefined,
}));

vi.mock('@/features/docs-vault-local', () => ({ OpenVaultCta: () => <button type="button">open</button> }));

const detection = vi.hoisted(() => ({ list: [] as AcpRuntimeStatus[], calls: 0 }));
vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({
  detectAcpRuntimes: () => {
    detection.calls += 1;
    return Promise.resolve(detection.list);
  },
}));

/** The app's command channel: absent, as in a browser, unless a test stands one in. */
const native = vi.hoisted(() => ({ invoke: null as null | ((command: string) => Promise<unknown>) }));
vi.mock('@/shared/lib/desktop-shell/native-invoke', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/desktop-shell/native-invoke')>()),
  nativeInvoke: () => native.invoke,
}));

/** Where a plain `/agents/` lands: the hook reads the open folder's config files, which this page test has none of. */
const landing = vi.hoisted(() => ({ tab: 'agents' as 'agents' | 'mcp' }));
vi.mock('../model/use-agents-landing', () => ({ useAgentsLanding: () => ({ landing: landing.tab, remember: () => undefined }) }));

const ENTRY = vi.hoisted(() => ({ shown: '"ontology-atlas": { "command": "/mine" }', alone: false, blocked: null as 'mcp-entry-twice' | 'mcp-file-linked' | null, edited: false }));
const folder = vi.hoisted(() => ({ entry: null as typeof ENTRY | null, file: {} as Record<string, McpFacts['file']>, lastReadAt: null as number | null, readAgain: vi.fn(async () => undefined), disconnect: vi.fn(async () => undefined) }));
vi.mock('../model/use-folder-mcp', () => ({
  useFolderMcp: () => ({
    mcpFactsOf: (client: { id: string; files: readonly string[] }): Omit<McpFacts, 'agentPresent'> => ({
      path: client.files[0]!,
      writable: client.id === 'claude-code' || client.id === 'codex',
      file: folder.file[client.id] ?? null,
      folderOpen: true,
      server: 'ready',
    }),
    feedback: {},
    connect: vi.fn(),
    disconnect: folder.disconnect,
    copyFix: vi.fn(),
    copyConfig: vi.fn(),
    configTextOf: () => "{}",
    entryOnDisk: folder.entry,
    folderName: 'atlas-vault',
    handle: { name: 'atlas-vault' },
    lastReadAt: folder.lastReadAt,
    readAgain: folder.readAgain,
    server: { pending: false, launch: {}, reason: null },
  }),
}));

/** As detection answers: a program found on this computer has its path. */
const PROGRAM_FOUND = new Set<AcpRuntimeStatus['state']>(['ready', 'login-needed', 'login-unknown', 'node-missing', 'uvx-missing']);

function runtime(id: string, label: string, state: AcpRuntimeStatus['state'], extra: Partial<AcpRuntimeStatus> = {}): AcpRuntimeStatus {
  return {
    id, label, description: '', website: `https://example.test/${id}`, license: null, verified: true, icon: null, brandInk: null,
    launchKind: 'npx', state, cliPath: PROGRAM_FOUND.has(state) ? `/usr/local/bin/${id}` : null, adapterPath: null,
    adapterPackage: null, isolated: true, installable: false, ...extra,
  };
}

function renderPage() {
  return renderScreenInRouter(
    (search) => (
      <IntlProvider locale="ko" messages={ko}>
        <AgentsPage search={search} />
      </IntlProvider>
    ),
    { validateSearch: agentsSearch },
  );
}

beforeEach(() => {
  window.history.replaceState(null, '', '/ko/agents/');
  detection.list = [
    runtime('claude-acp', 'Claude Agent', 'ready'),
    runtime('codex-acp', 'Codex', 'ready', { isolated: false }),
    runtime('cursor', 'Cursor', 'cli-missing'),
    runtime('gemini', 'Gemini CLI', 'cli-missing'),
    runtime('goose', 'goose', 'cli-missing', { isolated: false }),
  ];
  folder.file = { codex: 'ready', 'claude-code': 'missing' };
  folder.entry = ENTRY;
  folder.lastReadAt = null;
  folder.readAgain.mockClear();
  landing.tab = 'agents';
  detection.calls = 0;
  native.invoke = null;
  doctor.scan.mockClear();
});

async function openMcpTab() {
  fireEvent.click(await screen.findByRole('tab', { name: ko.agents.workspace.mcp }));
  return screen.findByTestId('agents-mcp');
}

it('keeps the tab a link opened when the rail is pressed on this screen', async () => {
  window.history.replaceState(null, '', '/ko/agents/?tab=models');
  const { router } = await renderPage();
  await act(() => router.navigate({ to: '.', search: { focus: 'main' } } as never));
  expect(await screen.findByTestId('model-connections')).toBeInTheDocument();
  expect(new URLSearchParams(window.location.search).get('tab')).toBe('models');
  await act(() => router.navigate({ to: '.', search: {} } as never));
  expect(screen.getByRole('tab', { name: ko.agents.workspace.agents })).toHaveAttribute('aria-selected', 'true');
});

it('opens the tab the plain address means while the rail press is still in the address', async () => {
  window.history.replaceState(null, '', '/ko/agents/?tab=models');
  const { router } = await renderPage();
  await act(() => router.navigate({ to: '.', search: { focus: 'main' } } as never));
  fireEvent.click(screen.getByRole('tab', { name: ko.agents.workspace.agents }));
  expect(screen.getByRole('tab', { name: ko.agents.workspace.agents })).toHaveAttribute('aria-selected', 'true');
});

describe('chat agents tab', () => {
  it('lists the agents a chat opens for, the ones on this computer first, and the others behind one line that counts them', async () => {
    await renderPage();
    const here = await screen.findByTestId('agents-chat-here');
    expect(within(here).getAllByRole('button').map((row) => row.getAttribute('data-testid'))).toEqual([
      'agents-chat-row-claude-acp',
      'agents-chat-row-codex-acp',
      'agents-chat-row-cursor',
      'agents-chat-row-gemini',
    ]);
    expect(screen.queryByTestId('agents-not-here')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '다른 에이전트 1개' }));
    expect(within(screen.getByTestId('agents-not-here')).getAllByRole('button').map((row) => row.getAttribute('data-testid'))).toEqual(['agents-chat-row-goose']);
    // The chat is Claude's, not the terminal program's, so its row does not wear that program's name.
    expect(within(here).getByText('Claude')).toBeInTheDocument();
  });

  it('with no agent found, draws the empty detail as a stage and moves Find agents again into it', async () => {
    detection.list = [];
    await renderPage();
    const stage = await screen.findByTestId('agents-chat-empty');
    expect(within(stage).getByRole('heading', { level: 2 })).toHaveTextContent(ko.agents.chat.empty.title);
    const find = within(stage).getByTestId('agents-find-again');
    expect(screen.getAllByTestId('agents-find-again')).toEqual([find]);
    const calls = detection.calls;
    fireEvent.click(find);
    expect(detection.calls).toBe(calls + 1);
  });

  it('tells a waiting chat which agents answered signed in, and no other', async () => {
    detection.list = [runtime('claude-acp', 'Claude', 'ready'), runtime('codex-acp', 'Codex', 'login-needed')];
    const heard = vi.fn();
    const stop = onAgentReady(heard);
    await renderPage();
    await waitFor(() => expect(heard).toHaveBeenCalled());
    fireEvent.click(await screen.findByTestId('agents-find-again'));
    await waitFor(() => expect(heard.mock.calls.length).toBeGreaterThan(1));
    stop();
    expect(new Set(heard.mock.calls.flat())).toEqual(new Set(['claude-acp']));
  });

  it('reads the setup again at Find agents again, so a Node.js installed meanwhile counts', async () => {
    detection.list = [runtime('claude-acp', 'Claude', 'login-needed')];
    let nodeHere = false;
    native.invoke = async (command) =>
      command === 'acp_setup_plan' ? { ...claudePlan('signIn'), steps: nodeHere ? claudePlan('signIn').steps : [{ kind: 'node', version: '24.16.0', size: null, commands: [] }] } : null;
    try {
      await renderPage();
      await waitFor(() => expect(screen.getByTestId('agents-chat-state').dataset.chatState).toBe('toInstall'));
      nodeHere = true;
      fireEvent.click(screen.getByTestId('agents-find-again'));
      await waitFor(() => expect(screen.getByTestId('agents-chat-state').dataset.chatState).toBe('signedOut'));
    } finally {
      native.invoke = null;
    }
  });

  it('with no agent found, leads to the Claude setup, whose sheet opens at one press', async () => {
    detection.list = [];
    native.invoke = async (command) =>
      command === 'acp_setup_plan' ? { ...claudePlan('signIn'), steps: [{ kind: 'cli', version: '2.1.237', size: null, commands: ['npm install'] }] } : null;
    try {
      await renderPage();
      const stage = await screen.findByTestId('agents-chat-empty');
      expect(within(stage).getAllByRole('button').map((button) => button.textContent)).toEqual([ko.agentSetup.card.setUp, ko.agents.board.findAgain]);
      fireEvent.click(within(stage).getByTestId('agents-set-up-claude'));
      expect(await screen.findByTestId('agent-setup-sheet')).toBeTruthy();
      expect(screen.getAllByTestId('agents-find-again')).toHaveLength(1);
    } finally {
      native.invoke = null;
    }
  });

  it('keeps Find agents again at the foot of the list, and out of the bar, while any agent is listed', async () => {
    await renderPage();
    await screen.findByTestId('agents-chat-here');
    expect(screen.queryByTestId('agents-chat-empty')).toBeNull();
    const find = screen.getAllByTestId('agents-find-again');
    expect(find).toHaveLength(1);
    expect(screen.getByTestId('agents-chat-list')).toContainElement(find[0]!);
  });

  it('narrows the other agents to a name typed, and leaves the ones a chat opens for', async () => {
    detection.list.push(runtime('amp', 'Amp', 'cli-missing', { isolated: false }));
    await renderPage();
    fireEvent.click(await screen.findByTestId('agents-not-here-toggle'));
    fireEvent.change(screen.getByTestId('agents-shelf-search'), { target: { value: 'goo' } });
    expect(screen.getByTestId('agents-chat-row-goose')).toBeInTheDocument();
    expect(screen.queryByTestId('agents-chat-row-amp')).toBeNull();
    expect(screen.getByTestId('agents-chat-row-claude-acp')).toBeInTheDocument();
  });

  it('opens on the first agent on this computer and gives its detail one primary press', async () => {
    await renderPage();
    const detail = await screen.findByTestId('app-settings-runtime-claude-acp');
    expect(within(detail).getByRole('heading', { level: 2 })).toHaveTextContent(/^Claude$/);
    expect(detail.querySelectorAll('[data-primary-action]')).toHaveLength(1);
    expect(within(detail).getByRole('button', { name: ko.agents.board.chatAction.chatName.replace('{agent}', 'Claude') })).toBeInTheDocument();
    expect(screen.getByTestId('agents-chat-row-claude-acp')).toHaveAttribute('aria-current', 'true');
  });

  /** On a Mac without the Claude program the page says so, and no English registry line shows beside a chat. */
  it('says that a program was not found and keeps the registry\'s English line off an agent a chat opens for', async () => {
    const english = "ACP wrapper for Anthropic's Claude";
    detection.list = [
      runtime('claude-acp', 'Claude Agent', 'cli-missing', { description: english }),
      runtime('gemini', 'Gemini', 'node-missing', { cliPath: null, description: 'Google Gemini CLI' }),
    ];
    await renderPage();
    fireEvent.click(await screen.findByTestId('agents-chat-row-gemini'));
    const gemini = await screen.findByTestId('app-settings-runtime-gemini');
    expect(within(gemini).getByTestId('agents-chat-facts')).toHaveTextContent(ko.agents.chat.facts.notFound);
    fireEvent.click(within(gemini).getByTestId('agents-chat-details'));
    fireEvent.click(screen.getByTestId('agents-chat-row-claude-acp'));
    await screen.findByTestId('app-settings-runtime-claude-acp');
    expect(screen.queryByText(english)).toBeNull();
    expect(screen.queryByText('Google Gemini CLI')).toBeNull();
  });

  it('gives Codex the terminal command its sign-in needs, and no menu, since Atlas cannot sign it out', async () => {
    detection.list = [runtime('codex-acp', 'Codex', 'login-needed')];
    await renderPage();
    const codex = await screen.findByTestId('app-settings-runtime-codex-acp');
    expect(codex).toHaveTextContent(ko.agents.board.chat.signIn);
    expect(within(codex).getByTestId('agents-chat-command')).toHaveTextContent('codex login');
    expect(within(codex).queryByTestId('agents-chat-menu')).toBeNull();
  });

  it('offers the connection check on an agent the app launches itself, and sends a missing Node.js to it', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'ready'), runtime('codex-acp', 'Codex', 'node-missing')];
    await renderPage();
    fireEvent.click(await screen.findByTestId('agents-chat-details'));
    expect(screen.getByTestId('doctor-scan-claude-acp')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('agents-chat-row-codex-acp'));
    const codex = await screen.findByTestId('app-settings-runtime-codex-acp');
    expect(codex).toHaveTextContent(ko.agents.board.chat.needsNode);
    expect(codex.querySelector('a[href*="nodejs.org"]')).toBeNull();
    fireEvent.click(within(codex).getByRole('button', { name: ko.agents.board.chatAction.check }));
    expect(doctor.scan).toHaveBeenCalledTimes(1);
    expect(within(codex).getByTestId('agents-chat-details'), 'what it finds is drawn there').toHaveAttribute('aria-expanded', 'true');
  });

  it('gives a ready but unguarded runtime its reason, no chat press, and the way to MCP', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'ready', { isolated: false })];
    await renderPage();
    const detail = await screen.findByTestId('app-settings-runtime-claude-acp');
    expect(detail).toHaveTextContent(ko.agents.chat.next.noChat.title);
    expect(screen.queryByTestId('app-settings-runtime-chat-claude-acp')).toBeNull();
    fireEvent.click(within(detail).getByTestId('agents-chat-to-mcp-claude-code'));
    expect(await screen.findByTestId('agents-mcp')).toBeInTheDocument();
    expect(screen.getByTestId('agents-row-claude-code')).toHaveAttribute('aria-current', 'true');
  });

  const claudePlan = (steps: 'signIn' | 'none') => ({
    runtimeId: 'claude-acp',
    facts: {
      program: true, runtime: 'found', signIn: steps === 'none' ? 'app' : 'signed-out', atlasInstalled: true,
      removes: { program: true, node: true, signIn: 'app' }, pastChats: false,
    },
    steps: steps === 'none' ? [] : [{ kind: 'sign-in', version: null, size: null, commands: ['claude auth login'] }],
    downloadBytes: 0, diskBytes: 0, running: false, signingIn: false, lastFailure: null,
  });

  it('with no answer about the sign-in, keeps Remove and puts Sign in beside Open chat', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'login-unknown')];
    let endSignIn: () => void = () => undefined;
    native.invoke = async (command) => {
      if (command === 'acp_setup_plan') return claudePlan('signIn');
      if (command === 'acp_setup_signed_in') return 'ended';
      if (command === 'acp_repair') return new Promise((_, reject) => { endSignIn = () => reject(new Error('repair-failed:sign-in')); });
      return null;
    };
    await renderPage();
    const chat = await screen.findByTestId('agents-chat-state');
    await waitFor(() => expect(chat).toHaveAttribute('data-setup-phase', 'signIn'));
    expect(within(chat).getByTestId('app-settings-runtime-chat-claude-acp')).toBeTruthy();
    fireEvent.click(screen.getByTestId('agents-chat-details'));
    expect(screen.getByTestId('agent-setup-remove')).toBeTruthy();

    fireEvent.click(within(chat).getByTestId('agents-chat-sign-in'));
    fireEvent.click(await screen.findByTestId('sign-in-way-plan'));
    await waitFor(() => expect(chat).toHaveAttribute('data-chat-state', 'waiting'));
    endSignIn();
    expect(await screen.findByText(ko.agentSetup.signIn.notFinished)).toBeTruthy();
    fireEvent.click(screen.getByTestId('agents-chat-cancel'));
    expect(chat).toHaveAttribute('data-chat-state', 'unconfirmed');
    expect(screen.getByTestId('app-settings-runtime-chat-claude-acp')).toBeTruthy();
  });

  it('opens the ways to sign in only at the press, or when a chat sent the person for it, and once', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'login-needed')];
    native.invoke = async (command) => (command === 'acp_setup_plan' ? claudePlan('signIn') : null);
    const first = await renderPage();
    fireEvent.click(await screen.findByTestId('agents-chat-sign-in'));
    expect(screen.getByTestId('sign-in-ways')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('agents-chat-cancel'));
    expect(screen.queryByTestId('sign-in-ways')).toBeNull();
    first.unmount();
    signInOnAgentsPage('claude-acp');
    const second = await renderPage();
    expect(await screen.findByTestId('sign-in-ways')).toBeInTheDocument();
    second.unmount();
    await renderPage();
    await screen.findByTestId('agents-chat-sign-in');
    expect(screen.queryByTestId('sign-in-ways')).toBeNull();
  });

  it('signs out from the menu after one question, and answers in the chat\'s own row', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'ready')];
    let held = true;
    native.invoke = async (command) => {
      if (command === 'acp_setup_plan') return claudePlan(held ? 'none' : 'signIn');
      if (command === 'acp_reset_connection') { held = false; return [{ id: 'login', state: 'problem' }]; }
      return null;
    };
    await renderPage();
    fireEvent.click(await screen.findByTestId('agents-chat-menu'));
    fireEvent.click(screen.getByTestId('agent-setup-sign-out'));
    fireEvent.click(screen.getByTestId('agent-setup-sign-out-confirmed'));
    const chat = screen.getByTestId('agents-chat-state');
    await waitFor(() => expect(within(chat).getByTestId('agent-setup-removed')).toHaveTextContent(ko.agentSetup.signOut.done));
    await waitFor(() => expect(chat).toHaveAttribute('data-chat-state', 'signedOut'));
    fireEvent.click(screen.getByTestId('agents-chat-sign-in'));
    expect(within(chat).queryByTestId('agent-setup-removed'), 'said beside the sign-in that follows').toBeNull();
  });

  it('says why Remove was refused where it was pressed, and no longer why an install once failed', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'cli-missing')];
    native.invoke = async (command) => {
      if (command === 'acp_setup_plan') return { ...claudePlan('signIn'), steps: [{ kind: 'cli', version: '2.1.237', size: null, commands: [] }], lastFailure: { code: 'refused', server: 'npm', status: 403, detail: 'E403' } };
      if (command === 'acp_setup_remove') throw { code: 'busy', folder: 'shop', chatsEnded: false };
      return null;
    };
    await renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('403');
    fireEvent.click(screen.getByTestId('agents-chat-details'));
    fireEvent.click(screen.getByTestId('agent-setup-remove'));
    fireEvent.click(screen.getByTestId('agent-setup-remove-confirmed'));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('shop'));
    expect(screen.getByTestId('agents-chat-facts')).toContainElement(screen.getByRole('alert'));
  });

  it.each([
    ['with only the computer\'s own sign-in, says that chats use it and offers no Sign out', 'none', ko.agents.chat.terminalSignIn, ko.agentSetup.signOut.computerOnly],
    ['with one made in Atlas beside it, which chats use, reads as any signed-in chat with its menu', 'app', ko.agents.chat.ownSignIn, null],
    ['where the keychain does not say, names the computer\'s and offers Sign out', 'unknown', ko.agents.chat.ownSignIn, ko.agentSetup.signOut.computer],
  ] as const)('%s', async (_, signIn, under, sentence) => {
    const plan = claudePlan('none');
    native.invoke = async (command) => (command === 'acp_setup_plan' ? { ...plan, facts: { ...plan.facts, signIn: 'computer', removes: { ...plan.facts.removes, signIn } } } : null);
    await renderPage();
    const chat = await screen.findByTestId('agents-chat-state');
    await waitFor(() => expect(chat).toHaveAttribute('data-setup-phase', 'ready'));
    expect(chat).toHaveTextContent(under);
    expect(screen.queryAllByTestId('agent-setup-signed-in-by-computer').map((line) => line.textContent)).toEqual(sentence ? [sentence] : []);
    expect(screen.queryAllByTestId('agents-chat-menu')).toHaveLength(signIn === 'none' ? 0 : 1);
  });

  it('looks again when the setup finds Claude ready, and then offers Open chat', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'login-needed')];
    native.invoke = async (command) => {
      if (command !== 'acp_setup_plan') return null;
      detection.list = [runtime('claude-acp', 'Claude Agent', 'ready')];
      return claudePlan('none');
    };
    await renderPage();
    expect(await screen.findByTestId('app-settings-runtime-chat-claude-acp')).toBeTruthy();
    expect(screen.queryByTestId('agent-setup-card')).toBeNull();
  });

  describe('a setup the map asked for', () => {
    const toInstall = { ...claudePlan('signIn'), steps: [{ kind: 'cli', version: '2.1.237', size: null, commands: ['npm install'] }] };
    const plans = (answer: () => unknown) => { native.invoke = async (command) => (command === 'acp_setup_plan' ? answer() : null); };
    beforeEach(() => {
      detection.list = [runtime('claude-acp', 'Claude Agent', 'cli-missing'), runtime('codex-acp', 'Codex', 'ready')];
      selectOnAgentsPage('claude-acp');
      requestSetupSheet('claude-acp');
      plans(() => toInstall);
    });
    afterEach(() => {
      forgetSheetRequest();
      native.invoke = null;
    });

    it('opens the sheet on Claude, once', async () => {
      const first = await renderPage();
      expect(await screen.findByTestId('agent-setup-sheet')).toBeTruthy();
      first.unmount();
      await renderPage();
      await waitFor(() => expect(screen.getByTestId('agents-chat-state')).toHaveAttribute('data-setup-phase', 'offer'));
      expect(screen.queryByTestId('agent-setup-sheet')).toBeNull();
    });

    it.each(['the page', 'Claude'] as const)('forgets it when the person left %s before the sheet opened', async (left) => {
      plans(() => new Promise(() => undefined));
      const first = await renderPage();
      await screen.findByTestId('agents-chat-state');
      if (left === 'the page') first.unmount();
      else fireEvent.click(screen.getByTestId('agents-chat-row-codex-acp'));
      await act(async () => undefined);
      plans(() => toInstall);
      if (left === 'the page') await renderPage();
      else fireEvent.click(screen.getByTestId('agents-chat-row-claude-acp'));
      await waitFor(() => expect(screen.getByTestId('agents-chat-state')).toHaveAttribute('data-setup-phase', 'offer'));
      expect(screen.queryByTestId('agent-setup-sheet')).toBeNull();
    });

    it('forgets it when Claude needs no setup after all', async () => {
      detection.list = [runtime('claude-acp', 'Claude Agent', 'ready')];
      plans(() => claudePlan('none'));
      await renderPage();
      await screen.findByTestId('app-settings-runtime-chat-claude-acp');
      expect(renderHook(() => useSheetRequested('claude-acp')).result.current).toBe(false);
    });
  });

  it('says what starting a chat makes on disk only where a chat can start', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'cli-missing')];
    await renderPage();
    await screen.findByTestId('agents-chat-row-claude-acp');
    expect(screen.queryByTestId('app-settings-runtimes-disk-note')).toBeNull();
  });
});

describe('MCP tab', () => {
  it('lists every MCP config target in order', async () => {
    await renderPage();
    const mcp = await openMcpTab();
    expect([...mcp.querySelectorAll('[data-agent-row]')].map((row) => row.getAttribute('data-agent-row'))).toEqual([
      'claude-code',
      'codex',
      'cursor',
      'antigravity',
    ]);
    expect(screen.getByTestId('agents-row-codex')).toHaveAttribute('data-path-state', 'open');
  });

  it('never reads an uninstalled agent whose config file holds the entry as connected', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'cli-missing'), runtime('codex-acp', 'Codex', 'cli-missing')];
    folder.file = { codex: 'ready', 'claude-code': 'ready' };
    await renderPage();
    await openMcpTab();
    for (const id of ['claude-code', 'codex']) {
      fireEvent.click(screen.getByTestId(`agents-row-${id}`));
      const lane = await screen.findByTestId(`agents-lane-mcp-${id}`);
      expect(lane).toHaveAttribute('data-path-state', 'ready');
      expect(lane).toHaveTextContent(ko.agents.board.mcp.written.split('{agent}')[1]!.trim());
    }
  });

  it('says a written config waits for the agent to be installed, not for a restart', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'cli-missing')];
    folder.file = { 'claude-code': 'ready' };
    await renderPage();
    const mcp = await openMcpTab();
    expect(within(mcp).getByTestId('agents-row-claude-code')).toHaveTextContent('적어 둠 · Claude Code 설치하면 연결돼요');
  });

  it("offers Disconnect only for the .mcp.json that holds this folder's entry", async () => {
    folder.file = { codex: 'ready', 'claude-code': 'ready' };
    await renderPage();
    await openMcpTab();
    fireEvent.click(screen.getByTestId('agents-row-claude-code'));
    fireEvent.click(screen.getByRole('button', { name: '연결 끊기' }));
    expect(folder.disconnect).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('agents-row-codex'));
    expect(screen.queryByRole('button', { name: '연결 끊기' })).not.toBeInTheDocument();
  });

  it.each([
    ['other servers', { alone: false }, '그 항목만 빼고', true],
    ['nothing else', { alone: true }, '파일도 지워요', true],
    ['an entry edited by hand', { edited: true }, '직접 고쳤거나', true],
    ['the entry twice', { blocked: 'mcp-entry-twice' as const }, '두 번 적혀', false],
    ['the text of another file, as a link', { blocked: 'mcp-file-linked' as const }, '링크', false],
  ])('shows the entry on disk and what a press takes when the file holds %s', async (_what, change, said, offered) => {
    folder.file = { 'claude-code': 'ready' };
    folder.entry = { ...ENTRY, ...change };
    await renderPage();
    await openMcpTab();
    fireEvent.click(screen.getByTestId('agents-row-claude-code'));
    const lane = screen.getByTestId('agents-lane-mcp-claude-code');
    expect(within(lane).getByTestId('agents-mcp-entry')).toHaveTextContent(ENTRY.shown);
    expect(lane).toHaveTextContent(said);
    expect(within(lane).queryAllByRole('button', { name: '연결 끊기' })).toHaveLength(offered ? 1 : 0);
  });

  it('says a config with only other servers lacks this entry, and never offers to write over it', async () => {
    folder.file = { 'claude-code': 'noEntry' };
    await renderPage();
    await openMcpTab();
    fireEvent.click(screen.getByTestId('agents-row-claude-code'));
    const lane = screen.getByTestId('agents-lane-mcp-claude-code');
    expect(lane).toHaveTextContent('이 폴더의 항목 없음');
    expect(lane).toHaveTextContent('덮어쓰지 않아요');
    expect(within(lane).queryByRole('button', { name: /^Claude Code 연결/ })).not.toBeInTheDocument();
  });

  it('says the same of a Codex config, whose entry goes at the end of the file', async () => {
    folder.file = { codex: 'noEntry' };
    await renderPage();
    await openMcpTab();
    fireEvent.click(screen.getByTestId('agents-row-codex'));
    const lane = screen.getByTestId('agents-lane-mcp-codex');
    expect(lane).toHaveTextContent('이 폴더의 항목 없음');
    expect(lane).toHaveTextContent('파일 맨 끝에 넣으세요');
    expect(lane).not.toHaveTextContent('mcpServers');
  });

  it('never dates a read ahead of its own clock, and reads again when asked', async () => {
    folder.lastReadAt = Date.now() + 40_000;
    await renderPage();
    await openMcpTab();
    expect(screen.getByTestId('agents-folder-server')).toHaveTextContent('방금');
    expect(screen.getByTestId('agents-folder-server')).not.toHaveTextContent('후');
    const calls = detection.calls;
    fireEvent.click(screen.getByRole('button', { name: ko.agents.board.server.checkAgain }));
    expect(folder.readAgain).toHaveBeenCalledTimes(1);
    expect(detection.calls).toBe(calls + 1);
  });

  it('hands Cursor and Antigravity a config to copy and never a Connect press', async () => {
    await renderPage();
    await openMcpTab();
    for (const id of ['cursor', 'antigravity']) {
      fireEvent.click(screen.getByTestId(`agents-row-${id}`));
      const lane = await screen.findByTestId(`agents-lane-mcp-${id}`);
      expect(lane).toHaveAttribute('data-path-state', 'ready');
      expect(within(lane).getByTestId(`agents-lane-mcp-${id}-copy-config`)).toHaveTextContent(ko.agents.board.mcpAction.copyConfig);
      expect(within(lane).queryByRole('button', { name: new RegExp(ko.agents.board.mcpAction.connect) })).toBeNull();
    }
  });

  it('names the connect press by its agent and the file it writes', async () => {
    await renderPage();
    await openMcpTab();
    expect(
      screen.getByRole('button', {
        name: ko.agents.board.mcpAction.connectName.replace('{agent}', 'Claude Code').replace('{path}', '.mcp.json'),
      }),
    ).toHaveAttribute('data-primary-action');
  });

  it('says beside the server what it does and does not do', async () => {
    await renderPage();
    await openMcpTab();
    expect(screen.getByTestId('agent-connect-server-line')).toHaveTextContent(ko.agentConnect.serverLine);
  });
});

describe('three tabs, one at a time', () => {
  it('orders the tabs chat agents, MCP, models', async () => {
    await renderPage();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      ko.agents.workspace.agents,
      ko.agents.workspace.mcp,
      ko.agents.workspace.models,
    ]);
  });

  it('opens the MCP tab for a ?tab=mcp link', async () => {
    window.history.replaceState(null, '', '/ko/agents/?tab=mcp');
    await renderPage();
    expect(screen.getByRole('tab', { name: ko.agents.workspace.mcp })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByTestId('agents-mcp')).toBeInTheDocument();
  });

  it('lands a plain address on MCP for a folder no agent reads yet, and writes ?tab=agents to leave it', async () => {
    landing.tab = 'mcp';
    await renderPage();
    expect(screen.getByRole('tab', { name: ko.agents.workspace.mcp })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByTestId('agents-mcp')).toBeInTheDocument();
    expect(screen.getByText(ko.agents.mcp.lede)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: ko.agents.workspace.agents }));
    expect(await screen.findByTestId('agents-chat')).toBeInTheDocument();
    expect(window.location.search).toBe('?tab=agents');
  });

  it('asks detection nothing while the models tab is open', async () => {
    window.history.replaceState(null, '', '/ko/agents/?tab=models');
    await renderPage();
    expect(await screen.findByTestId('model-connections')).toBeInTheDocument();
    expect(detection.calls).toBe(0);
  });

  it('writes ?tab=models when the models tab is clicked and drops the landing keys', async () => {
    window.history.replaceState(null, '', '/ko/agents/?tab=mcp&mcp=connectors&install=abc');
    await renderPage();
    fireEvent.click(screen.getByRole('tab', { name: ko.agents.workspace.models }));
    expect(await screen.findByTestId('model-connections')).toBeInTheDocument();
    expect(window.location.search).toBe('?tab=models');
    expect(screen.getByText(ko.agents.models.lede)).toBeInTheDocument();
    expect(screen.queryByTestId('agents-mcp')).toBeNull();
  });

  it('owns the <main> landmark, focusable for skip to content', async () => {
    await renderPage();
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main');
    expect(main).toHaveAttribute('tabindex', '-1');
  });
});
