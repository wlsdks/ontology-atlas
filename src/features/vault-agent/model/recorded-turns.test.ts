import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, it, vi } from 'vitest';

import type { LlmChatEcho, LlmChatScope } from '@/shared/lib/llm-connection/tauri-llm';
import { bridgeToolsFromSurface } from '@/tests/helpers/vault-agent-bridge-tools';

import { runTurn, startTurn, type AgentLoopDeps } from './agent-loop';
import { wrapUntrusted } from './agent-tools/agent-tool';
import {
  agentToolsFrom,
  createMcpToolExecutor,
  type McpTool,
  type McpToolReply,
} from './agent-tools/mcp-tool-executor';
import {
  AGENT_ROUND_CAP,
  CONSTRUCTION_ROUND_CAP,
  type AgentToolApproval,
  type AgentTurn,
  type ScreenContextSnapshot,
} from './agent-turn';
import { extractCitations } from './citation';
import { splitNextStep } from './next-step';
import { resolveProviderAdapter } from './providers';
import type { ProviderAdapter, ToolResultPayload, TurnAssembly, WireExchange } from './providers/provider-adapter';
import { formatScreenContextBlock } from './screen-context';
import { buildSystemPrompt } from './system-prompt';

/**
 * Records what the panel's API-key turn does today, as the goldens the Rust runner is proven
 * against: the adapters' bodies and parses, the citation and next-step split, and whole turns run
 * through the real loop and the real MCP tool executor with a scripted provider, server and gate.
 * Nothing here reaches a network, a key or the app's bridge. `ATLAS_WRITE_AGENT_TURN_GOLDENS=1`
 * writes the files; without it each file is compared byte for byte, and a difference names its case
 * and field.
 */

const GOLDEN_DIR = join(__dirname, '../../../../src-tauri/src/llm/agent_turn/goldens/typescript');
const WRITE = process.env.ATLAS_WRITE_AGENT_TURN_GOLDENS === '1';
const RECORDED_BY = 'src/features/vault-agent/model/recorded-turns.test.ts';

// ── Golden files ────────────────────────────────────────────────────────────────────────────────

interface GoldenCase {
  name: string;
  adapter?: string;
  provider?: string;
  [field: string]: unknown;
}

interface GoldenFile {
  about: string;
  recordedBy: string;
  markers: Record<string, string>;
  inputs?: Record<string, unknown>;
  cases: GoldenCase[];
}

/** A string JSON cannot carry to a strict reader (serde_json refuses a lone surrogate). */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const LONE_SURROGATE_MARKER =
  'A string holding a lone UTF-16 surrogate is written as {"$utf16": [code units]}: JSON readers outside JavaScript refuse such a string, and its exact code units are the behaviour.';

function serialize(golden: GoldenFile): string {
  const replacer = (_key: string, value: unknown) =>
    typeof value === 'string' && LONE_SURROGATE.test(value)
      ? { $utf16: Array.from({ length: value.length }, (_, index) => value.charCodeAt(index)) }
      : value;
  return `${JSON.stringify(golden, replacer, 2)}\n`;
}

function caseKey(entry: GoldenCase): string {
  return [entry.adapter ?? entry.provider, entry.name].filter(Boolean).join(' / ');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function excerpt(text: string, at: number): string {
  return JSON.stringify(text.slice(Math.max(0, at - 60), at + 60));
}

/** The first place two recorded values part, as a field path. */
function firstDifference(golden: unknown, now: unknown, path: string): string | null {
  if (Object.is(golden, now)) return null;
  if (typeof golden === 'string' && typeof now === 'string') {
    let at = 0;
    while (at < golden.length && golden[at] === now[at]) at += 1;
    return `${path} differs at character ${at}: golden ${excerpt(golden, at)}, now ${excerpt(now, at)}`;
  }
  if (Array.isArray(golden) && Array.isArray(now)) {
    for (let index = 0; index < Math.max(golden.length, now.length); index += 1) {
      const found = firstDifference(golden[index], now[index], `${path}[${index}]`);
      if (found) return found;
    }
    return null;
  }
  if (isPlainObject(golden) && isPlainObject(now)) {
    const goldenKeys = Object.keys(golden);
    const nowKeys = Object.keys(now);
    if (goldenKeys.join('\u0000') !== nowKeys.join('\u0000')) {
      return `${path} has keys [${goldenKeys.join(', ')}] in the golden and [${nowKeys.join(', ')}] now`;
    }
    for (const key of goldenKeys) {
      const found = firstDifference(golden[key], now[key], `${path}.${key}`);
      if (found) return found;
    }
    return null;
  }
  return `${path} is ${JSON.stringify(golden)} in the golden and ${JSON.stringify(now)} now`;
}

function describeDifference(golden: GoldenFile, now: GoldenFile): string {
  for (const key of new Set([...Object.keys(golden), ...Object.keys(now)])) {
    if (key === 'cases') continue;
    const found = firstDifference(
      (golden as unknown as Record<string, unknown>)[key],
      (now as unknown as Record<string, unknown>)[key],
      key,
    );
    if (found) return found;
  }
  const stored = new Map((golden.cases ?? []).map((entry) => [caseKey(entry), entry]));
  for (const entry of now.cases) {
    const key = caseKey(entry);
    const old = stored.get(key);
    if (!old) return `case "${key}" was recorded now but is not in the golden`;
    const found = firstDifference(old, entry, 'case');
    if (found) return `case "${key}": ${found}`;
    stored.delete(key);
  }
  const [gone] = stored.keys();
  if (gone !== undefined) return `case "${gone}" is in the golden but was not recorded now`;
  return (
    firstDifference(golden.cases.map(caseKey), now.cases.map(caseKey), 'case order') ??
    'the values are equal but the text is not (formatting)'
  );
}

/** Writes the golden, or compares with it; `required` names cases that must exist on both sides. */
function settle(file: string, golden: GoldenFile, required: readonly string[] = []): void {
  const keys = golden.cases.map(caseKey);
  const twice = keys.find((key, index) => keys.indexOf(key) !== index);
  if (twice) throw new Error(`${file}: two cases are keyed "${twice}"`);
  const unrecorded = required.filter((name) => !golden.cases.some((entry) => entry.name === name));
  if (unrecorded.length > 0) throw new Error(`${file}: nothing recorded the case ${unrecorded.join(', ')}`);

  const text = serialize(golden);
  const path = join(GOLDEN_DIR, file);
  if (WRITE) {
    mkdirSync(GOLDEN_DIR, { recursive: true });
    writeFileSync(path, text);
    return;
  }
  if (!existsSync(path)) {
    throw new Error(`${file} is not recorded; run this file with ATLAS_WRITE_AGENT_TURN_GOLDENS=1`);
  }
  const storedText = readFileSync(path, 'utf8');
  const stored = JSON.parse(storedText) as GoldenFile;
  const absent = required.filter((name) => !(stored.cases ?? []).some((entry) => entry.name === name));
  if (absent.length > 0) throw new Error(`${file}: the golden has no case ${absent.join(', ')}`);
  if (storedText === text) return;
  throw new Error(`${file}: ${describeDifference(stored, JSON.parse(text) as GoldenFile)}`);
}

// ── No network, no key ──────────────────────────────────────────────────────────────────────────

const networkAttempts: string[] = [];

beforeAll(() => {
  vi.stubGlobal('fetch', (input: unknown) => {
    networkAttempts.push(String(input));
    throw new Error('the recorder makes no network call');
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
  if (networkAttempts.length > 0) {
    throw new Error(`a recorded module reached for the network: ${networkAttempts.join(', ')}`);
  }
});

// ── Inputs ──────────────────────────────────────────────────────────────────────────────────────

/** Deep copy with every object's keys sorted, as `serde_json` without `preserve_order` hands it over. */
function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortedKeys(value[key])]),
  );
}

/**
 * The bridge's catalog as the WebView receives it: the surface files' tools in their order, each
 * schema re-serialized by `vault_agent_tools` through `serde_json::Value`, whose maps sort keys.
 */
const CATALOG: McpTool[] = bridgeToolsFromSurface().map((tool) => ({
  ...tool,
  inputSchema: sortedKeys(tool.inputSchema) as Record<string, unknown>,
}));
const TOOLS = agentToolsFrom(CATALOG);
const SYSTEM = buildSystemPrompt(null);
const LOCAL_MODEL = 'qwen3:8b';

type Provider = 'anthropic' | 'openai' | 'gemini' | 'local';

const NOTICE = (code: string) => `<notice:${code}>`;
const NOTICES: AgentLoopDeps['notices'] = {
  roundCap: NOTICE('roundCap'),
  noToolCall: ({ round, cap }) => `<notice:noToolCall round=${round} cap=${cap}>`,
  aborted: NOTICE('aborted'),
  networkFailed: NOTICE('networkFailed'),
  timedOut: NOTICE('timedOut'),
  rateLimited: NOTICE('rateLimited'),
  rejected: NOTICE('rejected'),
  auditBlocked: NOTICE('auditBlocked'),
  cloudModel: NOTICE('cloudModel'),
  cloudModelUnconfirmed: NOTICE('cloudModelUnconfirmed'),
  providerRefused: NOTICE('providerRefused'),
  failed: NOTICE('failed'),
};

const MARKERS: Record<string, string> = {
  '<turn-id>': 'The turn id `startTurn` mints from a module counter (`turn-<n>`), which depends on test order.',
  '<notice:KEY>':
    'The screen-language sentence of `vaultAgentPanel.notice.KEY`; the loop appends the vendor detail as ` (detail)`. noToolCall carries its round and cap.',
  '<logged-at>': "The echo's `loggedAt` clock value; the loop never reads it.",
  $utf16: LONE_SURROGATE_MARKER,
};

