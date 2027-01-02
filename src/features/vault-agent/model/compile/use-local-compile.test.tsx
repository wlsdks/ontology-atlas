import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  scope: 'local:first#1',
  run: vi.fn(),
  resolveRun: null as ((end: import('./compile-turn-protocol').CompileTurnEnd | null) => void) | null,
  rejectRun: null as ((error: unknown) => void) | null,
  fileHandles: new Map<string, { getFile: () => Promise<{ text: () => Promise<string>; lastModified: number }> }>(),
  docs: [] as Array<{ slug: string; mtime: number; title?: string; frontmatter?: Record<string, unknown>; excerpt?: string; description?: string; tags?: string[] }>,
  card: { proposal: null } as { proposal: unknown },
  createDoc: vi.fn(),
  saveDoc: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('@/entities/vault-session', async () => {
  const { VaultConflictError } = await vi.importActual<typeof import('@/entities/vault-session')>('@/entities/vault-session');
  const readVault = () => ({
    fileHandles: mocks.fileHandles,
    manifest: { docs: mocks.docs },
    createDoc: mocks.createDoc,
    saveDoc: mocks.saveDoc,
    refresh: mocks.refresh,
  });
  return {
    VaultConflictError,
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
    useVaultSessionIdentityScope: () => mocks.scope,
  };
});

vi.mock('./run-compile-turn', () => ({
  runCompileTurn: (args: TurnArgs) => {
    mocks.run(args);
    return new Promise((resolve, reject) => {
      mocks.resolveRun = resolve;
      mocks.rejectRun = reject;
    });
  },
}));

vi.mock('./compile-consent-card', () => ({
  buildCompileConsentCard: () => mocks.card,
}));

import { opensLocally, useLocalCompile } from './use-local-compile';

type TurnArgs = Parameters<typeof import('./run-compile-turn').runCompileTurn>[0];
const DONE = { kind: 'done', proposals: [] } as const;
const turnArgs = () => mocks.run.mock.calls.at(-1)![0] as TurnArgs;
const settle = (end: Parameters<NonNullable<typeof mocks.resolveRun>>[0] = { ...DONE, proposals: [] }) => act(async () => { mocks.resolveRun?.(end); });

const args = {
  vaultRoot: '/vault',
  endpoint: { baseUrl: 'http://localhost:1234', model: 'local' },
  sources: [],
  labels: {
    createFile: (path: string) => `create ${path}`,
    modifyFile: (path: string) => `modify ${path}`,
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.scope = 'local:first#1';
  mocks.resolveRun = null;
  mocks.fileHandles.clear();
  mocks.docs = [];
  mocks.card = { proposal: null };
});

function setPage(text: string, mtime = 4242) {
  mocks.fileHandles.set('wiki/records', {
    getFile: async () => ({ text: async () => text, lastModified: mtime }),
  });
}

const source = (path: string, extra: Record<string, unknown> = {}) => ({
  path, name: path.split('/').at(-1)!, format: path.split('.').at(-1)!, bytes: 1, mtime: 1, state: 'not-compiled' as const, needsCompile: true, citedBy: [], ...extra,
});
const doc = (slug: string, title: string) => ({ slug, mtime: 1, title, frontmatter: {}, excerpt: '', description: '', tags: [] });

it('asks the app for one turn over the sources and pages the Library lists', async () => {
  mocks.docs = [doc('wiki/records', 'Records'), doc('wiki/_compile-log', 'Log'), doc('capabilities/pay', 'Pay')];
  const sources = [source('sources/plan.md', { reviewPages: ['wiki/records'] }), source('sources/scan.pdf', { reviewPages: ['wiki/records'] }), source('sources/b.md')];
  const hook = renderHook(() => useLocalCompile({ ...args, sources }));
  // With a page to revise, one source a turn leaves rounds for reading it.
  expect(hook.result.current.targets).toEqual(['sources/plan.md']);
  act(() => { void hook.result.current.run('compile plan', ['sources/plan.md', 'sources/scan.pdf']); });
  expect(turnArgs().turn).toEqual({
    vaultPath: '/vault', baseUrl: 'http://localhost:1234', model: 'local', brief: 'compile plan',
    targets: ['sources/plan.md', 'sources/scan.pdf'], reviewPages: ['wiki/records'],
    sources: [{ path: 'sources/plan.md', format: 'md' }, { path: 'sources/scan.pdf', format: 'pdf' }, { path: 'sources/b.md', format: 'md' }],
    pages: [{ slug: 'wiki/records', title: 'Records' }],
  });
});

