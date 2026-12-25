import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { CLAUDE_AFTER_THE_ANSWER, CLAUDE_HISTORY, CODEX_HISTORY } from '../../fixtures/acp-session-load';
import { createLibraryBridge } from '../../helpers/library-bridge';
import { ASKS } from '../../../src/features/acp-session/model/permissions/request-verdict';
import type { HostedVerdict } from '../../../src/shared/contract/acp';
import { LONGEST_LINE_BYTES, Trace, type Json } from './agent-protocol-trace';

/**
 * The goldens the Rust types of the agent protocol are held to (`agent-protocol`), recorded from the
 * page's client. No agent program runs here: the agent is the Library's stand-in or a script below.
 */
const GOLDENS = path.join(process.cwd(), 'src-tauri/crates/turn-engine/tests/goldens');
const REWRITE = 'ATLAS_WRITE_GOLDENS=1 pnpm exec vitest run tests/contract/agent-chat/agent-protocol-goldens.contract.test.ts';

const ROOT = '/work/launch';
const VAULT_SERVER = {
  name: 'atlas-vault', command: '/opt/atlas/ontology-atlas-mcp', args: [],
  env: [{ name: 'OATLAS_VAULT', value: ROOT }, { name: 'OATLAS_WRITE_CONSENT', value: 'on' }],
};
const CONNECTORS = [
  { name: 'tickets', command: '/opt/tickets/server', args: ['--stdio'], env: [{ name: 'TICKETS_TOKEN', __atlasSecretRef: 'connector:tickets:env:0' }] },
  { type: 'http', name: 'designs', url: 'https://designs.example/mcp', headers: [{ name: 'X-Team', value: 'atlas' }] },
];
const READS: HostedVerdict = { kind: 'reads', place: 'open-folder' };
const OPTIONS = [
  { optionId: 'allow-once', name: 'Yes', kind: 'allow_once' },
  { optionId: 'allow-with-updates', name: "Yes, and don't ask again", kind: 'allow_always' },
  { optionId: 'reject', name: 'No', kind: 'reject_once' },
];

/** The Library's stand-in agent, as the page's Library tests talk to it, up to an open conversation. */
async function withStandIn(options: Parameters<typeof createLibraryBridge>[0] = {}) {
  const trace = new Trace('atlas-vault');
  const bridge = createLibraryBridge({ root: ROOT, modes: [{ id: 'default', name: 'Default' }, { id: 'plan', name: 'Plan' }], ...options });
  const channel = bridge.register((payload) => trace.said((payload as { message: { line: string } }).message.line));
  await bridge.invoke('acp_start', { onEvent: { id: channel } });
  trace.agentHears = (line) => void bridge.invoke('acp_send', { line });
  await trace.call('initialize', (client) => client.initialize());
  await trace.call('session/new', (client) => client.newSession({ cwd: ROOT, mcpServers: [VAULT_SERVER], appendSystemPrompt: 'This folder is an Atlas map.' }));
  return { trace, bridge, sessionId: 'library-acp-session' };
}

function prompting(trace: Trace, sessionId: string, text: string) {
  const turn = trace.call('session/prompt', (client) => client.prompt(sessionId, [{ type: 'text', text }]));
  return async () => {
    await turn;
    await trace.settle();
  };
}

/** An agent of a few lines: `answers` holds each method's result, or a function of its request. */
function scripted(answers: Record<string, Json | ((request: Json) => Json | null)>, vaultMcpServerName?: string) {
  const trace = new Trace(vaultMcpServerName);
  trace.agentHears = (line) => {
    const request = JSON.parse(line) as Json;
    const answer = answers[String(request.method)];
    if (answer === undefined || request.id === undefined) return;
    const said = typeof answer === 'function' ? answer(request) : { result: answer };
    if (said) trace.said(JSON.stringify({ jsonrpc: '2.0', id: request.id, ...said }));
  };
  return trace;
}