const FOCUSED: ScreenContextSnapshot = {
  focusedSlug: 'capabilities/vault-conversation-agent',
  focusedTitle: 'Vault conversation agent',
  focusedKind: 'capability',
  lenses: [],
  projectTitle: 'Ontology Atlas',
  visibleNodeCount: 47,
  recentChanges: [
    "docs(agents): give the spec-writer the owner's fifteen planning principles",
    'chore: point /download at v2.15.3',
  ],
};

const WHOLE_MAP: ScreenContextSnapshot = {
  focusedSlug: null,
  focusedTitle: null,
  focusedKind: null,
  lenses: [],
  projectTitle: 'Ontology Atlas',
  visibleNodeCount: 47,
  recentChanges: [],
};

const HANGUL_SCREEN: ScreenContextSnapshot = {
  ...FOCUSED,
  focusedTitle: '온톨로지 대화 에이전트',
  lenses: ['evidence'],
};

// ── This repository's concepts, as the server answers them ─────────────────────────────────────

interface Concept {
  uid: string;
  kind: string;
  title: string;
  domain?: string;
  path?: string;
  body: string;
}

const CONCEPTS: Record<string, Concept> = {
  'capabilities/vault-conversation-agent': {
    uid: '9ac6329c-6deb-4919-b464-5c197dd1a9fa',
    kind: 'capability',
    title: 'Vault conversation agent',
    domain: 'domains/agent-access',
    path: 'src/features/vault-agent/model/agent-loop.ts',
    body: "Atlas's own conversation over the open vault, calling a model with the person's key or a local model, and working the vault through the bundled MCP server's tools.",
  },
  'elements/llm-provider-adapter': {
    uid: 'e16aefe0-889e-4794-ade6-6fa4ab630640',
    kind: 'element',
    title: 'LLM provider adapter',
    domain: 'domains/agent-access',
    path: 'src/features/vault-agent/model/providers/provider-adapter.ts',
    body: 'Shapes cloud and local model requests and responses into a common form used by the vault conversation loop.',
  },
  'elements/agent-tool-catalog': {
    uid: '7cbf6b58-75b0-45d2-80f6-7f8d495ec09d',
    kind: 'element',
    title: 'Vault agent tool catalog',
    domain: 'domains/agent-access',
    path: 'src/shared/lib/llm-connection/tauri-vault-agent-tools.ts',
    body: 'The tools the app hands its own API-key agent: the bundled MCP server\'s construction profile plus `get_constellation`, so the agent and the server cannot describe different abilities.',
  },
  'elements/agent-system-prompt': {
    uid: 'dde7868c-9c6f-4fc2-9c97-e3588c74b52c',
    kind: 'element',
    title: 'Vault agent system prompt',
    domain: 'domains/agent-access',
    path: 'src/features/vault-agent/model/system-prompt.ts',
    body: 'The instruction Atlas gives its own agent, kept in code so it changes in the same commit as the schema it describes, and readable by the person in one click so nothing is hidden.',
  },
  'capabilities/mcp-tool-server': {
    uid: '292f0e3a-23a8-4bad-9f87-7a38e1f1a01c',
    kind: 'capability',
    title: 'MCP tool server',
    domain: 'domains/agent-access',
    path: 'src-tauri/crates/mcp-server/src/surface.rs',
    body: 'Serves canonical read and write tools over JSON-RPC and reports the discovery inventory and roots of each session.',
  },
  'capabilities/wiki-pages': {
    uid: 'c9f6fc1b-8321-47ce-bd51-78b1f1c1389f',
    kind: 'capability',
    title: 'Wiki pages',
    domain: 'domains/meaning-layer',
    path: 'src-tauri/crates/wiki-pages/src/page_check.rs',
    body: 'A second page format in the same folder for prose that must cite its sources, with required sections in a fixed order.',
  },
  'domains/agent-access': {
    uid: '6ab33364-56bc-46ab-a709-a36b5bf697ae',
    kind: 'domain',
    title: 'Agent access',
    body: 'The interfaces through which AI coding agents read the same reviewed meaning and propose changes to it as formal users.',
  },
  'domains/meaning-layer': {
    uid: '42c892c8-93de-4e30-bc97-43b506732635',
    kind: 'domain',
    title: 'Meaning layer',
    body: 'The reviewed record of what the codebase builds, held as Markdown files a person can read and a Git diff can show.',
  },
  'domains/code-evidence': {
    uid: '1fb4a663-aa24-4cfc-8e61-722261aa6b57',
    kind: 'domain',
    title: 'Code evidence',
    body: 'The link from a recorded meaning back to the source file that proves it, and the detection of drift.',
  },
  'domains/human-workbench': {
    uid: 'd065a996-0005-4df9-8240-f66590c2e2b8',
    kind: 'domain',
    title: 'Human workbench',
    body: 'The surfaces where a person inspects, challenges, corrects, accepts, or rejects a recorded meaning.',
  },
};

const DOMAINS = ['domains/agent-access', 'domains/meaning-layer', 'domains/code-evidence', 'domains/human-workbench'];

function conceptRow(slug: string, bodyOverride?: string) {
  const concept = CONCEPTS[slug];
  if (!concept) return { slug, ok: false, found: false, error: `Doc not found: ${slug}` };
  const body = bodyOverride ?? concept.body;
  return {
    ok: true,
    uid: concept.uid,
    slug,
    isNode: true,
    frontmatter: {
      uid: concept.uid,
      slug,
      kind: concept.kind,
      title: concept.title,
      ...(concept.domain ? { domain: concept.domain } : {}),
      ...(concept.path ? { path: concept.path } : {}),
    },
    body,
    bodyInfo: { chars: body.length, truncated: false },
    neighbors: { domain: concept.domain ?? null, elements: [], dependencies: [] },
  };
}

/** The text `get_concepts` answers for these slugs. */
function conceptsReply(slugs: readonly string[], bodyOverride?: string): string {
  return JSON.stringify({ concepts: slugs.map((slug) => conceptRow(slug, bodyOverride)) });
}

/** The text `list_concepts` answers, with the census every reply carries. */
function listReply(slugs: readonly string[], offset = 0): string {
  return JSON.stringify({
    census: {
      total: 47,
      byKind: { project: 1, domain: 4, capability: 24, element: 18 },
      referencedOnlyTotal: 0,
    },
    nodes: slugs.map((slug) => ({ slug, kind: CONCEPTS[slug]?.kind ?? 'capability', title: CONCEPTS[slug]?.title ?? slug })),
    offset,
    returned: slugs.length,
  });
}

// ── Provider answers ────────────────────────────────────────────────────────────────────────────

interface ScriptedCall {
  id: string;
  name: string;
  args: unknown;
}

/** One provider answer, in the vendor's own grammar, as the wire carries it. */
function answer(provider: Provider, text: string, calls: readonly ScriptedCall[] = []): string {
  if (provider === 'anthropic') {
    return JSON.stringify({
      id: 'msg_01RecordedTurn',
      type: 'message',
      role: 'assistant',
      model: 'claude-opus-5',
      content: [
        ...(text ? [{ type: 'text', text }] : []),
        ...calls.map((call) => ({ type: 'tool_use', id: call.id, name: call.name, input: call.args })),
      ],
      stop_reason: calls.length > 0 ? 'tool_use' : 'end_turn',
      usage: { input_tokens: 18240, output_tokens: 96 },
    });
  }
  if (provider === 'gemini') {
    return JSON.stringify({
      candidates: [
        {
          content: {
            role: 'model',
            parts: [
              ...(text ? [{ text }] : []),
              ...calls.map((call) => ({ functionCall: { name: call.name, args: call.args } })),
            ],
          },
          finishReason: 'STOP',
        },
      ],
      usageMetadata: { promptTokenCount: 18240, candidatesTokenCount: 96 },
    });
  }
  return JSON.stringify({
    id: 'chatcmpl-recorded',
    object: 'chat.completion',
    model: provider === 'local' ? LOCAL_MODEL : 'gpt-5.1',
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: text,
          ...(calls.length > 0
            ? {
                tool_calls: calls.map((call) => ({
                  id: call.id,
                  type: 'function',
                  function: { name: call.name, arguments: JSON.stringify(call.args) },
                })),
              }
            : {}),
        },
        finish_reason: calls.length > 0 ? 'tool_calls' : 'stop',
      },
    ],
  });
}

// ── Bodies ──────────────────────────────────────────────────────────────────────────────────────

interface RecordedExchange {
  /** The provider answer whose parsed assistant turn this exchange resends. */
  answer: string;
  toolResults: ToolResultPayload[];
  retry?: { expectedTool: string; instruction: string };
}

interface BodyInput {
  userText: string;
  screenContext: ScreenContextSnapshot;
  exchanges: RecordedExchange[];
  tools: 'all' | 'none';
}

function wireExchanges(adapter: ProviderAdapter, exchanges: readonly RecordedExchange[]): WireExchange[] {
  return exchanges.map((exchange) => ({
    assistant: adapter.parseResponse(exchange.answer).raw,
    toolResults: exchange.toolResults,
    ...(exchange.retry ? { retry: exchange.retry } : {}),
  }));
}

function assemblyFor(adapter: ProviderAdapter, model: string, input: BodyInput): TurnAssembly {
  return {
    model,
    system: SYSTEM,
    userText: input.userText,
    screenContextBlock: formatScreenContextBlock(input.screenContext),
    exchanges: wireExchanges(adapter, input.exchanges),
    tools: input.tools === 'all' ? TOOLS : [],
  };
}

const ADAPTERS: ReadonlyArray<{ name: string; provider: Provider; construction: boolean }> = [
  { name: 'anthropic', provider: 'anthropic', construction: false },
  { name: 'openai', provider: 'openai', construction: false },
  { name: 'gemini', provider: 'gemini', construction: false },
  { name: 'local', provider: 'local', construction: false },
  { name: 'local-construction', provider: 'local', construction: true },
];

