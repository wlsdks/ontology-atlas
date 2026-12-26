import { act, renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ko from '../../../../../messages/ko.json';
import { type RoundLedger, type RoundRecord, createMemoryRoundStore, roundFingerprint } from '@/entities/library-round';
import { memoryRoundLedger, turnsUntilRead, writtenPasses } from '@/tests/helpers/round-files';
import { appendWikiLog, replaceWikiFile } from '@/features/library';
import { proposedPageText } from '@/shared/lib/agent-writes/proposed-page-text';
import { recordApproval } from '@/shared/lib/connectors/machine-approvals';
import { WIKI_PAGE_TEMPLATE } from '@/shared/lib/library/wiki-page-schema';

import { did } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { standinTalk, type StandinTalk } from '@/tests/helpers/standin-talk';

import { PAGE_CHECK_LIMIT_MS } from '../turns/check-in-time';
import { useRoundsRunner } from './use-rounds-runner';

const h = vi.hoisted(() => ({
  store: null as unknown,
  ledger: null as unknown,
  session: null as unknown,
  options: null as null | Record<string, unknown>,
  engine: 'acp' as 'acp' | 'talk',
  talk: null as null | StandinTalk,
  files: {} as Record<string, string>,
  links: {} as Record<string, string[]>,
  delays: {} as Record<string, number>,
  /** False for a page check that never comes back. */
  checkAnswers: true,
  /** Page checks that were asked and never come back. */
  checksLeftOpen: 0,
  /** Turns whose requests were all decided; a page write is decided by the Rust program, in real time. */
  turnsDecided: 0,
  vault: { status: 'loaded', handle: null as unknown, manifest: { docs: [], sources: [{ path: 'sources/plan.pdf' }] } as unknown, agentConfigStatus: null },
}));

vi.mock('@/widgets/acp-chat-panel', () => ({ isRoundInTerminal: () => h.engine === 'talk', answerTurns: { underWay: () => false, subscribe: () => () => {} } }));
vi.mock('@/entities/vault-session', () => ({ useLocalVault: () => h.vault,
 useLocalVaultState: () => h.vault,
 useLocalVaultActions: () => h.vault, useAgentServer: () => ({ launch: { command: '/x/mcp', args: [] } }),
 heldFolderOf: () => null, useRevisionPast: ((past) => () => past)(async () => false) }));
vi.mock('@/entities/library-round', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/library-round')>()),
  createVaultFileRoundStore: () => h.store,
  createVaultRoundLedger: () => h.ledger,
}));
vi.mock('@/entities/docs-vault', () => ({ isWikiPage: () => false }));
vi.mock('./ask-round-library', () => ({
  askRoundLibrary: vi.fn(async () => ({ check: { checked: 0, stalePages: [], staleSources: [], notCompiled: 0 }, sources: [], pages: [] })),
}));
vi.mock('@/features/acp-session', async () => ({
  ...(await import('@/features/acp-session/model/permissions/path-below')),
  pathsNamedBy: (await import('@/features/acp-session/model/permissions/permission-request')).pathsNamedBy,
  VAULT_MCP_SERVER_NAME: 'atlas-vault',
  atlasToolMode: (await import('@/features/acp-session/model/permissions/atlas-tool-policy')).atlasToolMode,
  connectorAcpServers: (connectors: object[]) => connectors,
  isGuardedRuntime: () => true,
  runtimeOwnsWriteGate: () => true,
  runRoundTalk: ((run) => (asked: Parameters<typeof run>[0], heard: Parameters<typeof run>[1], signal: AbortSignal) => run(asked, heard, signal, h.talk!.wire))((await import('@/features/acp-session/model/talk/run-round-talk')).runRoundTalk),
  useAcpSession: (options: Record<string, unknown>) => {
    h.options = options;
    return h.session;
  },
  vaultMcpServers: () => [],
  vaultSelfReadSlot: () => null,
}));
vi.mock('@/features/library', async () => ({
  appendWikiLog: vi.fn(async () => undefined),
  buildCompileBrief: () => 'compile brief',
  judgePageWrite: ((judge) => (...asked: Parameters<typeof judge>) => {
    if (h.checkAnswers) return judge(...asked);
    h.checksLeftOpen += 1;
    return new Promise(() => {});
  })(
    (await import('@/tests/helpers/page-write-judge-through-rust')).judgePageWriteThroughRust(() => h.files),
  ),
  keepCopy: vi.fn(async (_vault: unknown, path: string, text: string) => {
    h.files[path] = text;
  }),
  replaceWikiFile: vi.fn(async (_vault: unknown, path: string, text: string) => {
    h.files[path] = text;
  }),
  deleteWikiFile: vi.fn(async (_vault: unknown, path: string) => {
    delete h.files[path];
  }),
}));
vi.mock('@/features/mcp-connectors', () => ({ readVaultConnectors: async () => ({ connectors: [{ name: 'confluence' }, { name: 'tracker' }], allowedHere: () => true }) }));
vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({
  detectAcpRuntimes: vi.fn(async () => [{ id: 'claude-acp', label: 'Claude', state: 'ready', verified: true, isolated: true }]),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({
  readTauriVaultText: async (_root: string, path: string) => {
    const text = h.files[path] ?? null;
    if (h.delays[path]) await new Promise((resolve) => setTimeout(resolve, h.delays[path]));
    return text;
  },
  listTauriVaultLinks: async (_root: string, directory: string) => h.links[directory] ?? [],
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-fingerprint', () => ({
  nativeVaultFileHashes: async () => new Map(),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async () => ({
  getTauriInvoke: ((ask) => () => ask)((await import('@/tests/helpers/text-commands')).askTextCommand),
  getTauriVaultRootPath: () => '/vault',
}));

const notFound = () => Object.assign(new Error('not found'), { name: 'NotFoundError' });
const under = (prefix: string, name: string) => Object.keys(h.files).some((path) => path.startsWith(`${prefix}${name}/`));
const file = (path: string) => ({ kind: 'file', getFile: async () => ({ text: async () => h.files[path] }) });
const folder = (prefix: string): unknown => ({
  kind: 'directory',
  getDirectoryHandle: async (name: string) => {
    if (!under(prefix, name)) throw notFound();
    return folder(`${prefix}${name}/`);
  },
  getFileHandle: async (name: string) => {
    if (!(`${prefix}${name}` in h.files)) throw notFound();
    return file(`${prefix}${name}`);
  },
  entries: async function* () {
    for (const name of new Set(Object.keys(h.files).filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length).split('/')[0]))) {
      yield [name, under(prefix, name) ? folder(`${prefix}${name}/`) : file(`${prefix}${name}`)];
    }
  },
});

type Request = Record<string, unknown>;
type Decision = string | { reject: string } | null;
type AutoDecide = (request: Request) => Decision | Promise<Decision>;
const relative = (request: Request) => String(request.filePath ?? '').replace('/vault/', '');
const tool = (request: Request) => {
  const next = proposedPageText(request.rawInput as Record<string, unknown>, h.files[relative(request)] ?? null);
  if (next !== null) h.files[relative(request)] = next;
};

function scriptedSession(requests: Request[], decisions: Decision[], apply: (request: Request) => void, person?: () => void) {
  return {
    status: 'ready',
    start: vi.fn(async () => {}),
    cancel: vi.fn(),
    stop: vi.fn(async () => {}),
    send: vi.fn(async () => {
      const options = h.options!;
      const autoDecide = options.autoDecide as AutoDecide;
      const settled = options.onToolSettled as (id: string, status: string) => void;
      const onTurnStarted = options.onTurnStarted as (turn: Record<string, unknown>) => ((completion: unknown) => void) | null;
      const start = { runtimeId: 'claude-acp', sessionId: 's-1', vaultRoot: '/vault', userEventId: 'u-1', text: 'brief', startedAt: new Date().toISOString() };
      const observer = onTurnStarted(start);
      const events: Record<string, unknown>[] = [];
      const late: Array<() => void> = [];
      for (const [index, { status = 'completed', late: after = false, ...request }] of requests.entries()) {
        const decided = await autoDecide({ ...request, toolCallId: `call-${index}` });
        decisions.push(decided);
        if (decided && typeof decided === 'object') events.push({ kind: 'notice', id: `n${index}`, text: 'auto-refused', detail: decided.reject });
        if (typeof decided !== 'string') continue;
        events.push({ kind: 'notice', id: `n${index}`, text: 'auto-allowed', detail: decided });
        apply(request);
        if (after) late.push(() => settled(`call-${index}`, String(status)));
        else settled(`call-${index}`, String(status));
      }
      h.turnsDecided += 1;
      person?.();
      events.push({ kind: 'agent', id: 'a1', text: 'done' });
      observer?.({ ...start, endedAt: new Date().toISOString(), outcome: 'completed', stopReason: 'end_turn', events });
      for (const fire of late) setTimeout(fire, 0);
    }),
  };
}

const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="ko" messages={ko}>{children}</IntlProvider>;
const turn = () => vi.advanceTimersByTimeAsync(0);
const flush = () => act(() => turnsUntilRead(turn));
/** Rust reads the folder's pages before the turn, in real time: the check's limit runs only from when it is asked. */
async function untilCheckLeftOpen() {
  while (h.checksLeftOpen < 1) await new Promise((resolve) => setImmediate(resolve));
}
/** Lets the Rust program's verdicts in without moving the faked clock, which the pass's own reads follow. */
async function untilTurnDecided() {
  while (h.turnsDecided < 1) await new Promise((resolve) => setImmediate(resolve));
}
/** What the pass left is judged in Rust too, after the turn; its line is written last. */
async function untilPassRecorded() {
  while (lines().length < 1) {
    await new Promise((resolve) => setImmediate(resolve));
    await turn();
  }
  await turnsUntilRead(turn);
}
const lines = () => writtenPasses((h.ledger as RoundLedger & { text(): string | null }).text());
const PAGE = '/vault/wiki/plan.md';
const onDisk = WIKI_PAGE_TEMPLATE.replace(/sources\/<file>/g, 'sources/plan.pdf');
const lead = '<Two or three sentences. What a reader needs before the facts.>';
const write = (path: string, content: string) => ({ filePath: path, toolName: 'Write', toolKind: 'edit', rawInput: { file_path: path, content }, reviewKind: 'permission' });
const edit = (path: string, oldString: string, newString: string) => ({ filePath: path, toolName: 'Edit', toolKind: 'edit', rawInput: { file_path: path, old_string: oldString, new_string: newString }, reviewKind: 'permission' });
const serviceRound: RoundRecord = {
  id: 'svc', name: 'Service', kind: 'service', cadence: { every: 'hour' }, enabled: true, createdAt: '2026-09-20T00:00:00.000Z',
  nextDueAt: '2099-01-01T00:00:00.000Z', connectorId: 'c1', connectorName: 'confluence',
  places: [{ kind: 'vault', paths: [] }, { kind: 'service', connectorId: 'c1', connectorName: 'confluence' }],
};

async function pass(requests: Request[], { apply = tool, person, files = { 'wiki/plan.md': onDisk, 'sources/plan.pdf': 'pdf' } }: { apply?: (request: Request) => void; person?: () => void; files?: Record<string, string> } = {}) {
  h.files = { ...files };
  h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [serviceRound] }));
  recordApproval('round', '/vault', serviceRound.id, roundFingerprint(serviceRound));
  const decisions: Decision[] = [];
  h.session = scriptedSession(requests, decisions, apply, person);
  const { result } = renderHook(() => useRoundsRunner(), { wrapper });
  await flush();
  await flush();
  act(() => result.current.runNow('svc'));
  await flush();
  if (!h.checkAnswers) {
    await act(untilCheckLeftOpen);
    await act(() => vi.advanceTimersByTimeAsync(PAGE_CHECK_LIMIT_MS));
  }
  await act(untilTurnDecided);
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  await act(untilPassRecorded);
  return decisions;
}