const update = (value: Json, sessionId = 's1') => ({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: value } });
const asks = (id: unknown, toolCall: Json, options: readonly Json[] = OPTIONS) => ({
  jsonrpc: '2.0', id, method: 'session/request_permission', params: { sessionId: 's1', options, toolCall },
});

const CONVERSATIONS: Record<string, () => Promise<Trace>> = {
  'start': async () => {
    const trace = scripted({
      initialize: {
        protocolVersion: 1,
        agentCapabilities: { loadSession: true, promptCapabilities: { image: true, embeddedContext: true }, sessionCapabilities: { list: {}, systemPrompt: {} } },
        agentInfo: { name: 'stand-in', title: 'Stand-in', version: '1.0.0' },
        authMethods: [{ id: 'sign-in', name: 'Sign in', description: 'Open the program and sign in' }],
      },
      'session/list': { sessions: [
        { sessionId: 's0', cwd: ROOT, title: '무엇이 돈을 받나?', updatedAt: '2026-11-23T10:00:00.000Z' },
        { sessionId: 's00', cwd: ROOT, title: null },
      ], nextCursor: null },
      'session/new': {
        sessionId: 's1',
        models: { availableModels: [{ modelId: 'large', name: 'Large', description: 'For long work' }, { modelId: 'small', name: 'Small' }], currentModelId: 'large' },
        modes: { availableModes: [{ id: 'default', name: 'Default', _meta: { kind: 'ask' } }, { id: 'plan', name: 'Plan' }], currentModeId: 'default' },
      },
      'session/set_model': {},
      'session/set_mode': {},
    });
    await trace.call('initialize', (client) => client.initialize());
    await trace.call('session/list', (client) => client.listSessions(ROOT));
    await trace.call('session/new', (client) => client.newSession({
      cwd: ROOT, mcpServers: [VAULT_SERVER, ...CONNECTORS], appendSystemPrompt: 'This folder is an Atlas map.',
      meta: { claudeCode: { options: { sandbox: { enabled: true } } } },
    }));
    await trace.call('session/set_model', (client) => client.setModel('s1', 'small'));
    await trace.call('session/set_mode', (client) => client.setMode('s1', 'plan'));
    return trace;
  },
  'turn-allowed': async () => {
    const { trace, bridge, sessionId } = await withStandIn();
    trace.choice = 'allow';
    const ended = prompting(trace, sessionId, 'Write what the files say. 😀');
    await trace.settle();
    bridge.agent.think('Look at the source first.');
    bridge.agent.read();
    bridge.agent.wait();
    await trace.settle();
    bridge.agent.write();
    bridge.agent.finish();
    await ended();
    return trace;
  },
  'turn-refused': async () => {
    const { trace, bridge, sessionId } = await withStandIn({ filePermission: true });
    const ended = prompting(trace, sessionId, 'Write what the files say.');
    await trace.settle();
    bridge.agent.read();
    bridge.agent.wait();
    await trace.settle();
    bridge.agent.finish();
    await ended();
    return trace;
  },
  'turn-cancelled': async () => {
    const { trace, bridge, sessionId } = await withStandIn();
    trace.holdCard();
    const ended = prompting(trace, sessionId, 'Write what the files say.');
    await trace.settle();
    bridge.agent.read();
    bridge.agent.wait();
    await trace.settle();
    trace.cancelRequested = true;
    await trace.client.cancel(sessionId);
    await trace.answerCard(null);
    await ended();
    return trace;
  },
  'permission-answers': async () => {
    const trace = new Trace('atlas-vault');
    trace.choice = 'allow-once';
    await trace.say(asks(0, {
      toolCallId: 'toolu_1', status: 'pending', title: 'Edit capabilities/charge.md', kind: 'edit',
      rawInput: { file_path: `${ROOT}/capabilities/charge.md`, old_string: 'a', new_string: 'b' },
      content: [{ type: 'diff', path: `${ROOT}/capabilities/charge.md`, oldText: 'a', newText: 'b' }],
      locations: [{ path: `${ROOT}/capabilities/charge.md`, line: 3 }],
    }));
    trace.choice = 'allow-with-updates';
    await trace.say(asks('ask-2', { toolCallId: 'toolu_2', status: 'pending', title: 'pnpm test', name: 'Bash', kind: 'execute', content: [], rawInput: { command: 'pnpm test' } }));
    trace.choice = null;
    await trace.say(asks(3, { toolCallId: 'toolu_3', kind: 'fetch', content: [{ type: 'content', content: { type: 'text', text: 'Reach designs.example?' } }] }));
    // Without an option to refuse with, a refusal is `cancelled`.
    await trace.say(asks(4, { toolCallId: 'toolu_4', title: 'Reach designs.example', kind: 'fetch' }, OPTIONS.slice(0, 2)));
    await trace.say(asks(5, { toolCallId: 'toolu_5', title: 'An option of another kind' }, [{ optionId: 'here', kind: 'allow_session' }, { name: 'No id' }, OPTIONS[2]!]));
    return trace;
  },
  'permission-names': async () => {
    const trace = new Trace('atlas-vault');
    const READ = 'mcp__atlas-vault__list_concepts';
    const claude = (id: number, toolCall: Json) => trace.say(asks(id, { toolCallId: `toolu_${id}`, status: 'pending', content: [], ...toolCall }));
    // What names Atlas's own read, each allowed without a card.
    trace.verdict = READS;
    await claude(1, { name: READ, title: 'atlas-vault: list_concepts', kind: 'other', rawInput: { limit: 1 } });
    await claude(2, { _meta: { claudeCode: { toolName: READ } }, title: 'atlas-vault: list_concepts', kind: 'other', rawInput: { limit: 1 } });
    const targeted = (toolName: string) => [OPTIONS[2]!, OPTIONS[0]!, {
      ...OPTIONS[1]!, _meta: { permission: { changes: [{ type: 'policy_rule', ruleBehavior: 'allow', description: 'Every call', targets: [{ type: 'tool', toolName }] }] } },
    }];
    await trace.say(asks(3, { toolCallId: 'toolu_3', title: 'read_source', kind: 'read', rawInput: { path: 'sources/a.docx' } }, targeted('mcp__atlas-vault__read_source')));
    // What only looks like it, each a card.
    trace.verdict = ASKS;
    await claude(4, { name: 'Bash', title: READ, kind: 'execute', rawInput: { command: READ } });
    await claude(5, { title: READ, kind: 'execute', rawInput: { command: READ, cwd: ROOT } });
    await claude(6, { name: 'Bash', title: READ, kind: 'execute', rawInput: { command: 'rm -rf build' }, _meta: { claudeCode: { toolName: READ } } });
    await claude(7, { name: READ, title: 'atlas-vault: list_concepts', kind: 'other', rawInput: {}, _meta: { claudeCode: { toolName: READ, mcpServer: { name: 'atlas-vault', source: 'project' } } } });
    await trace.say(asks(8, { toolCallId: 'toolu_8', title: 'read_source', kind: 'read', rawInput: { path: '../secrets.txt' } }, targeted('mcp__atlas-vault__read_source')));
    await claude(9, { name: 'mcp__atlas-vault__patch_concept', title: 'atlas-vault: patch_concept', kind: 'other', rawInput: { slug: 'capabilities/auth' } });
    // Another program's read and edit of a file inside the folder: the first is allowed.
    trace.verdict = READS;
    await claude(10, { name: 'Read', title: 'Read notes.md', kind: 'read', rawInput: { file_path: `${ROOT}/notes.md` } });
    trace.verdict = ASKS;
    await claude(11, { name: 'Edit', title: 'Edit notes.md', kind: 'edit', rawInput: { file_path: `${ROOT}/notes.md` } });
    await claude(12, { title: 'Read notes.md', rawInput: { file_path: `${ROOT}/notes.md` } });
    // A `_meta` holding, beside what decides, a number or a depth that a strict reader refuses.
    const raw = (id: number, toolCall: string, options: string) => trace.say(`{"jsonrpc":"2.0","id":${id},"method":"session/request_permission","params":{"sessionId":"s1","toolCall":${toolCall},"options":${options}}}`);
    const plain = JSON.stringify(OPTIONS);
    const PROJECT = '"claudeCode":{"mcpServer":{"source":" project "}}';
    const deep = `${'{"a":'.repeat(200)}1${'}'.repeat(200)}`;
    await raw(13, `{"name":"${READ}","title":"atlas-vault: list_concepts","rawInput":{},"_meta":{"x":1e400,${PROJECT}}}`, plain);
    await raw(14, `{"name":"${READ}","title":"atlas-vault: list_concepts","rawInput":{},"_meta":{"x":${deep},${PROJECT}}}`, plain);
    await raw(15, `{"title":"${READ}","kind":"other","rawInput":{}}`,
      '[{"optionId":"allow","kind":"allow_once"},{"optionId":"always","kind":"allow_always","_meta":{"permission":{"changes":[{"x":1e400,"targets":[{"type":"tool","toolName":"Bash"}]}]}}}]');
    return trace;
  },
  'permission-correlated': async () => {
    const trace = new Trace('atlas-vault');
    trace.choice = 'allow';
    const told = (toolCallId: string, server: string, tool: string) => update({
      sessionUpdate: 'tool_call', toolCallId, kind: 'execute', title: `mcp.${server}.${tool}`, status: 'in_progress',
      rawInput: { server, tool, arguments: { slug: 'capabilities/acp-runtime', body: 'Updated.', expected_mtime: 123 } }, _meta: { is_mcp_tool_call: true },
    });
    const approval = (id: number, toolCallId: string) => ({
      jsonrpc: '2.0', id, method: 'session/request_permission', params: {
        sessionId: 's1', _meta: { is_mcp_tool_approval: true },
        toolCall: { toolCallId, kind: 'execute', status: 'pending', content: [{ type: 'content', content: { type: 'text', text: 'Edit concept capabilities/acp-runtime?' } }] },
        options: [{ kind: 'reject_once', name: 'Deny', optionId: 'reject' }, { kind: 'allow_once', name: 'Allow Once', optionId: 'allow' }],
      },
    });
    await trace.say(told('call-1', 'atlas-vault', 'patch_concept'));
    await trace.say(approval(81, 'call-1'));
    await trace.say(told('call-2', 'atlas-vault', 'list_concepts'));
    trace.verdict = READS;
    await trace.say(approval(82, 'call-2'));
    trace.verdict = ASKS;
    await trace.say(told('call-3', 'tickets', 'close_ticket'));
    await trace.say(approval(83, 'call-3'));
    // Nobody told of this call, so the page cannot say what would be allowed.
    await trace.say(approval(84, 'call-4'));
    return trace;
  },
  'permission-programs': async () => {
    const trace = new Trace('atlas-vault');
    // The ids and names the Claude adapter builds for leaving plan mode; `kind` as its request states it.
    trace.choice = 'exit-plan-default';
    await trace.say(asks(1, { toolCallId: 'toolu_1', name: 'ExitPlanMode', title: 'Ready to code?', kind: 'switch_mode', rawInput: { plan: '1. Read. 2. Write.' } }, [
      { optionId: 'exit-plan-default', name: 'Yes, manually approve edits', kind: 'allow_once' },
      { optionId: 'exit-plan-auto', name: 'Yes, and use auto mode', kind: 'allow_always' },
      { optionId: 'exit-plan-bypass', name: 'Yes, and bypass permissions', kind: 'allow_always' },
      { optionId: 'reject', name: 'No, keep planning', kind: 'reject_once' },
    ]));
    // The calls Codex asks about; the repository holds no source for their options.
    const CODEX = [{ kind: 'allow_once', optionId: 'accept', name: 'Accept' }, { kind: 'reject_once', optionId: 'decline', name: 'Decline' }];
    trace.choice = 'accept';
    await trace.say(asks(2, {
      toolCallId: 'c1', kind: 'execute', title: `cat ${ROOT}/wiki/a.md`, rawInput: { command: `cat ${ROOT}/wiki/a.md`, cwd: ROOT }, locations: [{ path: `${ROOT}/wiki/a.md` }],
    }, CODEX));
    trace.choice = null;
    await trace.say(asks(3, {
      toolCallId: 'patch-1', kind: 'edit', title: 'Edit files', locations: [{ path: `${ROOT}/wiki/a.md` }, { path: `${ROOT}/wiki/b.md` }, { path: `${ROOT}/wiki/a.md` }],
    }, CODEX));
    await trace.say(asks(4, {
      toolCallId: 'p1', kind: 'other', title: 'Additional sandbox permissions',
      rawInput: { permissions: { network: { enabled: true }, fileSystem: { write: [ROOT] } }, cwd: ROOT }, locations: [{ path: ROOT }],
    }, CODEX));
    return trace;
  },
  'odd-shapes': async () => {
    const trace = new Trace('atlas-vault');
    const asked = (id: string, params: string) => `{"jsonrpc":"2.0","id":${id},"method":"session/request_permission","params":${params}}`;
    // A member said twice: the last one stands, at every level.
    await trace.say(asked('1', '{"sessionId":"s0","sessionId":"s1","toolCall":{"title":"Read a.md","title":"Run it","kind":"read","kind":"execute","toolCallId":"t1"},'
      + '"options":[{"optionId":"no","optionId":"yes","kind":"allow_once"},{"optionId":"reject","kind":"reject_once"}]}'));
    // A kind that is no word is no kind, so the option is none.
    await trace.say(asked('2', '{"sessionId":"s1","toolCall":{"title":"Run it"},"options":[{"optionId":"a","kind":{"allow_once":null}},{"optionId":"","kind":"allow_once"},{"optionId":"reject","kind":"reject_once"}]}'));
    // A question in an entry that does not say what it is.
    await trace.say(asked('3', '{"sessionId":"s1","toolCall":{"content":[{"content":{"type":"text","text":" Apply this? "}}]},"options":[{"optionId":"reject","kind":"reject_once"}]}'));
    await trace.say(asked('4', '{"sessionId":"s1","toolCall":["t1"],"options":[]}'));
    await trace.say(asked('"half \\ud83d"', '{"sessionId":"s1","toolCall":{"title":"half \\ud83d"},"options":[]}'));
    await trace.say(update({ sessionUpdate: 'plan', entries: [['Read', 'high', 'completed']] }));
    await trace.say(`\uFEFF${JSON.stringify(update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'after a mark' } }))}`);
    for (const nothing of ['false', '0', '""', 'null']) {
      const ended = trace.call('session/prompt', (client) => client.prompt('s1', [{ type: 'text', text: 'Go on.' }]));
      const { id } = JSON.parse(trace.written.at(-1)!.slice(2)) as { id: number };
      await trace.say(`{"jsonrpc":"2.0","id":${id},"error":${nothing},"result":{"stopReason":"end_turn"}}`);
      await ended;
    }
    return trace;
  },
  'claude-history': async () => {
    const trace: Trace = scripted({
      initialize: { protocolVersion: 1, agentCapabilities: { loadSession: true, promptCapabilities: {} } },
      'session/load': () => {
        for (const told of CLAUDE_HISTORY) trace.said(JSON.stringify(update(told)));
        return { result: { modes: { availableModes: [{ id: 'default', name: 'Default' }], currentModeId: 'default' } } };
      },
    });
    await trace.call('initialize', (client) => client.initialize());
    await trace.call('session/load', (client) => client.loadSession({ sessionId: 's1', cwd: ROOT, mcpServers: [VAULT_SERVER], appendSystemPrompt: 'This folder is an Atlas map.' }));
    await trace.say(update(CLAUDE_AFTER_THE_ANSWER));
    return trace;
  },
  'codex-history': async () => {
    const trace: Trace = scripted({
      initialize: { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { systemPrompt: {} } } },
      'session/load': () => {
        for (const told of CODEX_HISTORY) trace.said(JSON.stringify(update(told)));
        return { result: null };
      },
    });
    await trace.call('initialize', (client) => client.initialize());
    await trace.call('session/load', (client) => client.loadSession({ sessionId: 's1', cwd: ROOT, appendSystemPrompt: 'This folder is an Atlas map.' }));
    return trace;
  },
  'agent-errors': async () => {
    const trace = scripted({
      'session/list': () => ({ error: { code: -32601, message: '"Method not found": session/list' } }),
      'session/new': () => ({ error: { code: -32000, message: 'Authentication required', data: { authMethods: ['sign-in'] } } }),
      'session/set_model': () => ({ error: { code: -32602, message: 'Invalid params' } }),
      'session/prompt': () => ({ error: { message: 'The provider is busy' } }),
    });
    await trace.call('session/list', (client) => client.listSessions(ROOT));
    await trace.call('session/new', (client) => client.newSession({ cwd: ROOT }));
    await trace.call('session/set_model', (client) => client.setModel('s1', 'large'));
    await trace.call('session/prompt', (client) => client.prompt('s1', [{ type: 'text', text: 'Go on.' }]));
    return trace;
  },
  'updates': async () => {
    const trace = new Trace();
    await trace.say(update({ sessionUpdate: 'plan', entries: [
      { content: 'Read the code', priority: 'high', status: 'completed' },
      { content: 'Write the page', priority: 'medium', status: 'in_progress' },
    ] }));
    await trace.say(update({ sessionUpdate: 'usage_update', used: 53_000, size: 200_000, cost: { amount: 0.045, currency: 'USD' } }));
    await trace.say(update({ sessionUpdate: 'usage_update', used: 53_000, _meta: { '_claude/rateLimit': { rateLimitType: 'five_hour', utilization: 0.4, resetsAt: 1_790_000_000 } } }));
    await trace.say(update({ sessionUpdate: 'current_mode_update', currentModeId: 'plan' }));
    await trace.say(update({ sessionUpdate: 'available_commands_update', availableCommands: [
      { name: 'compact', description: 'Shorten the conversation', input: { hint: 'what to keep' } }, { name: 'review' },
    ] }));
    await trace.say(update({ sessionUpdate: 'tool_call', toolCallId: 'toolu_1', title: 'Edit two files', kind: 'edit', status: 'in_progress',
      content: [
        { type: 'diff', path: `${ROOT}/new.md`, oldText: null, newText: '# New\n' },
        { type: 'diff', path: `${ROOT}/old.md`, oldText: 'a', newText: 'b' },
      ],
      locations: [{ path: `${ROOT}/new.md` }, { path: `${ROOT}/old.md`, line: 12 }] }));
    await trace.say(update({ sessionUpdate: 'tool_call_update', toolCallId: 'toolu_1', status: 'failed', rawOutput: { error: 'refused' }, content: [{ type: 'terminal', terminalId: 'term-1' }] }));
    return trace;
  },
  'unknown': async () => {
    const trace = new Trace();
    await trace.say(update({ sessionUpdate: 'moon_phase', phase: 'full', lit: 0.98 }));
    await trace.say(update({ sessionUpdate: 'agent_message_chunk', content: { type: 'hologram', text: 'Still words.' } }));
    await trace.say(update({ sessionUpdate: 'tool_call', toolCallId: 'toolu_1', kind: 'teleport', status: 'sleeping' }));
    await trace.say(update({ sessionUpdate: 'tool_call', toolCallId: 'toolu_2', title: 7, locations: [{ line: 3 }, { path: 'a.md', line: 'three' }], content: 'none' }));
    await trace.say(update({ note: 'no kind' }));
    await trace.say({ jsonrpc: '2.0', method: '_stand_in/heartbeat', params: { beat: 1 } });
    await trace.say({ jsonrpc: '2.0', id: 42, method: 'fs/write_text_file', params: { path: `${ROOT}/x.md`, content: 'x' } });
    await trace.say({ jsonrpc: '2.0', id: 999, result: {} });
    return trace;
  },
  'broken-lines': async () => {
    const trace = new Trace();
    const whole = JSON.stringify(update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'cut here' } }));
    await trace.say('stand-in 1.0.0 is listening');
    await trace.say(whole.slice(0, -20));
    await trace.say('');
    await trace.say('[]');
    await trace.say('"words"');
    await trace.say(whole.replace('cut here', '{{x*16777216}}'));
    // A program that cuts a text by UTF-16 units can leave half of an emoji.
    await trace.say(whole.replace('cut here', 'half \\ud83d and \\ud83d\\ude00'));
    await trace.say(whole.replace('cut here', 'and it goes on'));
    return trace;
  },
};

