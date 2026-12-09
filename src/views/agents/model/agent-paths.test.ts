import { describe, expect, it } from 'vitest';

import { AGENT_CLIENTS } from '@/entities/vault-session';
import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';

import {
  buildAgentRows,
  chatLaneOf,
  matchesShelfQuery,
  mcpLaneOf,
  pathStateOf,
  primaryActionOf,
  reachCount,
  rowLineOf,
  shelfOf,
  wireOf,
  type McpFacts,
  type RuntimeFacts,
} from './agent-paths';

function runtime(id: string, state: AcpRuntimeStatus['state'], extra: Partial<AcpRuntimeStatus> = {}): AcpRuntimeStatus {
  return {
    id,
    label: id,
    description: '',
    website: `https://example.test/${id}`,
    license: null,
    verified: true,
    icon: null,
    brandInk: null,
    launchKind: 'npx',
    state,
    cliPath: null,
    adapterPath: null,
    adapterPackage: null,
    isolated: true,
    installable: false,
    ...extra,
  };
}

const facts = (over: Partial<McpFacts> = {}): McpFacts => ({
  path: '.mcp.json',
  writable: true,
  file: 'missing',
  agentPresent: true,
  folderOpen: true,
  server: 'ready',
  ...over,
});

const runtimeFacts = (state: AcpRuntimeStatus['state'], over: Partial<RuntimeFacts> = {}): RuntimeFacts => ({
  id: 'claude-acp',
  state,
  isolated: true,
  installable: false,
  website: 'https://example.test',
  launchKind: 'npx',
  ...over,
});

describe('chat lane', () => {
  it.each([
    ['ready', true, { state: 'open', reason: 'ready', action: 'chat' }],
    ['login-needed', true, { state: 'ready', reason: 'signIn', action: 'signIn' }],
    ['login-unknown', false, { state: 'install', reason: 'checking', action: null }],
    ['login-unknown', true, { state: 'ready', reason: 'loginUnconfirmed', action: 'chat' }],
    ['cli-unknown', true, { state: 'install', reason: 'cantDetect', action: 'installGuide' }],
    ['cli-missing', true, { state: 'install', reason: 'install', action: 'installGuide' }],
    ['binary-missing', true, { state: 'install', reason: 'install', action: 'installGuide' }],
    ['node-missing', true, { state: 'install', reason: 'needsNode', action: 'check' }],
    ['uvx-missing', true, { state: 'install', reason: 'needsUv', action: 'check' }],
  ] as const)('%s (login checked: %s)', (state, loginChecked, lane) => {
    expect(chatLaneOf(runtimeFacts(state), loginChecked)).toEqual(lane);
  });

  it('never offers a chat for an installed runtime without the app-owned guard', () => {
    expect(chatLaneOf(runtimeFacts('ready', { isolated: false }), true)).toEqual({ state: 'none', reason: 'noInAppChat', action: null });
    expect(chatLaneOf(runtimeFacts('login-needed', { isolated: false }), true).state).toBe('none');
    expect(chatLaneOf(runtimeFacts('node-missing', { isolated: false }), true)).toEqual({ state: 'none', reason: 'noInAppChat', action: null });
  });

  it('points at MCP only where the row offers an MCP lane', () => {
    expect(chatLaneOf(runtimeFacts('ready', { id: 'gemini', isolated: false }), true, false).reason).toBe('noInAppChatYet');
    expect(pathStateOf(runtimeFacts('ready', { id: 'gemini', isolated: false }), null)).toMatchObject({
      chat: { reason: 'noInAppChatYet' },
      mcp: { reason: 'notOffered' },
    });
  });

  it('keeps Codex guarded by its session mode even when not isolated', () => {
    expect(chatLaneOf(runtimeFacts('ready', { id: 'codex-acp', isolated: false }), true).action).toBe('chat');
  });

  it('links a sign-in guide for a runtime the app cannot sign in itself', () => {
    expect(chatLaneOf(runtimeFacts('login-needed', { id: 'gemini' }), true).action).toBe('signInGuide');
  });

  it('offers the app install only for an installable, unguarded, missing CLI', () => {
    expect(chatLaneOf(runtimeFacts('cli-missing', { id: 'gemini', isolated: false, installable: true }), true).action).toBe('install');
    expect(chatLaneOf(runtimeFacts('binary-missing', { id: 'gemini', isolated: false, installable: true }), true).action).toBe('installGuide');
    expect(chatLaneOf(runtimeFacts('cli-missing', { website: null }), true).action).toBeNull();
  });

  it('draws a bar for an agent with no ACP entry', () => {
    expect(chatLaneOf(null, true)).toEqual({ state: 'none', reason: 'noAcp', action: null });
  });
});

