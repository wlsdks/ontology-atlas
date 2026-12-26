/**
 * The Library's native bridge as the browser fakes answer it (`tests/e2e/library-work-harness.ts`, the
 * Library half of `tests/e2e/desktop-rail-arrival-harness.ts`), for a page rendered in jsdom: the
 * folder's files, the agent protocol over `acp_start`'s channel, the undo store, search by meaning and
 * the source copies. It is installed as `window.__TAURI_INTERNALS__`, as the app's runtime is, so the
 * product's own `invoke`, `Channel` and `listen` reach it unchanged. Source text is read by the app's
 * Rust code (`site-data serve`), as in the browser fake.
 */
import type { ConnectorsChangeAsked } from '@/shared/contract/vault';
import {
  OFF_VECTOR_STATUS,
  type VectorFailure,
  type VectorFound,
  type VectorProbe,
  type VectorStatus,
} from '@/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors';

import { did, saidOf } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { IS_CLAUDE_IN_TERMINAL } from '@/shared/config/agent/claude-in-terminal';
import type { StepState } from '@/shared/contract/task-asks';

import type { SaveOver } from '@/shared/lib/vault-folder/native-vault/vault-edit-protocol';

import { askServeProgram } from '../../scripts/design/look/source-text-program.mjs';
import { connectorsChangeAnswer } from './connectors-change-answer';
import { invokeOf } from './fake-operations';
import { claudeInTalk } from './claude-in-talk';
import { talkActs } from './talk-through-standin';
import { createOpenVaultBridge } from './open-vault-bridge';
import { recordFakes } from './record-fakes';
import { saveConflict } from './save-conflict';
import { askTextCommand, TEXT_COMMANDS } from './text-commands';
import { writeRule, writeRuleFakes, type PlacedFiles } from './write-rule-stand-in';

const CONNECTORS = '.ontology-atlas/connectors.json';

type JsonRecord = Record<string, unknown>;
type JsonRpcId = number | string;
type Callback = (payload: unknown) => void;

export const LIBRARY_VAULT_ROOT = '/Users/probe/Ontology Atlas/launch';

const RUNTIME = {
  id: 'claude-acp', label: 'Claude Agent', description: '', website: null, license: null,
  verified: true, icon: null, brandInk: null, launchKind: 'npx', state: 'ready',
  cliPath: '/opt/homebrew/bin/claude', adapterPath: null,
  adapterPackage: '@agentclientprotocol/claude-agent-acp', isolated: true,
};

export type LibraryRuntimeId = 'claude-acp' | 'codex-acp';

export const LIBRARY_RUNTIMES: Record<LibraryRuntimeId, typeof RUNTIME> = {
  'claude-acp': { ...RUNTIME, id: 'claude-acp', adapterPackage: '@agentclientprotocol/claude-agent-acp@0.75.1' },
  'codex-acp': { ...RUNTIME, id: 'codex-acp', label: 'Codex', cliPath: '/opt/homebrew/bin/codex', adapterPackage: '@agentclientprotocol/codex-acp@1.10.0' },
};

/** The page an agent writes in the `successful-write` scenario. */
export const ARCHITECTURE_PAGE = '---\ntitle: Architecture evidence\ncreated_by: agent:claude-code\ncompiled_at: 2026-09-08T00:00:00.000Z\nsources:\n  - sources/architecture.docx\nsource_hash:\n  sources/architecture.docx: 0000000000000000000000000000000000000000000000000000000000000000\nstatus: draft\nsummary: Architecture evidence.\n---\n\n## Summary\n\nArchitecture evidence captured by the ACP harness.\n\n## Facts\n\n- The architecture source is available. [[src:sources/architecture.docx#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n';

/** The folder the browser fake opens when a spec names none: a project and four originals. */
export const LAUNCH_FILES: Record<string, string> = {
  'project.md': '---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n',
  'sources/architecture.docx': 'Architecture evidence\n',
  'sources/design-system.pdf': 'Design system evidence\n',
  'sources/features.html': '<html><body>Features evidence</body></html>\n',
  'sources/release-dates.csv': 'date,release\n2026-09-08,Launch\n',
};

const vectorStatus = (fields: Partial<VectorStatus>): VectorStatus => ({ ...OFF_VECTOR_STATUS, ...fields });
const MODEL_DOWNLOAD_BYTES = 2_288_243_938;

/** Search by meaning's statuses in the order a first setup shows them, as `vault-vectors-status` sends them. */
export const VECTOR_SCRIPT = {
  notSetUp: vectorStatus({ phase: 'notSetUp' }),
  downloading: vectorStatus({ phase: 'modelDownloading', model: { doneBytes: 734_003_200, totalBytes: MODEL_DOWNLOAD_BYTES, checking: false } }),
  preparing: vectorStatus({ phase: 'preparing', filesDone: 312, filesTotal: 2000, passagesDone: 1480, passagesTotal: 9800, currentPath: 'wiki/architecture.md', vectorsBytes: 2_072_000 }),
  stopped: vectorStatus({ phase: 'stopped', filesDone: 1240, filesTotal: 2000, passagesDone: 6020, passagesTotal: 9800, vectorsBytes: 8_428_000 }),
  ready: vectorStatus({ phase: 'ready', filesDone: 2000, filesTotal: 2000, passagesDone: 9800, passagesTotal: 9800, vectorsBytes: 13_720_000 }),
} as const satisfies Record<string, VectorStatus>;