it('opens the formats the app reads, however the row writes them', () => {
  expect(['md', ' .MD ', 'Html', 'pdf', '', 'zip'].map((format) => opensLocally(source('sources/a.md', { format })))).toEqual([true, true, true, false, false, false]);
});

it('shows each tool call as it starts and as it ends', async () => {
  const { result } = await start();
  const call = { callId: 'c1', name: 'read_source_text', args: { path: 'sources/plan.md' } };
  act(() => turnArgs().onEvent({ seq: 1, kind: 'toolCall', ...call, gate: null, previews: false }));
  expect(result.current.toolActivity).toEqual({ id: 'c1', name: call.name, args: call.args, phase: 'active', outcome: null });
  act(() => turnArgs().onEvent({ seq: 2, kind: 'toolResult', ...call, target: 'sources/plan.md', sentChars: 4, outcome: 'ok', summary: '', applied: false }));
  expect(result.current.toolActivity).toMatchObject({ id: 'c1', phase: 'complete', outcome: 'ok' });
  act(() => turnArgs().onEvent({ seq: 3, kind: 'sent', roundsUsed: 2, sentChars: 9, auditCount: 2 }));
  expect(result.current.toolActivity).toMatchObject({ id: 'c1', phase: 'complete' });
});

it('keeps why a turn ended early until the next one starts', async () => {
  const { result } = await start();
  act(() => turnArgs().onEvent({ seq: 1, kind: 'notice', code: 'no-tool-call', round: 1, cap: 10 }));
  expect(result.current.endedBy).toBe('no-tool-call');
  act(() => { void result.current.run('again'); });
  expect(result.current.endedBy).toBeNull();
});

async function start() {
  const hook = renderHook(() => useLocalCompile(args));
  act(() => { void hook.result.current.run('refresh wiki/records.md'); });
  await waitFor(() => expect(hook.result.current.status).toBe('running'));
  return hook;
}

function replacementCard() {
  mocks.card = { proposal: {
    id: 'compile-1',
    changes: [{ id: 'page-1', summary: 'update records',
      expectedMtime: 4242,
      files: [{ path: 'wiki/records.md', kind: 'modify', before: 'old human note', after: 'revised human note' }],
    }],
  } };
}

describe('local Compile reads and applies the same current Wiki snapshot', () => {
  it('refuses a page that can no longer be opened when Allow is pressed', async () => {
    setPage('old human note');
    replacementCard();
    const { result } = await start();
    await settle();
    mocks.fileHandles.set('wiki/records', { getFile: async () => { throw new Error('cannot read'); } });
    await act(async () => { await result.current.allow(); });
    expect(result.current.status).toBe('failed');
    expect(result.current.failure).toMatchObject({ kind: 'thrown', during: 'write' });
    expect(mocks.saveDoc).not.toHaveBeenCalled();
  });

  it('refuses a page that is gone when Allow is pressed', async () => {
    replacementCard();
    const { result } = await start();
    await settle();
    await act(async () => { await result.current.allow(); });
    expect(result.current.status).toBe('failed');
    expect(result.current.failure).toEqual({ kind: 'page-changed', paths: ['wiki/records.md'] });
    expect(mocks.createDoc).not.toHaveBeenCalled();
  });

  it('refuses a same-timestamp human edit after the card without writing', async () => {
    setPage('old human note');
    replacementCard();
    const { result } = await start();
    await settle();
    expect(mocks.saveDoc).not.toHaveBeenCalled();
    setPage('new human correction');
    await act(async () => { await result.current.allow(); });
    expect(result.current.status).toBe('failed');
    expect(mocks.saveDoc).not.toHaveBeenCalled();
    expect(mocks.createDoc).not.toHaveBeenCalled();
  });

  it('applies the consented bytes over the fresh read despite an older manifest', async () => {
    setPage('old human note');
    mocks.docs = [{ slug: 'wiki/records', mtime: 1000, title: 'Records', frontmatter: {}, excerpt: '', description: '', tags: [] }];
    replacementCard();
    const { result } = await start();
    await settle();
    await act(async () => { await result.current.allow(); });
    expect(mocks.saveDoc).toHaveBeenCalledWith('wiki/records', 'revised human note', { expectedText: 'old human note' });
    expect(result.current.status).toBe('written');
  });

  it('checks a later changed page before writing an earlier unchanged page', async () => {
    setPage('old human note');
    replacementCard();
    const proposal = mocks.card.proposal as { changes: Array<Record<string, unknown>> };
    proposal.changes.push({
      id: 'page-2', summary: 'update second',
      expectedMtime: 4242,
      files: [{ path: 'wiki/second.md', kind: 'modify', before: 'old second note', after: 'revised second note' }],
    });
    mocks.fileHandles.set('wiki/second', {
      getFile: async () => ({ text: async () => 'a later human correction', lastModified: 4242 }),
    });
    const { result } = await start();
    await settle();
    await act(async () => { await result.current.allow(); });
    expect(result.current.status).toBe('failed');
    expect(mocks.saveDoc).not.toHaveBeenCalled();
    expect(mocks.createDoc).not.toHaveBeenCalled();
  });

  it('retains confirmed saved pages and reload failure when a later write fails', async () => {
    setPage('old human note');
    replacementCard();
    const target = mocks.card.proposal as { changes: Array<Record<string, unknown>> };
    target.changes.push({ id: 'page-2', summary: 'new page',
      files: [{ path: 'wiki/new.md', kind: 'create', before: null, after: 'new page' }] });
    mocks.createDoc.mockRejectedValueOnce(new Error('disk full'));
    mocks.refresh.mockRejectedValueOnce(new Error('cannot reload'));
    const { result } = await start();
    await settle();
    await act(async () => { await result.current.allow(); });
    expect(result.current.status).toBe('failed');
    expect(result.current.writtenPaths).toEqual(['wiki/records.md']);
    expect(result.current.failure).toEqual({ kind: 'thrown', during: 'write', error: new Error('disk full') });
    expect(result.current.refreshFailure).toEqual({ thrown: new Error('cannot reload') });
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });
});