function adapterOf(provider: Provider, construction = false): ProviderAdapter {
  const adapter = resolveProviderAdapter(provider, { construction });
  if (!adapter) throw new Error(`no adapter for ${provider}`);
  return adapter;
}

function modelOf(provider: Provider, construction = false): string {
  // As the panel chooses it: the address path's chosen model, or the vendor's default.
  return provider === 'local' ? LOCAL_MODEL : adapterOf(provider, construction).defaultModel;
}

const QUESTION = 'Which pieces does the vault conversation agent rely on to talk to a model?';
const PROOF_SLUGS = ['capabilities/vault-conversation-agent', 'elements/llm-provider-adapter'];

function readCall(provider: Provider): ScriptedCall {
  return {
    id: provider === 'anthropic' ? 'toolu_01GetConcepts' : provider === 'gemini' ? '' : 'call_get_concepts_1',
    name: 'get_concepts',
    args: { slugs: PROOF_SLUGS, body: 'full' },
  };
}

function okResult(provider: Provider): ToolResultPayload {
  return {
    id: provider === 'gemini' ? 'g0' : readCall(provider).id,
    name: 'get_concepts',
    content: wrapUntrusted(conceptsReply(PROOF_SLUGS)),
    isError: false,
  };
}

function errorResult(provider: Provider): ToolResultPayload {
  return {
    ...okResult(provider),
    content: wrapUntrusted('Doc not found: capabilities/vault-chat. Did you mean capabilities/vault-conversation-agent?'),
    isError: true,
  };
}

function bodySituations(provider: Provider): Array<{ name: string; input: BodyInput }> {
  const toolExchange: RecordedExchange = {
    answer: answer(provider, "I'll read the concept you are looking at first.", [readCall(provider)]),
    toolResults: [okResult(provider)],
  };
  return [
    { name: 'first-round', input: { userText: QUESTION, screenContext: FOCUSED, exchanges: [], tools: 'all' } },
    {
      name: 'after-one-tool-exchange',
      input: { userText: QUESTION, screenContext: FOCUSED, exchanges: [toolExchange], tools: 'all' },
    },
    {
      name: 'error-result-exchange',
      input: {
        userText: QUESTION,
        screenContext: FOCUSED,
        exchanges: [{ ...toolExchange, toolResults: [errorResult(provider)] }],
        tools: 'all',
      },
    },
    {
      name: 'retry-exchange',
      input: {
        userText: QUESTION,
        screenContext: FOCUSED,
        exchanges: [
          {
            answer: answer(provider, 'The agent uses a provider adapter.'),
            toolResults: [],
            retry: {
              expectedTool: 'get_concepts',
              instruction:
                'The required evidence read did not happen. Call get_concepts now. Do not answer or describe a plan.',
            },
          },
        ],
        tools: 'all',
      },
    },
    {
      name: 'closing-round-no-tools',
      input: { userText: QUESTION, screenContext: FOCUSED, exchanges: [toolExchange], tools: 'none' },
    },
    {
      name: 'hangul-question',
      input: {
        userText: '이 대화 에이전트는 모델과 이야기할 때 무엇에 기대나요?',
        screenContext: HANGUL_SCREEN,
        exchanges: [],
        tools: 'all',
      },
    },
    {
      name: 'emoji-question',
      input: {
        userText: 'Does the agent 🤖 cite what it read? 📚✅',
        screenContext: WHOLE_MAP,
        exchanges: [],
        tools: 'all',
      },
    },
  ];
}

/** The local adapter's own rules: a pinned read, a structure audit's candidates, a forced synthesis. */
function localSituations(): Array<{ name: string; input: BodyInput }> {
  const listCall: ScriptedCall = {
    id: 'call_list_concepts_1',
    name: 'list_concepts',
    args: { kind: 'domain', summary: true, limit: 12 },
  };
  const listExchange: RecordedExchange = {
    answer: answer('local', '', [listCall]),
    toolResults: [
      { id: listCall.id, name: 'list_concepts', content: wrapUntrusted(listReply(DOMAINS)), isError: false },
    ],
  };
  const detailExchange = (slugs: readonly string[], id: string): RecordedExchange => ({
    answer: answer('local', '', [{ id, name: 'get_concepts', args: { slugs, body: 'full' } }]),
    toolResults: [{ id, name: 'get_concepts', content: wrapUntrusted(conceptsReply(slugs)), isError: false }],
  });
  const emptyCensus: RecordedExchange = {
    answer: answer('local', '', [{ ...listCall, args: {} }]),
    toolResults: [
      {
        id: listCall.id,
        name: 'list_concepts',
        content: wrapUntrusted(
          JSON.stringify({ census: { total: 0, byKind: { domain: 0, capability: 0, element: 0 }, referencedOnlyTotal: 0 }, nodes: [] }),
        ),
        isError: false,
      },
    ],
  };
  const audit = 'Audit the ontology structure of this vault: is any bridge missing?';
  return [
    {
      name: 'structure-audit-first-read',
      input: { userText: audit, screenContext: WHOLE_MAP, exchanges: [], tools: 'all' },
    },
    {
      name: 'structure-audit-candidates',
      input: { userText: audit, screenContext: WHOLE_MAP, exchanges: [listExchange], tools: 'all' },
    },
    {
      name: 'synthesis-after-three-reads',
      input: {
        userText: audit,
        screenContext: WHOLE_MAP,
        exchanges: [
          listExchange,
          detailExchange(DOMAINS.slice(0, 2), 'call_get_concepts_2'),
          detailExchange(DOMAINS.slice(2), 'call_get_concepts_3'),
        ],
        tools: 'all',
      },
    },
    {
      name: 'synthesis-after-empty-census',
      input: { userText: 'Build me a first map.', screenContext: WHOLE_MAP, exchanges: [emptyCensus], tools: 'all' },
    },
  ];
}

function recordBodies(): GoldenFile {
  const cases: GoldenCase[] = [];
  for (const { name, provider, construction } of ADAPTERS) {
    const adapter = adapterOf(provider, construction);
    const model = modelOf(provider, construction);
    const situations = [...bodySituations(provider), ...(name === 'local' ? localSituations() : [])];
    for (const situation of situations) {
      cases.push({
        adapter: name,
        name: situation.name,
        model,
        system: 'panel',
        userText: situation.input.userText,
        screenContext: situation.input.screenContext,
        screenContextBlock: formatScreenContextBlock(situation.input.screenContext),
        exchanges: situation.input.exchanges,
        tools: situation.input.tools,
        body: adapter.buildBody(assemblyFor(adapter, model, situation.input)),
      });
    }
  }
  return {
    about:
      'The exact body string each panel adapter builds for one turn assembly. An exchange names the provider answer whose parsed assistant turn it resends; `tools` is the whole bridge catalog or none. The Compile adapter is recorded beside its tools, in compile-turns.json.',
    recordedBy: RECORDED_BY,
    markers: { $utf16: LONE_SURROGATE_MARKER },
    inputs: {
      systems: { panel: SYSTEM },
      toolOrder: TOOLS.map((tool) => tool.name),
      toolSchemas:
        "Each tool's input schema with every object's keys sorted, as `vault_agent_tools` serializes it to the WebView.",
    },
    cases,
  };
}

// ── Responses ───────────────────────────────────────────────────────────────────────────────────

interface ResponseCase {
  name: string;
  body: string;
}

const FLOAT_ARGS = '{"slugs":["capabilities/wiki-pages"],"limit":12.0,"weight":0.30000000000000004,"tiny":1e-7,"big":12345678901234567890,"zero":-0}';
const ESCAPED_TEXT = 'Caf\\u00e9 \\ud83d\\ude80 \\u2028 \\"quoted\\" \\u003cb\\u003e';

function anthropicResponses(): ResponseCase[] {
  return [
    { name: 'plain-text', body: answer('anthropic', 'The agent reads before it answers [[capabilities/vault-conversation-agent]].') },
    { name: 'one-tool-call', body: answer('anthropic', 'Reading it now.', [readCall('anthropic')]) },
    {
      name: 'several-tool-calls',
      body: answer('anthropic', '', [
        readCall('anthropic'),
        { id: 'toolu_02Backlinks', name: 'find_backlinks', args: { slug: 'elements/llm-provider-adapter' } },
      ]),
    },
    {
      name: 'missing-id',
      body: '{"content":[{"type":"tool_use","name":"get_concepts","input":{"slugs":["capabilities/wiki-pages"]}},{"type":"tool_use","id":"","name":"find_backlinks","input":{"slug":"capabilities/wiki-pages"}}],"stop_reason":"tool_use"}',
    },
    {
      name: 'arguments-not-json',
      body: '{"content":[{"type":"tool_use","id":"toolu_03","name":"get_concepts","input":"{\\"slugs\\":"}],"stop_reason":"tool_use"}',
    },
    {
      name: 'vendor-error-in-200',
      body: '{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}',
    },
    {
      name: 'refusal',
      body: '{"content":[{"type":"text","text":"I can\'t help with that."}],"stop_reason":"refusal"}',
    },
    { name: 'not-json', body: '<html><body>502 Bad Gateway</body></html>' },
    {
      name: 'pretty-printed',
      body: '{\n  "content": [\n    {\n      "type": "thinking",\n      "thinking": "",\n      "signature": "EqQBCgIYAhIM"\n    },\n    {\n      "type": "text",\n      "text": "Answer [[capabilities/wiki-pages]]."\n    }\n  ],\n  "stop_reason": "end_turn"\n}\n',
    },
    {
      name: 'escaped-unicode',
      body: `{"content":[{"type":"text","text":"${ESCAPED_TEXT}"},{"type":"tool_use","id":"toolu_04","name":"get_concepts","input":{"slugs":["wiki/caf\\u00e9"]}}],"stop_reason":"tool_use"}`,
    },
    {
      name: 'float-argument',
      body: `{"content":[{"type":"tool_use","id":"toolu_05","name":"list_concepts","input":${FLOAT_ARGS}}],"stop_reason":"tool_use"}`,
    },
    {
      name: 'integer-like-keys',
      body: '{"content":[{"type":"tool_use","id":"toolu_06","name":"patch_concept","input":{"slug":"capabilities/wiki-pages","patches":{"b":1,"2":"two","1":"one"}}}],"stop_reason":"tool_use"}',
    },
    { name: 'malformed-content', body: '{"content":[{"type":"text","text":42}],"stop_reason":"end_turn"}' },
  ];
}