describe('the goldens of the agent protocol are what the page client says and reads today', () => {
  it('holds a golden for each recorded conversation and no other', () => {
    if (process.env.ATLAS_WRITE_GOLDENS) return;
    const held = readdirSync(GOLDENS).filter((name) => name.endsWith('.trace')).sort();
    expect(held).toEqual(Object.keys(CONVERSATIONS).map((name) => `${name}.trace`).sort());
  });

  it.each(Object.entries(CONVERSATIONS))('%s', async (name, record) => {
    const trace = await record();
    trace.client.dispose();
    const file = path.join(GOLDENS, `${name}.trace`);
    if (process.env.ATLAS_WRITE_GOLDENS) writeFileSync(file, trace.text());
    expect(trace.text(), `the page client no longer matches ${name}.trace; if that is meant: ${REWRITE}`).toBe(readFileSync(file, 'utf8'));
  });

  it.each([
    ['the app\'s line reader', 'src-tauri/crates/agent-hosting/src/acp/session/bounded_line.rs', 'MAX_LINE_BYTES'],
    ['the Rust types', 'src-tauri/crates/agent-protocol/src/limits.rs', 'LONGEST_LINE_BYTES'],
  ])('drops a line at the length %s does', (_whose, file, name) => {
    const factors = new RegExp(`const ${name}: usize = ([\\d* ]+);`, 'u').exec(readFileSync(path.join(process.cwd(), file), 'utf8'))?.[1];
    expect(factors?.split('*').reduce((bytes, factor) => bytes * Number(factor), 1)).toBe(LONGEST_LINE_BYTES);
  });

  it('holds no home folder and nothing that looks like a key', () => {
    const files = readdirSync(GOLDENS, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
    for (const name of files.map((entry) => path.relative(GOLDENS, path.join(entry.parentPath, entry.name)))) {
      const text = readFileSync(path.join(GOLDENS, name), 'utf8');
      expect(text, name).not.toMatch(/\/Users\/|\/home\/|[A-Z]:\\\\Users|\bsk-[A-Za-z0-9]|ghp_|Bearer /u);
      // A real program also sends who is signed in, and what they have left to use.
      if (name.startsWith('programs')) expect(text, name).not.toMatch(/[\w.]@[\w-]+\.\w|_?auth\/status_update|quota\/|rateLimit|https?:|\/private\/|toolu_|msg_|req_/u);
    }
  });
});