describe('useLocalCompile vault origin', () => {
  it('does not reopen a dismissed work surface when a stopped turn settles', async () => {
    const { result } = await start();
    act(() => result.current.stop());
    expect(result.current.status).toBe('idle');
    await settle();
    expect(result.current.status).toBe('idle');
    expect(result.current.card).toBeNull();
  });

  it('keeps the initiating vault scope on async work retained after the provider switches', async () => {
    mocks.scope = 'local:first#1';
    mocks.resolveRun = null;
    const { result, rerender } = renderHook(() => useLocalCompile(args));

    act(() => {
      void result.current.run('compile the current library');
    });
    await waitFor(() => expect(result.current.status).toBe('running'));
    expect(result.current.originVaultScope).toBe('local:first#1');

    mocks.scope = 'local:second#2';
    rerender();
    await settle();

    expect(result.current.status).toBe('idle');
    expect(result.current.card).toBeNull();
    expect(result.current.originVaultScope).toBe('local:first#1');
  });
});

for (const retirement of ['stop', 'unmount'] as const) {
  it(`stops the app's turn on ${retirement}`, async () => {
    const { result, unmount } = await start();
    const { signal } = turnArgs();
    expect(signal.aborted).toBe(false);
    act(() => { if (retirement === 'stop') result.current.stop(); else unmount(); });
    expect(signal.aborted).toBe(true);
    await settle({ kind: 'cancelled' });
  });
}

describe('useLocalCompile normalized failures', () => {
  it('keeps a failed model turn out of the approval state and allows retry', async () => {
    const { result } = await start();
    await settle({ kind: 'failed', code: 'failed', detail: 'invalid-provider-response: $.choices[0].message' });
    expect(result.current.status).toBe('failed');
    expect(result.current.failure).toEqual({ kind: 'turn', code: 'failed', detail: 'invalid-provider-response: $.choices[0].message' });
    expect(result.current.card).toBeNull();
    await act(async () => { await result.current.allow(); });
    expect(mocks.createDoc).not.toHaveBeenCalled();
    expect(mocks.saveDoc).not.toHaveBeenCalled();
    act(() => { void result.current.run('retry'); });
    await waitFor(() => expect(result.current.status).toBe('running'));
    await settle();
    expect(result.current.status).toBe('waiting');
    expect(result.current.failure).toBeNull();
  });

  it('keeps which refusal it was, and no sentence', async () => {
    const { result } = await start();
    await settle({ kind: 'failed', code: 'audit-blocked', detail: null });
    expect(result.current.failure).toEqual({ kind: 'turn', code: 'audit-blocked', detail: null });
  });

  it('says so when there is no app, and when the app refused to start', async () => {
    const { result } = await start();
    await settle(null);
    expect(result.current.failure).toMatchObject({ kind: 'thrown', error: { code: 'app-required' } });
    act(() => { void result.current.run('again'); });
    await act(async () => { mocks.rejectRun?.('request-too-large: 262144'); });
    expect(result.current.status).toBe('failed');
    expect(result.current.failure).toEqual({ kind: 'thrown', during: 'turn', error: 'request-too-large: 262144' });
  });

  it('goes back to rest when the app itself ended the turn', async () => {
    const { result } = await start();
    await settle({ kind: 'cancelled' });
    expect(result.current.status).toBe('idle');
    expect(result.current.card).toBeNull();
  });
});