function openaiResponses(provider: 'openai' | 'local'): ResponseCase[] {
  return [
    { name: 'plain-text', body: answer(provider, 'The agent reads before it answers [[capabilities/vault-conversation-agent]].') },
    { name: 'one-tool-call', body: answer(provider, '', [readCall(provider)]) },
    {
      name: 'several-tool-calls',
      body: answer(provider, 'Reading two.', [
        readCall(provider),
        { id: 'call_backlinks_2', name: 'find_backlinks', args: { slug: 'elements/llm-provider-adapter' } },
      ]),
    },
    {
      name: 'missing-id',
      body: '{"choices":[{"message":{"role":"assistant","content":null,"tool_calls":[{"type":"function","function":{"name":"get_concepts","arguments":"{\\"slugs\\":[\\"capabilities/wiki-pages\\"]}"}},{"id":"","type":"function","function":{"name":"find_backlinks","arguments":""}}]},"finish_reason":"tool_calls"}]}',
    },
    {
      name: 'arguments-not-json',
      body: '{"choices":[{"message":{"role":"assistant","content":"","tool_calls":[{"id":"call_bad","type":"function","function":{"name":"get_concepts","arguments":"{\\"slugs\\":"}},{"id":"call_obj","type":"function","function":{"name":"find_backlinks","arguments":{"slug":"x"}}}]},"finish_reason":"tool_calls"}]}',
    },
    {
      name: 'vendor-error-in-200',
      body: '{"error":{"message":"The server had an error while processing your request. Sorry about that!","type":"server_error","code":null}}',
    },
    {
      name: 'refusal',
      body: '{"choices":[{"message":{"role":"assistant","content":"","refusal":"I can\'t help with that."},"finish_reason":"content_filter"}]}',
    },
    { name: 'not-json', body: 'upstream connect error or disconnect/reset before headers' },
    {
      name: 'pretty-printed',
      body: '{\n  "choices": [\n    {\n      "index": 0,\n      "message": {\n        "role": "assistant",\n        "content": "Answer [[capabilities/wiki-pages]]."\n      },\n      "finish_reason": "stop"\n    }\n  ]\n}\n',
    },
    {
      name: 'escaped-unicode',
      body: `{"choices":[{"message":{"role":"assistant","content":"${ESCAPED_TEXT}","tool_calls":[{"id":"call_u","type":"function","function":{"name":"get_concepts","arguments":"{\\"slugs\\":[\\"wiki/caf\\\\u00e9\\"]}"}}]},"finish_reason":"tool_calls"}]}`,
    },
    {
      name: 'float-argument',
      body: `{"choices":[{"message":{"role":"assistant","content":"","tool_calls":[{"id":"call_f","type":"function","function":{"name":"list_concepts","arguments":${JSON.stringify(FLOAT_ARGS)}}}]},"finish_reason":"tool_calls"}]}`,
    },
    {
      name: 'integer-like-keys',
      body: '{"choices":[{"message":{"role":"assistant","content":"","tool_calls":[{"id":"call_k","type":"function","function":{"name":"patch_concept","arguments":"{\\"slug\\":\\"capabilities/wiki-pages\\",\\"patches\\":{\\"b\\":1,\\"2\\":\\"two\\",\\"1\\":\\"one\\"}}"}}],"extra":{"b":1,"2":"two","1":"one"}},"finish_reason":"tool_calls"}]}',
    },
    { name: 'malformed-content', body: '{"choices":[{"message":{"role":"assistant","content":["parts"]},"finish_reason":"stop"}]}' },
  ];
}

function geminiResponses(): ResponseCase[] {
  return [
    { name: 'plain-text', body: answer('gemini', 'The agent reads before it answers [[capabilities/vault-conversation-agent]].') },
    { name: 'one-tool-call', body: answer('gemini', '', [readCall('gemini')]) },
    {
      name: 'several-tool-calls',
      body: answer('gemini', 'Reading two.', [
        readCall('gemini'),
        { id: '', name: 'find_backlinks', args: { slug: 'elements/llm-provider-adapter' } },
      ]),
    },
    {
      name: 'missing-id',
      body: '{"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"get_concepts"}}]},"finishReason":"STOP"}]}',
    },
    {
      name: 'arguments-not-json',
      body: '{"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"get_concepts","args":"{\\"slugs\\":"}}]},"finishReason":"STOP"}]}',
    },
    {
      name: 'vendor-error-in-200',
      body: '{"error":{"code":503,"message":"The model is overloaded. Please try again later.","status":"UNAVAILABLE"}}',
    },
    { name: 'refusal', body: '{"promptFeedback":{"blockReason":"SAFETY"}}' },
    { name: 'refusal-in-candidate', body: '{"candidates":[{"content":{"role":"model","parts":[]},"finishReason":"SAFETY"}]}' },
    { name: 'not-json', body: '' },
    {
      name: 'pretty-printed',
      body: '{\n  "candidates": [\n    {\n      "content": {\n        "parts": [\n          {\n            "text": "Answer [[capabilities/wiki-pages]]."\n          },\n          {\n            "functionCall": {\n              "name": "find_backlinks",\n              "args": {\n                "slug": "capabilities/wiki-pages"\n              }\n            }\n          }\n        ],\n        "role": "model"\n      },\n      "finishReason": "STOP",\n      "index": 0\n    }\n  ],\n  "usageMetadata": {\n    "promptTokenCount": 18240\n  },\n  "modelVersion": "gemini-2.5-pro"\n}\n',
    },
    {
      name: 'escaped-unicode',
      body: `{"candidates":[{"content":{"role":"model","parts":[{"text":"${ESCAPED_TEXT}"},{"functionCall":{"name":"get_concepts","args":{"slugs":["wiki/caf\\u00e9"]}}}]},"finishReason":"STOP"}]}`,
    },
    {
      name: 'float-argument',
      body: `{"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"list_concepts","args":${FLOAT_ARGS}}}]},"finishReason":"STOP"}]}`,
    },
    {
      name: 'integer-like-keys',
      body: '{"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"patch_concept","args":{"slug":"capabilities/wiki-pages","patches":{"b":1,"2":"two","1":"one"}}}}]},"finishReason":"STOP"}]}',
    },
    { name: 'malformed-content', body: '{"candidates":[{"content":{"role":"model","parts":{"text":"not a list"}}}]}' },
  ];
}

// ── The local adapter's review rules ────────────────────────────────────────────────────────────

interface ReviewCase {
  name: string;
  rule: string;
  userText: string;
  screenContext: ScreenContextSnapshot;
  exchanges: RecordedExchange[];
  response: string;
}