export const vectorFailure = (failure: VectorFailure, failureDetail: string, after = false): VectorStatus =>
  after ? { ...VECTOR_SCRIPT.stopped, failure, failureDetail } : vectorStatus({ phase: 'failed', failure, failureDetail });

/** What the setup dialog reads: the model not yet on this computer, Ollama offering bge-m3. */
export const VECTOR_PROBE: VectorProbe = {
  files: 2000,
  builtin: {
    onDisk: false, modelBytes: 0, downloadBytes: MODEL_DOWNLOAD_BYTES, keptBytes: 1_150_553_036,
    neededFreeBytes: 2_312_000_000, freeBytes: 182_000_000_000, memoryBytes: 1_800_000_000, accelerated: true,
    modelDir: '/Users/person/Library/Application Support/dev.jinan.ontology-atlas/models/bge-m3',
  },
  runner: { state: 'reachable', address: 'http://localhost:11434', models: ['bge-m3:latest'] },
};

export type LibraryScenario = 'successful-write' | 'failed-unknown-target';

export interface LibraryBridgeOptions {
  /** The folder's absolute path; module stores keyed by folder keep nothing across two roots. */
  root?: string;
  /** The time every first file carries; a later write is one tick past the last. */
  mtime?: number;
  /** Text files by vault-relative path; `LAUNCH_FILES` when absent. */
  files?: Record<string, string>;
  /** Files that hold bytes, not text, by vault-relative path (a DOCX, an XLSX). */
  binaryFiles?: Record<string, Uint8Array>;
  scenario?: LibraryScenario;
  permissionFile?: string;
  permissionText?: string;
  permissionKind?: 'wiki' | 'ontology-patch';
  filePermission?: boolean;
  /** Where Rust places the files a request names; `elsewhere` when absent, which keeps every write on its card. */
  placed?: PlacedFiles;
  /** Whether the folder's disk opens `Wiki/` as `wiki/`; absent, the page check cannot tell. */
  foldsCase?: boolean;
  /** Detected agents; none for a machine without one. */
  runtimes?: readonly LibraryRuntimeId[] | 'none';
  modes?: ReadonlyArray<{ id: string; name: string }>;
  storedKeys?: ReadonlyArray<'anthropic' | 'openai' | 'gemini'>;
  startError?: string;
  pastSessions?: ReadonlyArray<{ sessionId: string; title?: string; updatedAt?: string }>;
  listsConversations?: boolean;
  vectors?: { status?: VectorStatus; probe?: VectorProbe; found?: VectorFound; modelReady?: boolean };
  /** Files outside the folder `pick_source_files` and `import_source_files` offer and copy, by absolute path. */
  externalFiles?: Record<string, string>;
  /** `pick_source_directory` and `pick_source_files` answers. */
  sourcePick?: { folder?: string | null; files?: string[] };
  /** `discover_source_candidates` proposes the folder's own originals, as for a folder with no project connected. */
  proposeSources?: boolean;
  /** A copy whose file name starts with this fails as an unwritable destination. */
  refuseImportsNamed?: string;
  /** Answers for commands this bridge does not own; `null` otherwise. */
  fallback?: (command: string, args: JsonRecord) => unknown;
}

export interface LibraryCall {
  command: string;
  args: JsonRecord;
}

/*
 * The runtime's callbacks and event listeners outlive one bridge: a module subscribes to an event once
 * for the life of the tab, which in a test file is every test, so each bridge emits through this one table.
 */
const callbacks = new Map<number, Callback>();
const listeners = new Map<string, Set<number>>();
let callbackId = 1;