describe('mcp lane', () => {
  it('is filled only when the file on disk holds the entry and the agent is on this computer', () => {
    expect(mcpLaneOf(facts({ file: 'ready' }))).toMatchObject({ state: 'open', reason: 'connected', action: null });
    expect(mcpLaneOf(facts({ file: 'ready', agentPresent: false }))).toEqual({
      state: 'ready',
      reason: 'written',
      action: null,
      path: '.mcp.json',
    });
  });

  it('is one press away while the file is absent, and checking until the folder is read', () => {
    expect(mcpLaneOf(facts())).toEqual({ state: 'ready', reason: 'missing', action: 'connect', path: '.mcp.json' });
    expect(mcpLaneOf(facts({ file: null }))).toMatchObject({ state: 'install', reason: 'checking', action: null });
  });

  it('hands over a config to paste for a file Atlas neither writes nor reads back, and never fills it', () => {
    const cursor = facts({ path: '.cursor/mcp.json', writable: false, file: null });
    expect(mcpLaneOf(cursor)).toEqual({ state: 'ready', reason: 'byHand', action: 'copyConfig', path: '.cursor/mcp.json' });
    expect(mcpLaneOf({ ...cursor, file: 'ready' }).state).toBe('ready');
  });

  it('offers a corrected copy instead of a write for a config that did not parse', () => {
    expect(mcpLaneOf(facts({ file: 'invalid' }))).toMatchObject({ state: 'ready', action: 'copyFix' });
  });

  it('is not offered without a folder or a runnable server, and waits while the server is asked for', () => {
    expect(mcpLaneOf(facts({ folderOpen: false }))).toMatchObject({ state: 'none', reason: 'noFolder', action: null });
    expect(mcpLaneOf(facts({ server: 'missing' }))).toMatchObject({ state: 'none', reason: 'noServer', action: null });
    expect(mcpLaneOf(facts({ server: 'pending' }))).toMatchObject({ state: 'install', reason: 'checking', action: null });
    expect(mcpLaneOf(null)).toMatchObject({ state: 'none', reason: 'notOffered', path: null });
  });
});

describe('wire', () => {
  it('is solid when either lane is open, dashed when one is a press away, absent otherwise', () => {
    expect(wireOf('open', 'ready')).toBe('solid');
    expect(wireOf('install', 'open')).toBe('solid');
    expect(wireOf('install', 'ready')).toBe('dashed');
    expect(wireOf('none', 'ready')).toBe('dashed');
    expect(wireOf('install', 'none')).toBeNull();
    expect(wireOf('install', 'install')).toBeNull();
  });

  it('follows from both lanes in pathStateOf', () => {
    expect(pathStateOf(runtimeFacts('ready', { isolated: false }), facts()).wire).toBe('dashed');
    expect(pathStateOf(runtimeFacts('cli-missing'), facts({ server: 'missing' })).wire).toBeNull();
  });
});