function localReviewCases(): ReviewCase[] {
  const listCall: ScriptedCall = { id: 'call_list_1', name: 'list_concepts', args: { kind: 'domain', summary: true, limit: 12 } };
  const listExchange: RecordedExchange = {
    answer: answer('local', '', [listCall]),
    toolResults: [{ id: listCall.id, name: 'list_concepts', content: wrapUntrusted(listReply(DOMAINS)), isError: false }],
  };
  const detail = (slugs: readonly string[], id = 'call_detail_1'): RecordedExchange => ({
    answer: answer('local', '', [{ id, name: 'get_concepts', args: { slugs, body: 'full' } }]),
    toolResults: [{ id, name: 'get_concepts', content: wrapUntrusted(conceptsReply(slugs)), isError: false }],
  });
  const proofRead = detail(PROOF_SLUGS);
  const retried = (expectedTool: string): RecordedExchange => ({
    answer: answer('local', 'An earlier answer.'),
    toolResults: [],
    retry: { expectedTool, instruction: `An earlier ${expectedTool} correction.` },
  });
  const text = (value: string) => answer('local', value);
  const audit = 'Audit the ontology structure: is a bridge missing?';
  const koreanAudit = '이 볼트의 구조를 감사해줘';
  const base = { screenContext: WHOLE_MAP };
  const focused = { screenContext: FOCUSED };
  return [
    // Which read is forced: a focused screen pins get_concepts, the whole map list_concepts.
    { name: 'forced-read-focused-answered-in-prose', rule: 'forced-read', userText: QUESTION, ...focused, exchanges: [], response: text('It uses an adapter.') },
    { name: 'forced-read-focused-called', rule: 'forced-read', userText: QUESTION, ...focused, exchanges: [], response: answer('local', '', [readCall('local')]) },
    { name: 'forced-read-whole-map-wrong-tool', rule: 'forced-read', userText: QUESTION, ...base, exchanges: [], response: answer('local', '', [readCall('local')]) },
    { name: 'forced-read-already-retried', rule: 'forced-read', userText: QUESTION, ...base, exchanges: [retried('list_concepts')], response: text('Still prose.') },
    {
      name: 'forced-read-near-miss-focus-opens-with-parenthesis',
      rule: 'forced-read',
      userText: QUESTION,
      screenContext: { ...FOCUSED, focusedSlug: '(unsaved concept)' },
      exchanges: [],
      response: answer('local', '', [{ id: 'call_l', name: 'list_concepts', args: {} }]),
    },
    // The structure-audit pattern and its argument checks.
    { name: 'audit-english-list-arguments-right', rule: 'structure-audit', userText: audit, ...base, exchanges: [], response: answer('local', '', [listCall]) },
    { name: 'audit-korean-list-arguments-wrong', rule: 'structure-audit', userText: koreanAudit, ...base, exchanges: [], response: answer('local', '', [{ ...listCall, args: { kind: 'domain', summary: true, limit: 20 } }]) },
    { name: 'audit-fanout-word', rule: 'structure-audit', userText: 'Which node has the largest fanout?', ...base, exchanges: [], response: answer('local', '', [{ ...listCall, args: {} }]) },
    { name: 'audit-near-miss-infrastructure', rule: 'structure-audit', userText: 'Which infrastructure does the agent need?', ...base, exchanges: [], response: answer('local', '', [{ ...listCall, args: {} }]) },
    { name: 'audit-near-miss-plain-question', rule: 'structure-audit', userText: 'What does the payment flow do?', ...base, exchanges: [], response: answer('local', '', [{ ...listCall, args: {} }]) },
    {
      name: 'audit-candidates-all-requested',
      rule: 'structure-audit',
      userText: audit,
      ...base,
      exchanges: [listExchange],
      response: answer('local', '', [{ id: 'call_d', name: 'get_concepts', args: { slugs: DOMAINS, body: 'full' } }]),
    },
    {
      name: 'audit-candidates-one-missing',
      rule: 'structure-audit',
      userText: audit,
      ...base,
      exchanges: [listExchange],
      response: answer('local', '', [{ id: 'call_d', name: 'get_concepts', args: { slugs: DOMAINS.slice(1), body: 'full' } }]),
    },
    {
      name: 'audit-candidates-excerpt-body',
      rule: 'structure-audit',
      userText: audit,
      ...base,
      exchanges: [listExchange],
      response: answer('local', '', [{ id: 'call_d', name: 'get_concepts', args: { slugs: DOMAINS, body: 'excerpt' } }]),
    },
    // Evidence consistency: a census kind the answer denies, or a bridge verdict on narrow evidence.
    {
      name: 'consistency-denies-capabilities',
      rule: 'evidence-consistency',
      userText: audit,
      ...base,
      exchanges: [listExchange, detail(DOMAINS.slice(0, 1), 'call_d2'), detail(DOMAINS.slice(1, 2), 'call_d3')],
      response: text('There are no capabilities in [[domains/agent-access]].'),
    },
    {
      name: 'consistency-denies-elements-in-korean',
      rule: 'evidence-consistency',
      userText: koreanAudit,
      ...base,
      exchanges: [listExchange, detail(DOMAINS.slice(0, 1), 'call_d2'), detail(DOMAINS.slice(1, 2), 'call_d3')],
      response: text('[[domains/agent-access]] 아래에는 요소가 정의되지 않았어요.'),
    },
    {
      name: 'consistency-near-miss-elementary',
      rule: 'evidence-consistency',
      userText: audit,
      ...base,
      exchanges: [listExchange, detail(DOMAINS.slice(0, 1), 'call_d2'), detail(DOMAINS.slice(1, 2), 'call_d3')],
      response: text('An elementary reading of [[domains/agent-access]] finds none missing.'),
    },
    {
      name: 'consistency-bridge-not-needed-on-two-rows',
      rule: 'evidence-consistency',
      userText: audit,
      ...base,
      exchanges: [listExchange, detail(DOMAINS.slice(0, 2), 'call_d2')],
      response: text('A bridge is not needed between [[domains/agent-access]] and [[domains/meaning-layer]].'),
    },
    {
      name: 'consistency-near-miss-bridge-may-be-needed',
      rule: 'evidence-consistency',
      userText: audit,
      ...base,
      exchanges: [listExchange, detail(DOMAINS.slice(0, 2), 'call_d2')],
      response: text('A bridge may be needed; [[domains/agent-access]] alone does not settle it.'),
    },
    {
      name: 'consistency-already-retried',
      rule: 'evidence-consistency',
      userText: audit,
      ...base,
      exchanges: [listExchange, detail(DOMAINS.slice(0, 1), 'call_d2'), detail(DOMAINS.slice(1, 2), 'call_d3'), retried('evidence-consistency')],
      response: text('There are no capabilities in [[domains/agent-access]].'),
    },
    // The answer's language for a Korean question.
    { name: 'language-korean-answered-in-english', rule: 'response-language', userText: '이 에이전트는 무엇을 읽나요?', ...focused, exchanges: [proofRead], response: text('It reads [[capabilities/vault-conversation-agent]].') },
    { name: 'language-korean-answered-in-korean', rule: 'response-language', userText: '이 에이전트는 무엇을 읽나요?', ...focused, exchanges: [proofRead], response: text('[[capabilities/vault-conversation-agent]]를 읽어요.') },
    { name: 'language-near-miss-jamo-only', rule: 'response-language', userText: '이 에이전트는 무엇을 읽나요?', ...focused, exchanges: [proofRead], response: text('ㅇㅋ [[capabilities/vault-conversation-agent]]') },
    { name: 'language-already-retried', rule: 'response-language', userText: '이 에이전트는 무엇을 읽나요?', ...focused, exchanges: [proofRead, retried('response-language')], response: text('Still English.') },
    // A verified citation of a concept read in detail.
    { name: 'citation-exact', rule: 'verified-citation', userText: QUESTION, ...focused, exchanges: [proofRead], response: text('It rests on [[elements/llm-provider-adapter]].') },
    { name: 'citation-tail-only', rule: 'verified-citation', userText: QUESTION, ...focused, exchanges: [proofRead], response: text('It rests on [[llm-provider-adapter]].') },
    { name: 'citation-none', rule: 'verified-citation', userText: QUESTION, ...focused, exchanges: [proofRead], response: text('It rests on the provider adapter.') },
    { name: 'citation-already-retried', rule: 'verified-citation', userText: QUESTION, ...focused, exchanges: [proofRead, retried('verified-citation')], response: text('Still uncited.') },
    { name: 'citation-no-detail-read', rule: 'verified-citation', userText: QUESTION, ...focused, exchanges: [listExchange], response: text('No citation here.') },
    { name: 'citation-after-an-errored-read', rule: 'verified-citation', userText: QUESTION, ...focused, exchanges: [{ ...proofRead, toolResults: [{ ...proofRead.toolResults[0]!, isError: true }] }, detail(PROOF_SLUGS, 'call_detail_2')], response: text('No citation here.') },
  ];
}

function recordResponses(): GoldenFile {
  const cases: GoldenCase[] = [];
  const families: Array<[string, Provider, ResponseCase[]]> = [
    ['anthropic', 'anthropic', anthropicResponses()],
    ['openai', 'openai', openaiResponses('openai')],
    ['gemini', 'gemini', geminiResponses()],
    ['local', 'local', openaiResponses('local')],
  ];
  for (const [name, provider, responses] of families) {
    const adapter = adapterOf(provider);
    for (const response of responses) {
      const parsed = adapter.parseResponse(response.body);
      cases.push({
        adapter: name,
        name: response.name,
        body: response.body,
        parsed,
        resentAssistant: JSON.stringify(parsed.raw),
      });
    }
  }
  const local = adapterOf('local');
  for (const review of localReviewCases()) {
    const assembly = assemblyFor(local, LOCAL_MODEL, {
      userText: review.userText,
      screenContext: review.screenContext,
      exchanges: review.exchanges,
      tools: 'all',
    });
    const parsed = local.parseResponse(review.response);
    cases.push({
      adapter: 'local-review',
      name: review.name,
      rule: review.rule,
      userText: review.userText,
      screenContextBlock: assembly.screenContextBlock,
      exchanges: review.exchanges,
      response: review.response,
      verdict: local.reviewResponse?.(assembly, parsed) ?? null,
    });
  }
  return {
    about:
      "Provider answers and what each panel adapter makes of them: the normalized response and the assistant turn as the next body resends it. `local-review` cases are the local adapter's `reviewResponse` verdict for each rule, at least three inputs a pattern with one near miss. The Compile adapter's answers and verdicts are in compile-turns.json.",
    recordedBy: RECORDED_BY,
    markers: { $utf16: LONE_SURROGATE_MARKER },
    cases,
  };
}

// ── Citations and the next step ─────────────────────────────────────────────────────────────────