export function createLibraryBridge(options: LibraryBridgeOptions = {}) {
  const root = options.root ?? LIBRARY_VAULT_ROOT;
  const scenario = options.scenario ?? 'successful-write';
  const runtimeIds = options.runtimes === 'none' ? [] : options.runtimes ?? null;
  const runtimes = runtimeIds === null ? [RUNTIME] : runtimeIds.map((id) => LIBRARY_RUNTIMES[id]);
  // Codex lists the mode Atlas sets it to; one that is not listed does not count as asking.
  const modes = options.modes ?? [{ id: 'default', name: 'Default' }, ...(runtimeIds?.includes('codex-acp') ? [{ id: 'read-only', name: 'Read only' }] : [])];
  const files = new Map<string, Uint8Array>();
  const mtimes = new Map<string, number>();
  let nextMtime = options.mtime ?? 1_727_000_000_000;
  const encode = (text: string) => new TextEncoder().encode(text);
  for (const [path, text] of Object.entries(options.files ?? LAUNCH_FILES)) files.set(path, encode(text));
  for (const [path, bytes] of Object.entries(options.binaryFiles ?? {})) files.set(path, bytes);
  for (const path of files.keys()) mtimes.set(path, nextMtime);

  const calls: LibraryCall[] = [];
  /** Every agent-protocol line the page sent, parsed, with `response` for an answer it gave. */
  const sent: Array<{ method: string; message: JsonRecord }> = [];
  const writes: Array<{ path: string; content: string }> = [];
  const changeHandlers = new Set<() => void>();

  const emit = (event: string, payload: unknown) => {
    for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ event, payload });
  };

  /* The agent's side of the protocol, as the browser fake plays it. */
  const bridgeSessionId = 'library-acp-session';
  let sessionId = bridgeSessionId;
  let bridgeStarts = 0;
  let asksToStart = 0;
  let startsHeld: (() => Promise<boolean>) | null = null;
  const conversations: Array<{ sessionId: string; title?: string; updatedAt: string }> = [];
  let promptId: JsonRpcId | null = null;
  let permissionId: JsonRpcId | null = null;
  let phase: 'idle' | 'read' | 'waiting' | 'approved' | 'rejected' | 'written' | 'finished' = 'idle';
  let channel: number | null = null;
  let channelIndex = 0;
  /** What the agent was asked, in order, however it was asked. */
  const requests: string[] = [];
  /** Whether the agent that works is the one in a terminal. */
  let isInTalk = false;
  const claude = claudeInTalk({
    onAsked: (text) => { requests.push(text); isInTalk = true; phase = 'idle'; },
    onAnswered: (isAllowed) => { phase = isAllowed && scenario === 'successful-write' ? 'approved' : 'rejected'; },
    refuses: () => (options.startError ? 'talk-open-did-not-start' : undefined),
  });
  for (const past of options.pastSessions ?? []) claude.talk.keep(past.sessionId, {}, { words: past.title ?? '' });
  const became = (id: string, state: StepState) => claude.talk.tell({ kind: 'step-became', id, state, startedAt: null, endedAt: null, returned: 'nothing' });
  const acp = (line: JsonRecord) => {
    const deliver = channel === null ? undefined : callbacks.get(channel);
    deliver?.({ message: { kind: 'message', line: JSON.stringify(line) }, index: channelIndex++ });
  };
  const result = (id: JsonRpcId, value: unknown) => acp({ jsonrpc: '2.0', id, result: value });
  const update = (value: JsonRecord) => acp({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update: value } });

  const relative = (value: unknown) => {
    if (typeof value !== 'string' || value === root) return '';
    return value.startsWith(`${root}/`) ? value.slice(root.length + 1) : value;
  };
  const text = (path: string) => {
    const bytes = files.get(path);
    return bytes === undefined ? undefined : new TextDecoder().decode(bytes);
  };
  const store = (path: string, content: string) => {
    nextMtime += 1;
    files.set(path, encode(content));
    mtimes.set(path, nextMtime);
    writes.push({ path, content });
  };
  let changesHeld: Promise<void> | null = null;
  /** The watcher's report: the open folder hears the change first, then the page, as in the app. */
  const changed = () => {
    void Promise.all([openVault.tellChanges(), changesHeld]).then(() => {
      for (const handler of changeHandlers) handler();
      emit('vault-changed', {});
    });
  };
  const refuseUnlessAsStated = (path: string, over: SaveOver) => {
    const bytes = files.get(path);
    const conflict = saveConflict(path, over, bytes === undefined ? null : { bytes, modifiedMs: mtimes.get(path) ?? nextMtime });
    if (conflict) throw conflict;
  };
  const write = (path: string, content: string) => {
    store(path, content);
    changed();
  };

  const emitRead = () => {
    if (phase !== 'idle') return;
    phase = 'read';
    if (isInTalk) {
      claude.talk.add('read-architecture', did({ tool: 'mcp__atlas-vault__read_source', isAtlas: true, does: 'other', files: ['sources/architecture.docx'] }, 'runs'));
      return;
    }
    update({ sessionUpdate: 'tool_call', toolCallId: 'read-architecture', title: 'mcp__atlas-vault__read_source', kind: 'read', status: 'pending', rawInput: { file_path: 'sources/architecture.docx' } });
  };
  const askToWriteInTalk = () => {
    phase = 'waiting';
    became('read-architecture', 'done');
    if (options.permissionKind === 'ontology-patch') {
      const name = 'mcp__atlas-vault__patch_concept';
      const body = options.permissionText ?? '## Definition\n\nReview the selected proposal.\n';
      const fields = [{ name: 'slug', value: 'capabilities/task-review' }, { name: 'expected_mtime', value: '1727000000000' }, { name: 'body', value: body }];
      claude.talk.add('write-architecture', did({ tool: name, isAtlas: true, does: 'other', description: 'capabilities/task-review' }, 'runs'));
      claude.talk.ask('902', { kind: 'tool', name, fields }, { step: 'write-architecture', isAtlas: true });
      return;
    }
    const file = scenario === 'successful-write' ? options.permissionFile ?? 'wiki/architecture.md' : 'outside/unknown.md';
    claude.talk.add('write-architecture', did({ tool: 'Write', does: 'change', files: [file] }, 'runs'));
    claude.talk.ask('902', { kind: 'write', file, text: options.permissionText ?? ARCHITECTURE_PAGE, others: [] }, { step: 'write-architecture' });
  };
  const emitWait = () => {
    if (phase !== 'read') return;
    if (isInTalk) {
      askToWriteInTalk();
      return;
    }
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'read-architecture', status: 'completed', rawInput: { file_path: 'sources/architecture.docx' }, rawOutput: { text: 'Architecture evidence' } });
    phase = 'waiting';
    const targetPath = scenario === 'successful-write' ? `${root}/${options.permissionFile ?? 'wiki/architecture.md'}` : `${root}/outside/unknown.md`;
    const patch = options.permissionKind === 'ontology-patch';
    const rawInput = patch
      ? { slug: 'capabilities/task-review', expected_mtime: 1_727_000_000_000, body: options.permissionText ?? '## Definition\n\nReview the selected proposal.\n' }
      : { file_path: targetPath, content: options.permissionText ?? ARCHITECTURE_PAGE };
    const title = patch ? 'mcp__atlas-vault__patch_concept' : options.filePermission ? `Write ${targetPath}` : 'mcp__atlas-vault__write_wiki_file';
    const tool = patch ? 'patch_concept' : 'write_wiki_file';
    update({ sessionUpdate: 'tool_call', toolCallId: 'write-architecture', title, kind: patch ? 'other' : 'edit', status: 'pending', _meta: { is_mcp_tool_call: !options.filePermission }, rawInput: options.filePermission ? rawInput : { server: 'atlas-vault', tool, arguments: rawInput } });
    permissionId = 902;
    acp({ jsonrpc: '2.0', id: permissionId, method: 'session/request_permission', params: { sessionId, _meta: { is_mcp_tool_approval: !options.filePermission }, options: [{ kind: 'reject_once', optionId: 'reject', name: 'Reject' }, { kind: 'allow_once', optionId: 'allow', name: 'Allow once' }], toolCall: { toolCallId: 'write-architecture', title, kind: patch ? 'other' : 'edit', rawInput } } });
  };
  const emitWrite = () => {
    if (phase !== 'approved' || scenario !== 'successful-write') return;
    write('wiki/architecture.md', ARCHITECTURE_PAGE);
    phase = 'written';
    if (isInTalk) {
      became('write-architecture', 'done');
      return;
    }
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'write-architecture', status: 'completed', rawOutput: { ok: true } });
  };
  const finish = () => {
    if (isInTalk) {
      if (phase === 'finished' || !claude.isWorking) return;
      if (phase === 'rejected') became('write-architecture', 'refused');
      phase = 'finished';
      claude.talk.add(`words-${requests.length}`, saidOf('Work finished.'));
      claude.finish();
      return;
    }
    if (phase === 'finished' || promptId === null) return;
    if (phase !== 'written') update({ sessionUpdate: 'tool_call_update', toolCallId: 'write-architecture', status: 'failed', rawOutput: { error: 'write rejected or not observed' } });
    phase = 'finished';
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Work finished.' } });
    result(promptId, { stopReason: scenario === 'successful-write' && files.has('wiki/architecture.md') ? 'end_turn' : 'tool_rejected' });
    promptId = null;
  };
  const answer = (reply: string) => {
    if (isInTalk) {
      if (!claude.isWorking) return;
      phase = 'finished';
      claude.talk.add(`words-${requests.length}`, saidOf(reply));
      claude.finish();
      return;
    }
    if (promptId === null) return;
    phase = 'finished';
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: reply } });
    result(promptId, { stopReason: 'end_turn' });
    promptId = null;
  };

  const handleClientMessage = (message: JsonRecord) => {
    const method = typeof message.method === 'string' ? message.method : 'response';
    const id = typeof message.id === 'number' || typeof message.id === 'string' ? message.id : null;
    sent.push({ method, message });
    if (method === 'initialize' && id !== null) {
      return result(id, { protocolVersion: 1, agentCapabilities: { loadSession: (options.pastSessions?.length ?? 0) > 0 || !!options.listsConversations, promptCapabilities: {} } });
    }
    if (method === 'session/list' && id !== null) {
      return result(id, { sessions: [...[...conversations].reverse(), ...(options.pastSessions ?? [])].map((row) => ({ ...row, cwd: root })) });
    }
    if (method === 'session/load' && id !== null) return result(id, {});
    if (method === 'session/new' && id !== null) {
      if (options.listsConversations) {
        sessionId = `${bridgeSessionId}-${conversations.length + 1}`;
        conversations.push({ sessionId, updatedAt: new Date(Date.UTC(2026, 10, 23, 10, conversations.length)).toISOString() });
      }
      return result(id, { sessionId, modes: { availableModes: modes, currentModeId: modes[0]?.id ?? 'default' }, models: { availableModels: [], currentModelId: null } });
    }
    if (method === 'session/cancel') {
      if (id !== null) result(id, {});
      if (promptId !== null) { result(promptId, { stopReason: 'cancelled' }); promptId = null; phase = 'finished'; }
      return;
    }
    if ((method === 'session/set_mode' || method === 'session/set_model') && id !== null) return result(id, {});
    if (method === 'session/prompt' && id !== null) {
      const params = message.params as { prompt?: Array<{ text?: unknown }> } | undefined;
      const first = params?.prompt?.[0]?.text;
      const conversation = conversations.find((row) => row.sessionId === sessionId);
      if (conversation && conversation.title === undefined && typeof first === 'string') conversation.title = first;
      requests.push((params?.prompt ?? []).map(({ text: words }) => String(words)).join('\n\n'));
      promptId = id;
      isInTalk = false;
      phase = 'idle';
      return;
    }
    if (id === permissionId && phase === 'waiting') {
      const outcome = (message.result as { outcome?: { optionId?: unknown } } | undefined)?.outcome;
      phase = outcome?.optionId === 'allow' && scenario === 'successful-write' ? 'approved' : 'rejected';
    }
  };

  /* Search by meaning. */
  let vectorState = options.vectors?.status ?? VECTOR_SCRIPT.notSetUp;
  let probe = options.vectors?.probe ?? { ...VECTOR_PROBE, runner: null };
  let modelReady = options.vectors?.modelReady ?? (probe.builtin.onDisk || (vectorState.filesDone > 0 && vectorState.failure !== 'modelGone'));
  let found: VectorFound = options.vectors?.found ?? { state: 'notReady', failure: null, hits: [], staleDropped: 0, filesReady: 0, filesTotal: 0, busy: false };
  const stopRunning = () => {
    if (vectorState.phase === 'modelDownloading') {
      modelReady = false;
      vectorState = { ...vectorState, phase: 'failed', failure: 'modelGone', failureDetail: 'embed-model-not-ready', updating: false, currentPath: null, passagesPerSecond: null };
    } else if (['waitingTurn', 'modelConverting', 'preparing'].includes(vectorState.phase)) {
      vectorState = { ...vectorState, phase: 'stopped', updating: false, currentPath: null, passagesPerSecond: null, model: null };
    }
    return vectorState;
  };

  /* Source copies. */
  const externalFiles = new Map(Object.entries(options.externalFiles ?? {}));
  /** One copy as the native command answers it: bytes already in the folder are left out, and a taken name gets a number. */
  /** What `undo_source_import` may take back; `src-tauri/crates/source-library/src/library/import_undo.rs` owns the rules. */
  let lastImport: { id: string; copies: { path: string; content: string }[] } | null = null;
  const importSource = (absolute: string, folder: string) => {
    const pickedName = absolute.split('/').pop() ?? absolute;
    const failed = (reason: string) => ({ pickedName, status: 'failed', relativePath: null, sha256: null, size: null, reason });
    if (options.refuseImportsNamed && pickedName.startsWith(options.refuseImportsNamed)) return failed('import-destination-unwritable');
    const content = externalFiles.get(absolute) ?? text(relative(absolute));
    if (content === undefined) return failed('import-source-missing');
    const dot = pickedName.lastIndexOf('.');
    let target = `${folder}/${pickedName}`;
    for (let number = 2; files.has(target); number += 1) {
      if (text(target) === content) return { pickedName, status: 'duplicate', relativePath: target, sha256: null, size: null, reason: null };
      target = `${folder}/${pickedName.slice(0, dot)}-${number}${pickedName.slice(dot)}`;
    }
    store(target, content);
    return { pickedName, status: target.endsWith(`/${pickedName}`) ? 'added' : 'renamed', relativePath: target, sha256: null, size: files.get(target)!.length, reason: null };
  };

  const answerSourceCommand = async (command: string, args: JsonRecord) => {
    const path = relative(args.relativePath);
    const bytes = files.get(path);
    // A command fails with a string, as the native bridge delivers it.
    if (bytes === undefined) throw 'No such file or directory (os error 2)';
    const answered = await askServeProgram({ command, relativePath: String(args.relativePath), anchor: args.anchor as string | undefined, mtimeMs: mtimes.get(path) ?? nextMtime, content: [...bytes] });
    if ('ok' in answered) return answered.ok;
    throw answered.error;
  };

  /** A wiki page write judged by the app's Rust over the folder as it stands: Markdown outside `sources/` as text, every path under it a raw source. */
  const judgePageWrite = async (args: JsonRecord) => {
    const paths = [...files.keys()];
    const isSource = (path: string) => path.startsWith('sources/');
    const answered = await askServeProgram({
      command: 'wiki_judge_page_write',
      request: args.request,
      files: Object.fromEntries(paths.filter((path) => path.endsWith('.md') && !isSource(path)).map((path) => [path, text(path)])),
      sources: paths.filter(isSource),
      foldsCase: options.foldsCase,
    });
    if ('ok' in answered) return answered.ok;
    throw answered.error;
  };

  const carried = (path: string) => {
    const bytes = files.get(path);
    return bytes === undefined ? undefined : { mtimeMs: mtimes.get(path) ?? nextMtime, bytes };
  };
  const openVault = createOpenVaultBridge(() => [...files.keys()].map((path) => [path, carried(path)!] as [string, { mtimeMs: number; bytes: Uint8Array }]));

  const sha256 = async (bytes: Uint8Array) => {
    const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  };

  writeRule.placed = options.placed ?? 'elsewhere';
  const operation = invokeOf({ ...talkActs(() => claude.wire), ...recordFakes(text, () => files.keys()), ...writeRuleFakes }, (command, args) => {
    if (TEXT_COMMANDS.includes(command)) return askTextCommand(command, args as JsonRecord);
    if (openVault.answers(command)) return openVault.invoke(command, args);
    return options.fallback?.(command, args as JsonRecord) ?? null;
  });

  const invoke = async (command: string, args: JsonRecord = {}): Promise<unknown> => {
    calls.push({ command, args });
    switch (command) {
      case 'plugin:event|listen': {
        const id = Number(args.handler);
        const set = listeners.get(String(args.event)) ?? new Set<number>();
        set.add(id);
        listeners.set(String(args.event), set);
        return id;
      }
      case 'plugin:event|unlisten':
        listeners.get(String(args.event))?.delete(Number(args.eventId));
        return null;
      case 'acp_prepare_adapter': asksToStart += 1; return 'ready';
      case 'acp_detect_runtimes': return runtimes;
      case 'agent_sign_in': {
        const state = runtimes?.find(({ id }) => id === `${String(args.tool)}-acp`)?.state;
        const signIn = state === 'ready' ? { is: 'signedIn', address: null } : state === 'login-needed' ? { is: 'signedOut' } : { is: 'unclear' };
        return { is: 'program', path: null, version: null, signIn, before: null, sameAs: null };
      }
      case 'secret_status': {
        const stored = (options.storedKeys ?? []).includes(args.provider as 'anthropic');
        return { provider: args.provider, stored, last4: stored ? 'abcd' : null };
      }
      case 'acp_start': {
        if (startsHeld !== null && !(await startsHeld())) throw new Error('the agent did not start');
        if (options.startError) throw new Error(options.startError);
        channel = (args.onEvent as { id: number }).id;
        channelIndex = 0;
        bridgeStarts += 1;
        return `library-acp-bridge-${bridgeStarts}`;
      }
      case 'acp_send': {
        try {
          const message: unknown = JSON.parse(String(args.line ?? ''));
          if (message && typeof message === 'object' && !Array.isArray(message)) handleClientMessage(message as JsonRecord);
        } catch { /* a line the agent cannot parse is dropped, as the adapter does */ }
        return null;
      }
      case 'acp_stop': case 'start_vault_watch': case 'ensure_vault_directory': case 'arm_source_drop': return null;
      case 'agent_undo_begin_turn': return { turnId: '1', cost: { files: 0, readFiles: 0, readBytes: 0, storedBytes: 0 }, elapsedMs: 0, storeBytes: 0 };
      case 'agent_undo_close_group': return 0;
      case 'agent_undo_end_turn': return null;
      case 'agent_undo_tracks': return (args.paths as unknown[]).map(() => true);
      case 'agent_undo_changes': return { conversationId: args.conversationId, groups: [], unrecorded: false, cutShort: null, changedByOthers: [], cannotTell: [] };
      case 'vault_vectors_probe': return probe;
      case 'vault_vectors_status': return args.paused === true ? stopRunning() : vectorState;
      case 'vault_vectors_prepare': {
        const source = args.source as { kind?: string } | undefined;
        if (source?.kind === 'builtin' && !modelReady) {
          if (args.download === true) {
            modelReady = true;
            vectorState = { ...vectorState, phase: 'modelDownloading', failure: null, failureDetail: null, updating: false, currentPath: null, passagesPerSecond: null, model: { doneBytes: 0, totalBytes: probe.builtin.downloadBytes, checking: false } };
          } else {
            vectorState = { ...vectorState, phase: 'failed', failure: 'modelGone', failureDetail: 'embed-model-not-ready', updating: false, currentPath: null, passagesPerSecond: null, model: null };
          }
        }
        return vectorState;
      }
      case 'vault_vectors_stop': return stopRunning();
      case 'vault_vectors_delete':
        vectorState = { ...vectorState, phase: 'notSetUp', failure: null, failureDetail: null, filesDone: 0, passagesDone: 0, updating: false, currentPath: null, passagesPerSecond: null, model: null, vectorsBytes: 0 };
        return vectorState;
      case 'vault_vectors_search': {
        const prefixes = Array.isArray(args.prefixes) ? args.prefixes.map(String) : [];
        const reply = prefixes.length === 0 ? found : { ...found, hits: found.hits.filter((hit) => prefixes.some((prefix) => hit.path.startsWith(prefix))) };
        if (reply.state === 'failed' && reply.failure === 'modelGone') {
          modelReady = false;
          vectorState = { ...vectorState, phase: 'failed', failure: 'modelGone', failureDetail: 'embed-model-not-ready', updating: false, currentPath: null, passagesPerSecond: null };
        }
        return reply;
      }
      case 'vault_vectors_delete_model':
        modelReady = false;
        probe = { ...probe, builtin: { ...probe.builtin, onDisk: false, modelBytes: 0 } };
        return null;
      case 'vault_vectors_reveal_model': case 'vault_vectors_warm': return null;
      case 'mcp_bundled_server': return { path: '/Applications/Ontology Atlas.app/Contents/MacOS/ontology-atlas-mcp', available: true, reason: null };
      case 'discover_mcp_connectors': return { servers: [], problems: [] };
      case 'discover_source_candidates': {
        if (!options.proposeSources) return { candidates: [], truncated: false, unreadableRoots: [], walkedRoots: [] };
        const candidates = [...files.keys()].filter((path) => !path.startsWith('sources/') && !path.startsWith('wiki/') && !path.startsWith('.') && !path.endsWith('.md'))
          .map((path) => ({ path: `${root}/${path}`, relativePath: path, size: files.get(path)!.length, modifiedMs: mtimes.get(path) ?? nextMtime, format: path.split('.').pop() ?? '' }));
        return { candidates, truncated: false, unreadableRoots: [], walkedRoots: [root] };
      }
      case 'pick_vault_directory': return root;
      case 'pick_source_directory': return options.sourcePick?.folder ?? null;
      case 'pick_source_files': return options.sourcePick?.files ?? [];
      case 'vault_path_exists': {
        const path = relative(args.relativePath);
        if (args.kind === 'directory') return path === '' || [...files.keys()].some((file) => file.startsWith(`${path}/`));
        return files.has(path);
      }
      case 'hash_vault_files':
        return Promise.all((args.relativePaths as string[]).map(async (relativePath) => {
          const bytes = files.get(relative(relativePath));
          return { relativePath, sha256: bytes === undefined ? null : await sha256(bytes) };
        }));
      case 'list_vault_directory': {
        const directory = relative(args.relativePath);
        const prefix = directory ? `${directory}/` : '';
        const entries = new Map<string, 'file' | 'directory'>();
        for (const file of files.keys()) {
          if (!file.startsWith(prefix)) continue;
          const [name, child] = file.slice(prefix.length).split('/');
          entries.set(name, child ? 'directory' : 'file');
        }
        return [...entries].map(([name, kind]) => ({ name, kind }));
      }
      case 'read_vault_text_file': {
        const path = relative(args.relativePath);
        const body = text(path);
        if (body === undefined) throw new Error(`missing ${path}`);
        return { text: body, lastModified: mtimes.get(path) ?? nextMtime };
      }
      case 'read_vault_binary_file': {
        const path = relative(args.relativePath);
        const body = files.get(path);
        if (body === undefined) throw new Error(`missing ${path}`);
        const stamped = new Uint8Array(8 + body.length);
        new DataView(stamped.buffer).setBigUint64(0, BigInt(mtimes.get(path) ?? nextMtime), true);
        stamped.set(body, 8);
        return stamped.buffer;
      }
      case 'read_source_units': case 'read_source_passage':
        return answerSourceCommand(command, args);
      case 'wiki_judge_page_write': return judgePageWrite(args);
      case 'create_vault_text_file': {
        const path = relative(args.relativePath);
        if (files.has(path)) return false;
        write(path, String(args.content ?? ''));
        return true;
      }
      case 'write_vault_text_file':
        refuseUnlessAsStated(relative(args.relativePath), args.over as SaveOver);
        write(relative(args.relativePath), String(args.content ?? ''));
        return null;
      case 'remove_vault_entry':
        refuseUnlessAsStated(relative(args.relativePath), args.over as SaveOver);
        files.delete(relative(args.relativePath));
        mtimes.delete(relative(args.relativePath));
        changed();
        return null;
      case 'import_source_files': case 'import_offered_sources': {
        const copied = (args.sourcePaths as string[]).map((absolute) => importSource(absolute, 'sources'));
        const landed = copied.flatMap((row) => (row.status === 'added' || row.status === 'renamed' ? [row.relativePath!] : []));
        if (landed.length > 0) lastImport = { id: String(args.importId), copies: landed.map((path) => ({ path, content: text(path)! })) };
        changed();
        return copied;
      }
      case 'undo_source_import': {
        if (lastImport?.id !== args.importId) throw 'import-not-undoable';
        const { copies } = lastImport!;
        lastImport = null;
        const isKept = ({ path, content }: { path: string; content: string }) => text(path) !== content;
        for (const { path } of copies.filter((copy) => !isKept(copy))) files.delete(path);
        changed();
        return {
          removed: copies.filter(({ path }) => !files.has(path)).map(({ path }) => path),
          kept: copies.filter(({ path }) => files.has(path)).map(({ path }) => ({ relativePath: path, reason: 'changed' })),
        };
      }
      case 'search_source_units': return openVault.searchSources(args, (path) => carried(relative(path)));
      case 'close_source_search': openVault.closeSourceSearch(args); return null;
      case 'vault_connectors_change':
        return connectorsChangeAnswer(args.asked as ConnectorsChangeAsked, () => text(CONNECTORS) ?? null, (written) => write(CONNECTORS, written));
      default:
        return operation(command, args);
    }
  };

  return {
    root,
    invoke,
    calls,
    sent,
    requests,
    /** Claude Code in a terminal, for what only it does. */
    claude,
    writes,
    /** The files as the folder holds them now: text by path, and bytes for the binary ones. */
    files,
    mtimes,
    text,
    /** Runs `handler` on every write the folder's watcher would report, once the open folder holds it. */
    onChange(handler: () => void) {
      changeHandlers.add(handler);
      return () => {
        changeHandlers.delete(handler);
      };
    },
    /** Keeps every report of a write from the page, as a folder slow to read does, until the call returned. */
    holdChanges() {
      let release = () => {};
      changesHeld = new Promise((resolve) => { release = resolve; });
      return () => {
        changesHeld = null;
        release();
      };
    },
    /** Registers `callback` as the runtime's `transformCallback` does. */
    register(callback: Callback) {
      const id = callbackId++;
      callbacks.set(id, callback);
      return id;
    },
    unregister(id: number) {
      callbacks.delete(id);
    },
    emit,
    /** Sends each message down the `Channel` a command was handed, in order, as the runtime does. */
    channel(arg: unknown) {
      const id = (arg as { id: number }).id;
      let index = 0;
      return (message: unknown) => callbacks.get(id)?.({ message, index: index++ });
    },
    /** Changes a file's text inside one filesystem timestamp tick, before any watcher would see it. */
    replaceInPlace(path: string, content: string) {
      files.set(path, encode(content));
    },
    /** Writes as another program would, then the watcher reports it. */
    write,
    writeFiles(batch: Record<string, string>) {
      for (const [path, content] of Object.entries(batch)) store(path, content);
      changed();
    },
    agent: {
      read: emitRead,
      wait: emitWait,
      /** Writes the page once the person allowed it. */
      write: emitWrite,
      finish,
      answer,
      think: (thought: string) => { if (promptId !== null) update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: thought } }); },
      tool: (call: JsonRecord) => update({ sessionUpdate: 'tool_call', ...call }),
      update,
      get phase() { return phase; },
      get prompting() { return promptId !== null || claude.isWorking; },
      get starts() { return bridgeStarts + claude.talk.did.opened.length; },
      /** The folder and the servers the first one was started with. */
      get startedWith() {
        const [opened] = claude.talk.did.opened;
        if (opened) return { folder: opened.folder, servers: opened.servers };
        const params = sent.find(({ method }) => method === 'session/new')?.message.params as { cwd: string; mcpServers: unknown[] } | undefined;
        return params && { folder: params.cwd, servers: params.mcpServers };
      },
      /** How often the page wanted an agent, whether or not one came. */
      get asksToStart() { return asksToStart + claude.asksToOpen; },
      /** How often it was told to stop its turn, and how often it was ended itself. */
      get stops() { return sent.filter((line) => line.method === 'session/cancel').length + claude.talk.did.stopped.length; },
      get ends() { return calls.filter((call) => call.command === 'acp_stop').length + claude.talk.did.ended.length; },
      /** What the page calls it. */
      name: IS_CLAUDE_IN_TERMINAL ? 'Claude Code' : 'Claude Agent',
      /** Holds every start until it is said whether the agent starts. */
      holdStarts() {
        let mayStart = false;
        let release = () => {};
        const released = new Promise<void>((resolve) => { release = resolve; });
        startsHeld = () => released.then(() => mayStart);
        claude.hold(startsHeld);
        const settle = (starts: boolean) => () => { mayStart = starts; release(); };
        return { connect: settle(true), fail: settle(false) };
      },
    },
    vectors: {
      emit(status: VectorStatus) {
        vectorState = status;
        if (status.failure === 'modelGone') modelReady = false;
        else if (status.phase === 'ready' || status.phase === 'preparing') modelReady = true;
        emit('vault-vectors-status', { rootPath: root, status });
      },
      setFound(next: VectorFound) { found = next; },
    },
    /** Commands of one name, in the order the page sent them. */
    named: (command: string) => calls.filter((call) => call.command === command),
    /** Agent-protocol lines of one method, in the order the page sent them. */
    lines: (method: string) => sent.filter((line) => line.method === method).map((line) => line.message),
  };
}

export type LibraryBridge = ReturnType<typeof createLibraryBridge>;