describe('rows', () => {
  const mcpFactsOf = (client: (typeof AGENT_CLIENTS)[number]) => {
    const { agentPresent: _present, ...rest } = facts({
      path: client.files[0]!,
      writable: client.id === 'codex' || client.id === 'claude-code',
      file: client.id === 'codex' ? 'ready' : client.id === 'claude-code' ? 'missing' : null,
    });
    return rest;
  };

  const runtimes = [
    runtime('claude-acp', 'ready', { label: 'Claude Agent' }),
    runtime('codex-acp', 'ready', { label: 'Codex', isolated: false }),
    runtime('gemini', 'ready', { label: 'Gemini CLI', isolated: false }),
    runtime('cursor', 'cli-missing', { label: 'Cursor' }),
    runtime('goose', 'cli-missing', { label: 'goose' }),
    runtime('amp-acp', 'login-needed', { label: 'Amp' }),
  ];
  const rows = buildAgentRows({ runtimes, clients: AGENT_CLIENTS, mcpFactsOf, loginChecked: true });

  it('draws every MCP target, then every other detected agent, and one row per product', () => {
    expect(rows.map((row) => row.id)).toEqual(['claude-code', 'codex', 'cursor', 'antigravity', 'gemini', 'amp-acp']);
    expect(rows[0]).toMatchObject({ label: 'Claude Code', runtime: { id: 'claude-acp' } });
    expect(rows.find((row) => row.id === 'antigravity')?.runtime).toBeNull();
  });

  it('reads every chat lane as detecting, and no written file as connected, until detection first answers', () => {
    const waiting = buildAgentRows({ runtimes: null, clients: AGENT_CLIENTS, mcpFactsOf, loginChecked: false });
    expect(waiting.map((row) => row.chat.reason)).toEqual(['detecting', 'detecting', 'detecting', 'detecting']);
    expect(waiting.map((row) => row.mcp.reason)).toEqual(['missing', 'written', 'byHand', 'byHand']);
    expect(reachCount(waiting)).toBe(0);
  });

  it('never counts an uninstalled agent as reaching the folder, whatever its config file holds', () => {
    const configured = (client: (typeof AGENT_CLIENTS)[number]) => ({ ...mcpFactsOf(client), file: 'ready' as const });
    const absent = buildAgentRows({
      runtimes: [runtime('claude-acp', 'cli-missing'), runtime('codex-acp', 'cli-missing')],
      clients: AGENT_CLIENTS,
      mcpFactsOf: configured,
      loginChecked: true,
    });
    expect(absent.slice(0, 2).map((row) => [row.chat.reason, row.mcp.reason, row.wire])).toEqual([
      ['install', 'written', 'dashed'],
      ['install', 'written', 'dashed'],
    ]);
    expect(reachCount(absent)).toBe(0);
  });

  it('counts the agents that reach the folder now by their solid wires', () => {
    expect(rows.map((row) => row.wire)).toEqual(['solid', 'solid', 'dashed', 'dashed', null, 'dashed']);
    expect(rows.find((row) => row.id === 'gemini')?.chat.reason).toBe('noInAppChatYet');
    expect(reachCount(rows)).toBe(2);
  });

  it('promotes one press: the first open chat, else the first connect', () => {
    expect(primaryActionOf(rows)).toEqual({ rowId: 'claude-code', lane: 'chat' });
    const noChat = buildAgentRows({ runtimes: [], clients: AGENT_CLIENTS, mcpFactsOf, loginChecked: true });
    expect(primaryActionOf(noChat)).toEqual({ rowId: 'claude-code', lane: 'mcp' });
    const nothing = buildAgentRows({ runtimes: [], clients: [], mcpFactsOf, loginChecked: true });
    expect(primaryActionOf(nothing)).toBeNull();
  });

  it('shelves everything without a row, featured names first', () => {
    const shelf = shelfOf(runtimes, rows);
    expect(shelf.agents.map((agent) => agent.id)).toEqual(['goose']);
    expect(shelf.featured).toBe(1);
    const wide = shelfOf([runtime('bob', 'cli-missing'), runtime('kimi', 'cli-missing'), runtime('gemini', 'cli-missing')], []);
    expect(wide.agents.map((agent) => agent.id)).toEqual(['gemini', 'kimi', 'bob']);
    expect(wide.featured).toBe(2);
  });

  it('finds a shelf agent by name, description or id', () => {
    const agent = { id: 'qwen-code', label: 'Qwen Code', description: 'Alibaba coding agent' };
    expect(matchesShelfQuery(agent, 'qwen')).toBe(true);
    expect(matchesShelfQuery(agent, 'ALIBABA')).toBe(true);
    expect(matchesShelfQuery(agent, '  ')).toBe(true);
    expect(matchesShelfQuery(agent, 'gemini')).toBe(false);
  });

  it('says one short line per row that the lanes do not repeat', () => {
    expect(rowLineOf('ready')).toBe('chatHere');
    expect(rowLineOf('noAcp')).toBe('mcpOnly');
    expect(rowLineOf('install')).toBe('notFound');
    expect(rowLineOf('needsNode')).toBe('cantRun');
    expect(rowLineOf('detecting')).toBe('detecting');
    expect(rowLineOf('noInAppChatYet')).toBe('terminalOnly');
  });
});