function recordCitations(): GoldenFile {
  const cases: Array<{ name: string; text: string; readSlugs: string[] }> = [
    { name: 'keeps-read-slugs', text: '[[capabilities/payment]] 는 [[capabilities/refund]] 와 이어져 있어요.', readSlugs: ['capabilities/payment', 'capabilities/refund'] },
    { name: 'never-read-is-fabricated', text: '[[capabilities/imaginary]] 를 보세요.', readSlugs: ['capabilities/payment'] },
    { name: 'last-segment-recovers', text: '[[payment]] 를 고쳐요.', readSlugs: ['capabilities/payment'] },
    { name: 'read-but-unmarked-is-uncited', text: '제 생각에는 이렇습니다.', readSlugs: ['capabilities/payment'] },
    { name: 'nothing-read-is-unread', text: '제 생각에는 이렇습니다.', readSlugs: [] },
    { name: 'inline-markdown-stripped', text: '**증거가 없는 기능(`capability`):**\n\n`capabilities/checkout` 을 보세요.', readSlugs: ['capabilities/checkout'] },
    { name: 'code-fence-untouched', text: '```\nkind: capability\n```', readSlugs: [] },
    { name: 'empty-paragraphs-dropped', text: '첫 문단.\n\n\n둘째 문단 [[a]].', readSlugs: ['a'] },
    { name: 'repeat-counted-once', text: '[[a]] 와 [[a]].', readSlugs: ['a'] },
    { name: 'slug-tail-match', text: 'The loop leans on [[llm-provider-adapter]] and [[vault-conversation-agent]].', readSlugs: PROOF_SLUGS },
    {
      name: 'dropped-citation',
      text: 'Read [[capabilities/vault-conversation-agent]].\n\nNever read [[elements/agent-undo-store]] nor [[ capabilities/vault-conversation-agent ]].',
      readSlugs: ['capabilities/vault-conversation-agent'],
    },
    {
      name: 'fenced-block',
      text: 'Before the fence **bold** and `code`.\n\n```ts\nconst x = `**kept**`; // [[capabilities/wiki-pages]]\n\n**still kept**\n```\n\nAfter the fence **bold** [[capabilities/wiki-pages]].',
      readSlugs: ['capabilities/wiki-pages'],
    },
    { name: 'tail-collision-last-wins', text: 'Which one is [[payment]]?', readSlugs: ['capabilities/payment', 'elements/payment'] },
    { name: 'whitespace-only-read-slugs', text: 'See [[a]].', readSlugs: [' ', ' a '] },
    { name: 'windows-line-endings', text: 'One [[a]].\r\n\r\nTwo.', readSlugs: ['a'] },
    { name: 'emoji-and-hangul', text: '🤖 에이전트는 [[capabilities/vault-conversation-agent]]를 읽어요 ✅', readSlugs: ['capabilities/vault-conversation-agent'] },
  ];
  return {
    about: '`extractCitations(text, readSlugs)`: paragraphs with the citations kept, the grounding, and the dropped names.',
    recordedBy: RECORDED_BY,
    markers: { $utf16: LONE_SURROGATE_MARKER },
    cases: cases.map((entry) => ({ ...entry, result: extractCitations(entry.text, entry.readSlugs) })),
  };
}

function recordNextSteps(): GoldenFile {
  const cases: Array<{ name: string; text: string }> = [
    { name: 'splits-last-next-line', text: '「결제 처리」 정의를 이렇게 제안해요.\n\nNEXT: 「환불」과 「정산」 사이 연결을 살펴줘' },
    { name: 'no-marker', text: '그냥 답이에요.' },
    { name: 'next-mid-body-ignored', text: 'NEXT: 라고 적힌 문서를 찾았어요.\n\n그 문서는 낡았어요.' },
    { name: 'citation-reduced-to-name', text: '답이에요.\nNEXT: [[capabilities/refund]] 의 소속을 정해줘' },
    { name: 'overlong-hangul', text: `답.\nNEXT: ${'가'.repeat(400)}` },
    { name: 'empty-next', text: '답.\nNEXT:   ' },
    { name: 'next-mid-body-with-a-later-line', text: 'Answer.\nNEXT: open the map\nOne more sentence after it.' },
    { name: 'past-140-characters', text: `Answer.\nNEXT: ${'Check the adapter. '.repeat(10)}` },
    { name: 'past-140-cut-inside-an-emoji', text: `Answer.\nNEXT: ${'a'.repeat(138)}🤖 and more after the robot` },
    { name: 'holds-a-nested-slug', text: 'Answer.\n\nNEXT: Open [[a/b]] and then [[elements/llm-provider-adapter]].' },
    { name: 'trailing-blank-lines', text: 'Answer.\nNEXT:  Check   the\tadapter  \n\n  \n' },
    { name: 'lowercase-marker', text: 'Answer.\nnext: not a marker' },
    { name: 'windows-line-endings', text: 'Answer.\r\nNEXT: Check it\r\n' },
  ];
  return {
    about: '`splitNextStep(text)`: the body without the last `NEXT:` line and the chip it becomes.',
    recordedBy: RECORDED_BY,
    markers: { $utf16: LONE_SURROGATE_MARKER },
    cases: cases.map((entry) => ({ ...entry, result: splitNextStep(entry.text) })),
  };
}

// ── Whole turns ─────────────────────────────────────────────────────────────────────────────────

type ServerStep = { text: string; isError?: boolean } | { unavailable: true } | { throws: string };
type ProviderStep = { status?: number; body: string } | { throws: string };
type ApplyAnswer = { apply: boolean; reason?: AgentToolApproval['reason'] };

interface TurnScript {
  /** The provider's answers, one per send, in order. */
  answers: ProviderStep[];
  /** The server's reply to each call that reaches it, in order. */
  server?: ServerStep[];
  /** The gate's answers, per question, in order; an unscripted question answers yes. */
  gates?: { read?: boolean[]; preview?: boolean[]; apply?: ApplyAnswer[] };
  /** When Stop is pressed: before the first send, during the nth server call, or after the nth send. */
  stop?: { beforeSend: true } | { duringServerCall: number } | { afterSend: number };
}

interface Scenario {
  name: string;
  provider: Provider;
  construction?: boolean;
  question: string;
  screenContext: ScreenContextSnapshot;
  script: TurnScript;
}

const HOSTS: Record<Provider, string> = {
  anthropic: 'api.anthropic.com',
  openai: 'api.openai.com',
  gemini: 'generativelanguage.googleapis.com',
  local: '127.0.0.1:11434',
};

function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

function summarize(turn: AgentTurn) {
  return {
    status: turn.status,
    roundsUsed: turn.roundsUsed,
    sentChars: turn.sentChars,
    auditCount: turn.auditCount,
    events: turn.events.map((event) => event.kind),
  };
}

/** One turn as the panel runs it (`use-vault-agent.ts`), with every outside answer scripted. */
async function recordTurn(scenario: Scenario): Promise<GoldenCase> {
  const { script } = scenario;
  const construction = scenario.construction ?? false;
  const adapter = adapterOf(scenario.provider, construction);
  const model = modelOf(scenario.provider, construction);
  const controller = new AbortController();
  if (script.stop && 'beforeSend' in script.stop) controller.abort();
  const active = () => !controller.signal.aborted;

  const problems: string[] = [];
  const sends: Array<{ provider: Provider; model: string; question: string; body: string; scope: LlmChatScope }> = [];
  const serverCalls: Array<{ name: string; args: unknown }> = [];
  const gates: Array<{ question: 'read' | 'preview' | 'apply'; name: string; args: unknown; answer: boolean }> = [];
  const writeHooks: Array<{ hook: 'beforeWrite' | 'onWriteSent'; name: string; isError?: boolean }> = [];
  const progress: Array<ReturnType<typeof summarize>> = [];
  const queues = {
    read: [...(script.gates?.read ?? [])],
    preview: [...(script.gates?.preview ?? [])],
    apply: [...(script.gates?.apply ?? [])],
  };
  let reason: AgentToolApproval['reason'] = 'policy';

  const executor = createMcpToolExecutor({
    tools: CATALOG,
    async call(name, args): Promise<McpToolReply> {
      if (!active()) throw new Error('turn_cancelled');
      serverCalls.push({ name, args: clone(args) });
      const step = script.server?.[serverCalls.length - 1];
      const stop = script.stop;
      if (stop && 'duringServerCall' in stop && stop.duringServerCall === serverCalls.length) controller.abort();
      if (!step) {
        problems.push(`no scripted server reply for call ${serverCalls.length} (${name})`);
        throw new Error('script_exhausted');
      }
      if ('throws' in step) throw step.throws;
      if ('unavailable' in step) throw new Error('desktop_bridge_unavailable');
      return { text: step.text, isError: step.isError ?? false };
    },
    async appliesWithoutCard(name, args) {
      const next = queues.apply.shift() ?? { apply: true };
      if (!next.apply && next.reason) reason = next.reason;
      gates.push({ question: 'apply', name, args: clone(args), answer: next.apply });
      return next.apply;
    },
    mayPreview(name, args) {
      const next = queues.preview.shift() ?? true;
      gates.push({ question: 'preview', name, args: clone(args), answer: next });
      return next;
    },
    mayRead(name, args) {
      const next = queues.read.shift() ?? true;
      gates.push({ question: 'read', name, args: clone(args), answer: next });
      return next;
    },
    beforeWrite(name) {
      writeHooks.push({ hook: 'beforeWrite', name });
    },
    onWriteSent(name, _args, reply) {
      writeHooks.push({ hook: 'onWriteSent', name, isError: reply.isError });
    },
  });

  const turn = startTurn({ text: scenario.question, screenContext: scenario.screenContext });
  const roundCap = construction ? CONSTRUCTION_ROUND_CAP : AGENT_ROUND_CAP;
  const result = await runTurn(
    {
      adapter,
      tools: TOOLS,
      ...(construction ? { roundCap: CONSTRUCTION_ROUND_CAP } : {}),
      system: SYSTEM,
      model,
      notices: NOTICES,
      execute: executor.execute,
      async send({ body, scope, question, model: sentModel }): Promise<LlmChatEcho> {
        if (!active()) throw new Error('turn_cancelled');
        sends.push({ provider: scenario.provider, model: sentModel, question, body, scope: clone(scope) });
        const step = script.answers[sends.length - 1];
        const stop = script.stop;
        if (stop && 'afterSend' in stop && stop.afterSend === sends.length) controller.abort();
        if (!step) {
          problems.push(`no scripted provider answer for send ${sends.length}`);
          throw 'script-exhausted';
        }
        // Rust's command rejects with its `<code>: <detail>` string, never an Error.
        if ('throws' in step) throw step.throws;
        return { status: step.status ?? 200, body: step.body, host: HOSTS[scenario.provider], durationMs: 1, loggedAt: '<logged-at>' };
      },
    },
    turn,
    { signal: controller.signal, onProgress: (next) => progress.push(summarize(next)) },
  );
  if (problems.length > 0) throw new Error(`${scenario.name} (${scenario.provider}): ${problems.join('; ')}`);
  if (script.answers.length !== sends.length) {
    throw new Error(`${scenario.name} (${scenario.provider}): ${script.answers.length} answers scripted, ${sends.length} sent`);
  }
  if ((script.server?.length ?? 0) !== serverCalls.length) {
    throw new Error(`${scenario.name} (${scenario.provider}): ${script.server?.length ?? 0} server replies scripted, ${serverCalls.length} asked`);
  }

  const held = active() && executor.waiting.length > 0;
  return {
    provider: scenario.provider,
    name: scenario.name,
    construction,
    model,
    roundCap,
    system: 'panel',
    question: scenario.question,
    screenContext: scenario.screenContext,
    script,
    sends,
    serverCalls,
    gates,
    writeHooks,
    turn: { ...result.turn, id: '<turn-id>' },
    readSlugs: result.readSlugs,
    progress,
    heldWrites: executor.waiting,
    approvalReason: held ? reason : null,
    writesSent: executor.writesSent,
  };
}