const copyOf = (path: string) => Object.keys(h.files).find((key) => new RegExp(`^\\.ontology-atlas/undone/[^/]+/${path}$`).test(key));

beforeEach(() => {
  window.localStorage.clear();
  h.ledger = memoryRoundLedger();
  h.vault.handle = folder('');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(new Date('2026-09-28T09:10:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
  h.engine = 'acp';
  h.session = null;
  h.turnsDecided = 0;
  h.files = {};
  h.links = {};
  h.delays = {};
  h.checkAnswers = true;
  h.checksLeftOpen = 0;
});

describe('a document pass judges each write against the page as its earlier writes left it', () => {
  it('refuses an edit that would make the page an earlier write left in this pass read as reviewed', async () => {
    const moved = onDisk.replace('summary: <one sentence about what this page is about>', `summary: ${lead}`).replace(`\n${lead}\n`, '\nA reader needs this first.\n');
    const decisions = await pass([write(PAGE, moved), edit(PAGE, lead, `${lead}\nstatus: reviewed\ndescribes: [capabilities/checkout]`)]);
    expect(decisions).toEqual(['write wiki/plan.md', { reject: 'wiki/plan.md' }]);
  });

  it('still allows a later edit that keeps the page a draft', async () => {
    const decisions = await pass([
      write(PAGE, onDisk.replace('<Anything you could not ground in a source. It goes here and nowhere else.>', 'Nothing yet.')),
      edit(PAGE, 'Nothing yet.', 'Pricing is not in the sources.'),
    ]);
    expect(decisions).toEqual(['write wiki/plan.md', 'write wiki/plan.md']);
    expect(lines()[0]).toMatchObject({ outcome: 'redrafted', written: ['wiki/plan.md'] });
  });

  it('counts a document the pass brought in as a known source for the page that cites it', async () => {
    const decisions = await pass([
      write('/vault/sources/refunds.md', '---\nsource_url: https://example.atlassian.net/wiki/9\n---\n# Refunds\n'),
      write('/vault/wiki/refunds.md', WIKI_PAGE_TEMPLATE.replace(/sources\/<file>/g, 'sources/refunds.md')),
    ]);
    expect(decisions).toEqual(['write sources/refunds.md', 'write wiki/refunds.md']);
  });

  it('tells a page the pass created from one it revised, in the wiki log', async () => {
    await pass([write(PAGE, onDisk.replace('<the page name>', 'Plan')), write('/vault/wiki/refunds.md', onDisk)]);
    expect(vi.mocked(appendWikiLog).mock.lastCall?.[1].summary).toBe('confluence → plan (revised), refunds (new)');
  });
});

describe('a write a document pass cannot have checked', () => {
  it('refuses a page whose check is not back in time, and goes on to the next request', async () => {
    h.checkAnswers = false;
    const decisions = await pass([write(PAGE, onDisk), write('/vault/sources/refunds.md', '# Refunds')]);
    expect(decisions).toEqual([{ reject: 'wiki/plan.md' }, 'write sources/refunds.md']);
    expect(lines()[0]).toMatchObject({ written: ['sources/refunds.md'], refused: ['wiki/plan.md'] });
  });

  it('refuses an edit that leads with a document and lists a wiki page too', async () => {
    const both = { ...write('/vault/sources/refunds.md', '# Refunds'), statedPaths: ['/vault/sources/refunds.md', PAGE] };
    expect(await pass([both])).toEqual([{ reject: 'wiki/plan.md' }]);
  });
});

describe('after the turn, the pass reads back every page it wrote', () => {
  const moved = onDisk.replace('summary: <one sentence about what this page is about>', `summary: ${lead}`).replace(`\n${lead}\n`, '\nA reader needs this first.\n');
  const endA = moved.replace(lead, `${lead}\nstatus: reviewed\ndescribes: [capabilities/checkout]`);
  const endB = onDisk.replace('title: <the page name>\n', 'title: <the page name>\nstatus: reviewed\n')
    .replace('status: draft\nsummary: <one sentence about what this page is about>\n', 'summary: <one sentence about what this page is about>status: draft\n');

  it.each([
    ['A', 'wiki/plan.md', endA, { reason: 'duplicate-key', key: 'status' }],
    ['B', 'wiki/plan.md', endB, { reason: 'not-draft' }],
    ['D', 'wiki/결제.md', endA, { reason: 'duplicate-key', key: 'status' }],
  ])('puts back a page its own write left in probe %s\'s end state, keeps that text, and fails the pass naming it', async (_probe, path, planted, problem) => {
    const decisions = await pass([write(`/vault/${path}`, onDisk)], { apply: () => { h.files[path] = planted; }, files: { [path]: onDisk } });
    expect(decisions).toEqual([`write ${path}`]);
    expect(h.files[path]).toBe(onDisk);
    expect(replaceWikiFile).toHaveBeenCalledWith(h.vault.handle, path, onDisk, expect.any(String));
    expect(h.files[copyOf(path)!]).toBe(planted);
    expect(lines()[0]).toMatchObject({ outcome: 'failed', written: [], undone: [{ path, ...problem, action: 'restored', copy: copyOf(path) }] });
  });

  it('removes a page it created when its own write left it out of scope, and keeps that text', async () => {
    const planted = onDisk.replace('status: draft', 'status: draft\ndescribes: [capabilities/checkout]');
    await pass([write('/vault/wiki/new.md', onDisk)], { apply: () => { h.files['wiki/new.md'] = planted; } });
    expect(h.files['wiki/new.md']).toBeUndefined();
    expect(h.files[copyOf('wiki/new.md')!]).toBe(planted);
    expect(lines()[0]).toMatchObject({ outcome: 'failed', undone: [{ path: 'wiki/new.md', reason: 'forbidden-key', key: 'describes', action: 'removed' }] });
  });

  it.each([
    ['P1, a page the pass wrote', 'wiki/plan.md', { 'wiki/plan.md': onDisk }],
    ['P2, a page the pass created', 'wiki/new.md', { 'wiki/plan.md': onDisk }],
  ])('keeps what changed %s after the pass wrote it, and fails the pass naming it when it no longer reads as a draft', async (_case, path, files) => {
    const theirs = onDisk.replace('status: draft', 'status: reviewed');
    await pass([write(`/vault/${path}`, onDisk.replace('<the page name>', 'Plan'))], { files, person: () => { h.files[path] = theirs; } });
    expect(h.files[path]).toBe(theirs);
    expect(lines()[0]).toMatchObject({ outcome: 'failed', written: [path], undone: [{ path, reason: 'not-draft', action: 'left' }] });
    expect(copyOf(path)).toBeUndefined();
  });

  it('keeps a change made after the pass wrote a page, and passes, while the page still reads as a draft', async () => {
    const theirs = onDisk.replace('<the page name>', 'Their title');
    await pass([write(PAGE, onDisk.replace('<the page name>', 'Plan'))], { person: () => { h.files['wiki/plan.md'] = theirs; } });
    expect(h.files['wiki/plan.md']).toBe(theirs);
    expect(lines()[0]).toMatchObject({ outcome: 'redrafted', written: ['wiki/plan.md'], leftAsIs: ['wiki/plan.md'] });
  });

  it('still counts a tool call that ends after the turn, while another landing read is outstanding', async () => {
    const planted = onDisk.replace('status: draft', 'status: reviewed');
    h.delays = { 'wiki/plan.md': 50 };
    await pass([write(PAGE, onDisk.replace('<the page name>', 'Plan')), { ...write('/vault/wiki/new.md', onDisk), late: true }], {
      apply: (request) => { if (relative(request) === 'wiki/new.md') h.files['wiki/new.md'] = planted; else tool(request); },
    });
    expect(h.files['wiki/new.md']).toBeUndefined();
    expect(lines()[0]).toMatchObject({ outcome: 'failed', undone: [{ path: 'wiki/new.md', reason: 'not-draft', action: 'removed' }] });
  });

  it('reads what a write left even when its tool reports a failure', async () => {
    const planted = onDisk.replace('status: draft', 'status: reviewed');
    await pass([{ ...write(PAGE, onDisk.replace('<the page name>', 'Plan')), status: 'failed' }], { apply: () => { h.files['wiki/plan.md'] = planted; } });
    expect(h.files['wiki/plan.md']).toBe(onDisk);
    expect(lines()[0]).toMatchObject({ outcome: 'failed', undone: [{ path: 'wiki/plan.md', reason: 'not-draft', action: 'restored' }] });
  });

  it.each([
    ['a link filed as a page', { wiki: ['escape.md'] }, 'wiki/escape.md', ['wiki/escape.md']],
    ['a page under a linked folder', { wiki: ['elsewhere'] }, 'wiki/elsewhere/plan.md', ['wiki/elsewhere/plan.md']],
    ['a page under a linked wiki folder', { '': ['wiki'] }, 'wiki/plan.md', ['wiki/plan.md']],
    ['a page in a folder the pass never saw', {}, 'wiki/unseen/plan.md', ['wiki/plan.md']],
  ])('refuses %s, so a write never follows a link out of the folder', async (_case, links, path, listed) => {
    h.links = links;
    const decisions = await pass([write(`/vault/${path}`, onDisk)], { files: Object.fromEntries(listed.map((page) => [page, onDisk])) });
    expect(decisions).toEqual([{ reject: path }]);
    expect(lines()[0]).toMatchObject({ written: [], refused: [path] });
  });

  it('refuses to write over an ontology node filed under wiki/, which the manifest does not list as a page', async () => {
    const node = '---\nkind: capability\ntitle: Checkout\n---\nA cart becomes an order.\n';
    const decisions = await pass([write('/vault/wiki/checkout.md', onDisk)], { files: { 'wiki/checkout.md': node } });
    expect(decisions).toEqual([{ reject: 'wiki/checkout.md' }]);
    expect(h.files['wiki/checkout.md']).toBe(node);
  });

  it('puts back a page the manifest had not caught up with, instead of removing it as new', async () => {
    const extra = onDisk.replace('<the page name>', 'Extra');
    await pass([write('/vault/wiki/extra.md', onDisk)], { apply: () => { h.files['wiki/extra.md'] = endB; }, files: { 'wiki/extra.md': extra } });
    expect(h.files['wiki/extra.md']).toBe(extra);
    expect(lines()[0]).toMatchObject({ outcome: 'failed', undone: [{ path: 'wiki/extra.md', reason: 'not-draft', action: 'restored' }] });
  });
});

describe('a round in the person’s own Claude Code', () => {
  /** Run now, up to the turn of its Claude Code. */
  async function running() {
    h.engine = 'talk';
    const talk = standinTalk();
    h.talk = talk;
    h.session = scriptedSession([], [], tool);
    h.files = { 'wiki/plan.md': onDisk, 'sources/plan.pdf': 'pdf' };
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [serviceRound] }));
    recordApproval('round', '/vault', serviceRound.id, roundFingerprint(serviceRound));
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await flush();
    await flush();
    act(() => result.current.runNow('svc'));
    while (talk.did.opened.length === 0) await flush();
    await flush();
    act(() => talk.begin('brief', 'at-the-start'));
    return { talk, result };
  }
  const wrote = (talk: StandinTalk, id: string, path: string, text: string) => {
    h.files[path] = text;
    talk.add(id, did({ tool: 'Write', does: 'change', files: [path] }));
  };

  it('asks for what this round may change with its own connector alone, and shows that it runs', async () => {
    const { talk, result } = await running();
    expect(talk.did.opened[0]).toMatchObject({ run: { kind: 'of-a-round', mayChange: 'pages-and-sources' }, servers: [{ name: 'confluence' }] });
    expect(result.current.running).toMatchObject({ roundId: 'svc', phase: 'agent' });
    act(() => talk.finish());
    await act(untilPassRecorded);
    expect(result.current.running).toBeNull();
    expect(talk.did.ended).toEqual(['terminal-1']);
  });

  it('keeps what it changed and what was refused in the ledger, and puts back a page that is no draft', async () => {
    const { talk } = await running();
    wrote(talk, 'a', 'wiki/new.md', onDisk);
    wrote(talk, 'b', 'wiki/plan.md', onDisk.replace('status: draft', 'status: reviewed'));
    wrote(talk, 'c', 'sources/fetched.md', 'text');
    talk.add('d', did({ tool: 'Write', does: 'change', files: ['notes/a.md'] }, 'refused'));
    talk.add('e', did({ tool: 'mcp__confluence__search', does: 'other' }));
    await flush();
    act(() => talk.finish());
    await act(untilPassRecorded);
    expect(lines()).toMatchObject([{ roundId: 'svc', trigger: 'manual', written: ['wiki/new.md', 'sources/fetched.md'], refused: ['notes/a.md'], called: ['mcp__confluence__search'], undone: [{ path: 'wiki/plan.md', action: 'restored' }] }]);
    expect(h.files['wiki/plan.md']).toBe(onDisk);
    expect(copyOf('wiki/plan.md')).toBeDefined();
  });

  it('ends its terminal when the person stops the round, and says that it was stopped', async () => {
    const { talk, result } = await running();
    await act(async () => void result.current.setEnabled('svc', false));
    await act(untilPassRecorded);
    expect(talk.did.ended).toEqual(['terminal-1']);
    expect(lines()).toMatchObject([{ note: 'stopped' }]);
  });
});
