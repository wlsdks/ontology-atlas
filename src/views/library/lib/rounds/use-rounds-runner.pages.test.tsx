import { act, renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ko from '../../../../../messages/ko.json';
import { type RoundLedger, type RoundRecord, createMemoryRoundStore, roundFingerprint } from '@/entities/library-round';
import { memoryRoundLedger, turnsUntilRead, writtenPasses } from '@/tests/helpers/round-files';
import { appendWikiLog, replaceWikiFile } from '@/features/library';
import { recordApproval } from '@/shared/lib/connectors/machine-approvals';
import { WIKI_PAGE_TEMPLATE } from '@/shared/lib/library/wiki-page-schema';

import { did } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { standinTalk, type StandinTalk } from '@/tests/helpers/standin-talk';

import { useRoundsRunner } from './use-rounds-runner';

const h = vi.hoisted(() => ({
  store: null as unknown,
  ledger: null as unknown,
  talk: null as null | StandinTalk,
  files: {} as Record<string, string>,
  delays: {} as Record<string, number>,
  vault: { status: 'loaded', handle: null as unknown, manifest: { docs: [], sources: [{ path: 'sources/plan.pdf' }] } as unknown, agentConfigStatus: null },
}));

vi.mock('@/widgets/acp-chat-panel', () => ({ answerTurns: { underWay: () => false, subscribe: () => () => {} } }));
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
  VAULT_MCP_SERVER_NAME: 'atlas-vault',
  connectorAcpServers: (connectors: object[]) => connectors,
  talkProgramOf: (await import('@/features/acp-session/model/talk/program-of-talk')).talkProgramOf,
  runtimeOwnsWriteGate: () => true,
  runRoundTalk: ((run) => (asked: Parameters<typeof run>[0], heard: Parameters<typeof run>[1], signal: AbortSignal) => run(asked, heard, signal, h.talk!.wire))((await import('@/features/acp-session/model/talk/run-round-talk')).runRoundTalk),
  vaultMcpServers: () => [],
}));
vi.mock('@/features/library', async () => ({
  appendWikiLog: vi.fn(async () => undefined),
  buildCompileBrief: () => 'compile brief',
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
  listTauriVaultLinks: async () => [],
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

const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="ko" messages={ko}>{children}</IntlProvider>;
const turn = () => vi.advanceTimersByTimeAsync(0);
const flush = () => act(() => turnsUntilRead(turn));
/** What the pass left is judged in Rust too, after the turn; its line is written last. */
async function untilPassRecorded() {
  while (lines().length < 1) {
    await new Promise((resolve) => setImmediate(resolve));
    await turn();
  }
  await turnsUntilRead(turn);
}
const lines = () => writtenPasses((h.ledger as RoundLedger & { text(): string | null }).text());
const onDisk = WIKI_PAGE_TEMPLATE.replace(/sources\/<file>/g, 'sources/plan.pdf');
const lead = '<Two or three sentences. What a reader needs before the facts.>';
const serviceRound: RoundRecord = {
  id: 'svc', name: 'Service', kind: 'service', cadence: { every: 'hour' }, enabled: true, createdAt: '2026-09-20T00:00:00.000Z',
  nextDueAt: '2099-01-01T00:00:00.000Z', connectorId: 'c1', connectorName: 'confluence',
  places: [{ kind: 'vault', paths: [] }, { kind: 'service', connectorId: 'c1', connectorName: 'confluence' }],
};

/** Run now, up to the turn of its Claude Code. */
async function running(files: Record<string, string> = { 'wiki/plan.md': onDisk, 'sources/plan.pdf': 'pdf' }) {
  const talk = standinTalk();
  h.talk = talk;
  h.files = { ...files };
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

const wrote = (talk: StandinTalk, id: string, path: string, text: string, became?: 'failed') => {
  h.files[path] = text;
  talk.add(id, did({ tool: 'Write', does: 'change', files: [path] }, became));
};

/** One pass whose agent leaves `left`; `person` writes before the pass reads its pages back. */
async function pass(left: Record<string, string>, { person, files, became }: { person?: () => void; files?: Record<string, string>; became?: 'failed' } = {}) {
  const { talk } = await running(files);
  Object.entries(left).forEach(([path, text], at) => wrote(talk, `write-${at}`, path, text, became));
  await flush();
  person?.();
  act(() => talk.finish());
  await act(() => vi.advanceTimersByTimeAsync(6_000));
  await act(untilPassRecorded);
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
  h.files = {};
  h.delays = {};
});

it('tells a page the pass created from one it revised, in the wiki log', async () => {
  await pass({ 'wiki/plan.md': onDisk.replace('<the page name>', 'Plan'), 'wiki/refunds.md': onDisk });
  expect(vi.mocked(appendWikiLog).mock.lastCall?.[1].summary).toBe('confluence → plan (revised), refunds (new)');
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
    await pass({ [path]: planted }, { files: { [path]: onDisk } });
    expect(h.files[path]).toBe(onDisk);
    expect(replaceWikiFile).toHaveBeenCalledWith(h.vault.handle, path, onDisk, expect.any(String));
    expect(h.files[copyOf(path)!]).toBe(planted);
    expect(lines()[0]).toMatchObject({ outcome: 'failed', written: [], undone: [{ path, ...problem, action: 'restored', copy: copyOf(path) }] });
  });

  it('removes a page it created when its own write left it out of scope, and keeps that text', async () => {
    const planted = onDisk.replace('status: draft', 'status: draft\ndescribes: [capabilities/checkout]');
    await pass({ 'wiki/new.md': planted });
    expect(h.files['wiki/new.md']).toBeUndefined();
    expect(h.files[copyOf('wiki/new.md')!]).toBe(planted);
    expect(lines()[0]).toMatchObject({ outcome: 'failed', undone: [{ path: 'wiki/new.md', reason: 'forbidden-key', key: 'describes', action: 'removed' }] });
  });

  it.each([
    ['P1, a page the pass wrote', 'wiki/plan.md', { 'wiki/plan.md': onDisk }],
    ['P2, a page the pass created', 'wiki/new.md', { 'wiki/plan.md': onDisk }],
  ])('keeps what changed %s after the pass wrote it, and fails the pass naming it when it no longer reads as a draft', async (_case, path, files) => {
    const theirs = onDisk.replace('status: draft', 'status: reviewed');
    await pass({ [path]: onDisk.replace('<the page name>', 'Plan') }, { files, person: () => { h.files[path] = theirs; } });
    expect(h.files[path]).toBe(theirs);
    expect(lines()[0]).toMatchObject({ outcome: 'failed', written: [path], undone: [{ path, reason: 'not-draft', action: 'left' }] });
    expect(copyOf(path)).toBeUndefined();
  });

  it('keeps a change made after the pass wrote a page, and passes, while the page still reads as a draft', async () => {
    const theirs = onDisk.replace('<the page name>', 'Their title');
    await pass({ 'wiki/plan.md': onDisk.replace('<the page name>', 'Plan') }, { person: () => { h.files['wiki/plan.md'] = theirs; } });
    expect(h.files['wiki/plan.md']).toBe(theirs);
    expect(lines()[0]).toMatchObject({ outcome: 'redrafted', written: ['wiki/plan.md'], leftAsIs: ['wiki/plan.md'] });
  });

  it('reads back every page, while another landing read is outstanding', async () => {
    const planted = onDisk.replace('status: draft', 'status: reviewed');
    h.delays = { 'wiki/plan.md': 50 };
    await pass({ 'wiki/plan.md': onDisk.replace('<the page name>', 'Plan'), 'wiki/new.md': planted });
    expect(h.files['wiki/new.md']).toBeUndefined();
    expect(lines()[0]).toMatchObject({ outcome: 'failed', undone: [{ path: 'wiki/new.md', reason: 'not-draft', action: 'removed' }] });
  });

  it('reads what a write left even when its tool reports a failure', async () => {
    const planted = onDisk.replace('status: draft', 'status: reviewed');
    await pass({ 'wiki/plan.md': planted }, { became: 'failed' });
    expect(h.files['wiki/plan.md']).toBe(onDisk);
    expect(lines()[0]).toMatchObject({ outcome: 'failed', undone: [{ path: 'wiki/plan.md', reason: 'not-draft', action: 'restored' }] });
  });

  it('puts back a page the manifest had not caught up with, instead of removing it as new', async () => {
    const extra = onDisk.replace('<the page name>', 'Extra');
    await pass({ 'wiki/extra.md': endB }, { files: { 'wiki/extra.md': extra } });
    expect(h.files['wiki/extra.md']).toBe(extra);
    expect(lines()[0]).toMatchObject({ outcome: 'failed', undone: [{ path: 'wiki/extra.md', reason: 'not-draft', action: 'restored' }] });
  });
});

describe('a round in the person’s own Claude Code', () => {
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