const REQUIRED_SCENARIOS = [
  'tool-call-and-citation',
  'write-applied',
  'write-held-preview',
  'write-held-arguments',
  'preview-asked-by-model',
  'read-refused',
  'unknown-tool',
  'invalid-arguments',
  'seventeen-calls-in-a-round',
  'round-cap-and-wrap-up',
  'vault-character-cap',
  'construction-cap',
  'rate-limited',
  'key-rejected',
  'server-error',
  'audit-blocked',
  'cloud-model',
  'cloud-model-unconfirmed',
  'timed-out',
  'provider-refused',
  'vendor-error-in-200',
  'no-tool-call',
  'local-forced-read-retry',
  'stopped-before-send',
  'stopped-during-tool',
  'stopped-after-send',
  'tool-bridge-unavailable',
] as const;

const PROOF_ANSWER = [
  'The vault conversation agent runs each turn in `agent-loop.ts`, reads the vault through the bundled server\'s tools, and leaves every vendor detail to one adapter [[capabilities/vault-conversation-agent]].',
  '',
  'That adapter shapes cloud and local requests and answers into one form; the key, the transport and the audit line stay in the native layer [[elements/llm-provider-adapter]].',
  '',
  'NEXT: Open [[elements/llm-provider-adapter]] and check which vendors it covers.',
].join('\n');

const ADD_CONCEPT_ARGS = {
  concepts: [
    {
      slug: 'elements/agent-turn-runner',
      kind: 'element',
      title: 'Agent turn runner',
      domain: 'domains/agent-access',
      path: 'src-tauri/src/llm/agent_turn.rs',
      body: 'Runs one API-key agent turn in the native layer: composes each body, sends it after its audit line, and runs the tools.',
    },
  ],
};

const CONNECT_ARGS = { projectSlug: 'projects/ontology-atlas', rootPath: '/Users/person/dev/oh-my-ontology' };

const BLOCKED_PREVIEW = JSON.stringify({
  ok: true,
  preview: true,
  projectSlug: 'projects/ontology-atlas',
  wouldWrite: { file: 'projects/ontology-atlas.md', source: { rootPath: '/Users/person/dev/oh-my-ontology', kind: 'git' } },
  message: 'Nothing was written. Send confirm: true to bind this folder.',
});

function scenarios(): Scenario[] {
  const anthropicRead = (id: string, slugs: readonly string[]) => ({ id, name: 'get_concepts', args: { slugs, body: 'full' } });
  const list: Scenario[] = [];

  for (const provider of ['local', 'anthropic'] as const) {
    list.push({
      name: 'tool-call-and-citation',
      provider,
      question: QUESTION,
      screenContext: FOCUSED,
      script: {
        answers: [
          { body: answer(provider, provider === 'anthropic' ? "I'll read the concept you're looking at and its adapter first." : '', [readCall(provider)]) },
          { body: answer(provider, PROOF_ANSWER) },
        ],
        server: [{ text: conceptsReply(PROOF_SLUGS) }],
      },
    });
  }

  list.push(
    {
      name: 'write-applied',
      provider: 'anthropic',
      question: 'Add an element for the Rust agent turn runner under agent access.',
      screenContext: FOCUSED,
      script: {
        answers: [
          { body: answer('anthropic', '', [{ id: 'toolu_01Add', name: 'add_concepts', args: ADD_CONCEPT_ARGS }]) },
          { body: answer('anthropic', 'Added [[elements/agent-turn-runner]] under agent access.') },
        ],
        server: [{ text: JSON.stringify({ ok: true, results: [{ slug: 'elements/agent-turn-runner', created: true, path: 'elements/agent-turn-runner.md' }] }) }],
        gates: { apply: [{ apply: true }] },
      },
    },
    {
      name: 'write-held-preview',
      provider: 'anthropic',
      question: 'Bind this repository to the Ontology Atlas project.',
      screenContext: WHOLE_MAP,
      script: {
        answers: [
          { body: answer('anthropic', '', [{ id: 'toolu_01Connect', name: 'connect_project_source', args: CONNECT_ARGS }]) },
          { body: answer('anthropic', 'The binding waits on your card.') },
        ],
        server: [{ text: BLOCKED_PREVIEW }],
        gates: { preview: [true], apply: [{ apply: false, reason: 'ask-every-write' }] },
      },
    },
    {
      name: 'write-held-arguments',
      provider: 'anthropic',
      question: 'Name the runner as a dependency and bind the repository.',
      screenContext: FOCUSED,
      script: {
        answers: [
          {
            body: answer('anthropic', '', [
              {
                id: 'toolu_01Patch',
                name: 'patch_concept',
                args: { slug: 'capabilities/vault-conversation-agent', frontmatter: { dependencies: ['elements/agent-turn-runner'] }, expected_mtime: 1765756800000 },
              },
              { id: 'toolu_02Connect', name: 'connect_project_source', args: { projectSlug: 'projects/ontology-atlas', rootPath: '/Users/person/elsewhere' } },
            ]),
          },
          { body: answer('anthropic', 'Both changes wait on your card.') },
        ],
        gates: { preview: [false], apply: [{ apply: false, reason: 'undo-not-ready' }, { apply: false }] },
      },
    },
    {
      name: 'preview-asked-by-model',
      provider: 'anthropic',
      question: 'What would binding this repository change?',
      screenContext: WHOLE_MAP,
      script: {
        answers: [
          { body: answer('anthropic', '', [{ id: 'toolu_01Preview', name: 'connect_project_source', args: { ...CONNECT_ARGS, confirm: false } }]) },
          { body: answer('anthropic', 'Binding would write `projects/ontology-atlas.md` and nothing else.') },
        ],
        server: [{ text: BLOCKED_PREVIEW }],
        gates: { preview: [true] },
      },
    },
    {
      name: 'write-preview-error',
      provider: 'anthropic',
      question: 'Bind this repository to the Ontology Atlas project.',
      screenContext: WHOLE_MAP,
      script: {
        answers: [
          { body: answer('anthropic', '', [{ id: 'toolu_01Connect', name: 'connect_project_source', args: { ...CONNECT_ARGS, projectSlug: 'projects/missing' } }]) },
          { body: answer('anthropic', 'That project does not exist yet.') },
        ],
        server: [{ text: 'Doc not found: projects/missing', isError: true }],
        gates: { preview: [true], apply: [{ apply: false, reason: 'ask-every-write' }] },
      },
    },
    {
      name: 'read-refused',
      provider: 'anthropic',
      question: 'Read my hosts file.',
      screenContext: WHOLE_MAP,
      script: {
        answers: [
          { body: answer('anthropic', '', [{ id: 'toolu_01Read', name: 'read_source', args: { path: '/etc/hosts' } }]) },
          { body: answer('anthropic', 'That file is outside the opened folder.') },
        ],
        gates: { read: [false] },
      },
    },
    {
      name: 'unknown-tool',
      provider: 'anthropic',
      question: 'Delete the wiki pages capability.',
      screenContext: FOCUSED,
      script: {
        answers: [
          { body: answer('anthropic', '', [{ id: 'toolu_01Delete', name: 'delete_concept', args: { slug: 'capabilities/wiki-pages' } }]) },
          { body: answer('anthropic', 'I cannot delete concepts here.') },
        ],
      },
    },
    {
      name: 'invalid-arguments',
      provider: 'openai',
      question: QUESTION,
      screenContext: FOCUSED,
      script: {
        answers: [
          {
            body: '{"id":"chatcmpl-recorded","choices":[{"index":0,"message":{"role":"assistant","content":null,"tool_calls":[{"id":"call_bad","type":"function","function":{"name":"get_concepts","arguments":"{\\"slugs\\":"}},{"id":"call_list","type":"function","function":{"name":"find_backlinks","arguments":"[\\"elements/llm-provider-adapter\\"]"}}]},"finish_reason":"tool_calls"}]}',
          },
          { body: answer('openai', 'My arguments were malformed; I will stop here.') },
        ],
      },
    },
    {
      name: 'seventeen-calls-in-a-round',
      provider: 'anthropic',
      question: 'Read every concept on screen.',
      screenContext: WHOLE_MAP,
      script: {
        answers: [
          {
            body: answer(
              'anthropic',
              '',
              Array.from({ length: 17 }, (_, index) => anthropicRead(`toolu_${String(index + 1).padStart(2, '0')}`, [Object.keys(CONCEPTS)[index % 10]!])),
            ),
          },
          { body: answer('anthropic', 'I read sixteen; the seventeenth was refused [[domains/agent-access]].') },
        ],
        server: Array.from({ length: 16 }, (_, index) => ({ text: conceptsReply([Object.keys(CONCEPTS)[index % 10]!]) })),
      },
    },
    {
      name: 'round-cap-and-wrap-up',
      provider: 'anthropic',
      question: 'List every concept, page by page.',
      screenContext: WHOLE_MAP,
      script: {
        answers: [
          ...Array.from({ length: AGENT_ROUND_CAP }, (_, index) => ({
            body: answer('anthropic', '', [{ id: `toolu_list_${index + 1}`, name: 'list_concepts', args: { offset: index * 2, limit: 2 } }]),
          })),
          { body: answer('anthropic', 'I listed twelve concepts before the cap [[domains/agent-access]].\n\nNEXT: Ask for the next page.') },
        ],
        server: Array.from({ length: AGENT_ROUND_CAP }, (_, index) => ({ text: listReply(Object.keys(CONCEPTS).slice((index * 2) % 10, ((index * 2) % 10) + 2), index * 2) })),
      },
    },
    {
      name: 'vault-character-cap',
      provider: 'anthropic',
      question: 'Read the full body of every capability.',
      screenContext: WHOLE_MAP,
      script: {
        answers: [
          {
            body: answer(
              'anthropic',
              '',
              Array.from({ length: 14 }, (_, index) => anthropicRead(`toolu_big_${index + 1}`, [Object.keys(CONCEPTS)[index % 10]!])),
            ),
          },
        ],
        server: Array.from({ length: 14 }, (_, index) => ({
          text: conceptsReply([Object.keys(CONCEPTS)[index % 10]!], `${CONCEPTS[Object.keys(CONCEPTS)[index % 10]!]!.body} `.repeat(24).trim()),
        })),
      },
    },
    {
      name: 'construction-cap',
      provider: 'local',
      construction: true,
      question: 'Build the first map of this repository from its code.',
      screenContext: WHOLE_MAP,
      script: {
        answers: [
          ...Array.from({ length: CONSTRUCTION_ROUND_CAP }, (_, index) => ({
            body: answer('local', '', [{ id: `call_read_${index + 1}`, name: 'read_source', args: { path: `src/features/vault-agent/model/step-${index + 1}.ts`, limit: 20 } }]),
          })),
          { body: answer('local', 'I read twenty-four files and wrote nothing yet.') },
        ],
        server: Array.from({ length: CONSTRUCTION_ROUND_CAP }, (_, index) => ({
          text: JSON.stringify({ path: `src/features/vault-agent/model/step-${index + 1}.ts`, from: 1, lines: [`export const step = ${index + 1};`] }),
        })),
      },
    },
    { name: 'rate-limited', provider: 'anthropic', question: QUESTION, screenContext: FOCUSED, script: { answers: [{ status: 429, body: '{"type":"error","error":{"type":"rate_limit_error","message":"Number of request tokens has exceeded your per-minute rate limit"}}' }] } },
    { name: 'key-rejected', provider: 'openai', question: QUESTION, screenContext: FOCUSED, script: { answers: [{ status: 401, body: '{"error":{"message":"Incorrect API key provided: sk-...","type":"invalid_request_error","code":"invalid_api_key"}}' }] } },
    { name: 'server-error', provider: 'gemini', question: QUESTION, screenContext: FOCUSED, script: { answers: [{ status: 500, body: '{"error":{"code":500,"message":"An internal error has occurred.","status":"INTERNAL"}}' }] } },
    { name: 'connection-refused', provider: 'local', question: QUESTION, screenContext: FOCUSED, script: { answers: [{ throws: 'connection-refused' }] } },
    { name: 'audit-blocked', provider: 'anthropic', question: QUESTION, screenContext: FOCUSED, script: { answers: [{ throws: 'audit-blocked:audit-log-busy' }] } },
    { name: 'cloud-model', provider: 'local', question: QUESTION, screenContext: FOCUSED, script: { answers: [{ throws: 'cloud-model-refused' }] } },
    { name: 'cloud-model-unconfirmed', provider: 'local', question: QUESTION, screenContext: FOCUSED, script: { answers: [{ throws: 'cloud-model-unconfirmed: 500' }] } },
    { name: 'timed-out', provider: 'local', question: QUESTION, screenContext: FOCUSED, script: { answers: [{ throws: 'timed-out: request limit' }] } },
    { name: 'provider-refused', provider: 'gemini', question: QUESTION, screenContext: FOCUSED, script: { answers: [{ body: '{"promptFeedback":{"blockReason":"SAFETY"}}' }] } },
    { name: 'provider-refused', provider: 'anthropic', question: QUESTION, screenContext: FOCUSED, script: { answers: [{ body: '{"content":[{"type":"text","text":"I can\'t help with that."}],"stop_reason":"refusal"}' }] } },
    { name: 'vendor-error-in-200', provider: 'openai', question: QUESTION, screenContext: FOCUSED, script: { answers: [{ body: '{"error":{"message":"The server had an error while processing your request. Sorry about that!","type":"server_error","code":null}}' }] } },
    { name: 'no-tool-call', provider: 'anthropic', question: QUESTION, screenContext: FOCUSED, script: { answers: [{ body: answer('anthropic', 'It relies on a provider adapter [[elements/llm-provider-adapter]].') }] } },
    {
      name: 'local-forced-read-retry',
      provider: 'local',
      question: '이 볼트의 구조를 감사해줘',
      screenContext: WHOLE_MAP,
      script: {
        answers: [
          { body: answer('local', '먼저 구조를 살펴보겠습니다.') },
          { body: answer('local', '', [{ id: 'call_list_1', name: 'list_concepts', args: { kind: 'domain', summary: true, limit: 12 } }]) },
          { body: answer('local', '', [{ id: 'call_get_1', name: 'get_concepts', args: { slugs: DOMAINS, body: 'full' } }]) },
          {
            body: answer(
              'local',
              '[[domains/agent-access]], [[domains/meaning-layer]], [[domains/code-evidence]], [[domains/human-workbench]] 네 도메인을 확인했어요. 확인한 범위에서는 브릿지가 필요한지 정할 수 없어요.\n\nNEXT: [[domains/agent-access]] 아래 역량을 살펴줘',
            ),
          },
        ],
        server: [{ text: listReply(DOMAINS) }, { text: conceptsReply(DOMAINS) }],
      },
    },
    { name: 'stopped-before-send', provider: 'anthropic', question: QUESTION, screenContext: FOCUSED, script: { answers: [], stop: { beforeSend: true } } },
    {
      name: 'stopped-during-tool',
      provider: 'anthropic',
      question: QUESTION,
      screenContext: FOCUSED,
      script: {
        answers: [{ body: answer('anthropic', '', [anthropicRead('toolu_01A', PROOF_SLUGS.slice(0, 1)), anthropicRead('toolu_02B', PROOF_SLUGS.slice(1))]) }],
        server: [{ text: conceptsReply(PROOF_SLUGS.slice(0, 1)) }],
        stop: { duringServerCall: 1 },
      },
    },
    {
      name: 'stopped-after-send',
      provider: 'anthropic',
      question: QUESTION,
      screenContext: FOCUSED,
      script: { answers: [{ body: answer('anthropic', '', [readCall('anthropic')]) }], stop: { afterSend: 1 } },
    },
    {
      name: 'tool-bridge-unavailable',
      provider: 'anthropic',
      question: QUESTION,
      screenContext: FOCUSED,
      script: {
        answers: [
          { body: answer('anthropic', '', [readCall('anthropic')]) },
          { body: answer('anthropic', 'I could not reach the vault this turn.') },
        ],
        server: [{ unavailable: true }],
      },
    },
    {
      name: 'tool-call-threw',
      provider: 'anthropic',
      question: QUESTION,
      screenContext: FOCUSED,
      script: {
        answers: [
          { body: answer('anthropic', '', [readCall('anthropic')]) },
          { body: answer('anthropic', 'The read timed out.') },
        ],
        server: [{ throws: 'tool-timed-out: the server did not answer within 120 s; it said {"secret":"x"}' }],
      },
    },
  );
  return list;
}

async function recordTurns(): Promise<GoldenFile> {
  const cases: GoldenCase[] = [];
  for (const scenario of scenarios()) cases.push(await recordTurn(scenario));
  return {
    about:
      "Whole panel turns: the script (provider answers in order, the server's reply to each call that reached it, the gate's answers), every send (provider, model, question, body, declared scope), the server calls and gate questions in order, the final turn, the progress snapshots, the held writes and the writes sent. A Stop scripted `duringServerCall` lands while that call is in flight; `afterSend` lands after that answer arrived.",
    recordedBy: RECORDED_BY,
    markers: MARKERS,
    inputs: {
      systems: { panel: SYSTEM },
      toolOrder: TOOLS.map((tool) => tool.name),
      toolSchemas:
        "Each tool's input schema with every object's keys sorted, as `vault_agent_tools` serializes it to the WebView.",
      gateDefault: 'A gate question the script does not answer is answered yes (read: send; preview: allowed; apply: true).',
      requiredScenarios: [...REQUIRED_SCENARIOS],
    },
    cases,
  };
}

// ── The recorder ────────────────────────────────────────────────────────────────────────────────

describe('the panel turn goldens the Rust runner is held to', () => {
  it('records the exact body each panel adapter builds', () => {
    settle('bodies.json', recordBodies());
  });

  it('records what each panel adapter makes of a provider answer, and the local review verdicts', () => {
    settle('responses.json', recordResponses());
  });

  it('records the citation split', () => {
    settle('citations.json', recordCitations());
  });

  it('records the next-step split', () => {
    settle('next-steps.json', recordNextSteps());
  });

  it('records whole scripted turns, every required scenario included', async () => {
    settle('turns.json', await recordTurns(), REQUIRED_SCENARIOS);
  });
});
