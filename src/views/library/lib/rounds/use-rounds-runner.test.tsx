import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ko from '../../../../../messages/ko.json';
import {
  type MapCheckSchedule,
  type RoundLedger,
  type RoundPassEntry,
  type RoundRecord,
  type RoundStore,
  createMapCheckStore,
  createMemoryRoundStore,
  createRoundLedger,
  createRoundStore,
  nextDueAt,
  roundFingerprint,
} from '@/entities/library-round';
import { workRuns } from '@/features/work-run';
import { forgetMachineApprovals, readMachineApprovals, recordApproval } from '@/shared/lib/connectors/machine-approvals';
import { forClosedWindow } from '@/shared/lib/desktop-shell/closed-window';
import { ledgerThroughRust, memoryFinishedCheck, memoryRoundLedger, turnsUntilRead, writtenPasses } from '@/tests/helpers/round-files';

import { askRoundLibrary } from './ask-round-library';
import { useRoundsRunner } from './use-rounds-runner';

/**
 * Runner against a session whose handshake never answers (`acp_start` held open) and a Mac with no
 * agent. Store and ledger are real over memory.
 */

type Session = {
  status: string;
  start: ReturnType<typeof vi.fn>;
  send: ReturnType<typeof vi.fn>;
  cancel: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
};

const h = vi.hoisted(() => ({
  /** Turns whose requests were all decided; a page write is decided by the Rust program, in real time. */
  turnsDecided: 0,
  engine: 'acp' as 'acp' | 'talk',
  store: null as unknown,
  ledger: null as unknown,
  mapCheckStore: null as unknown,
  finishedCheck: null as unknown,
  mayStart: vi.fn(async () => true),
  check: vi.fn(),
  stopCheck: vi.fn(async () => undefined),
  runtimes: [] as unknown[],
  session: null as unknown,
  options: null as null | Record<string, unknown>,
  vault: {
    status: 'loaded',
    handle: { name: 'vault' },
    manifest: { docs: [], sources: [] } as unknown,
    agentConfigStatus: null,
  },
  own: { markSelfWrite: vi.fn(), unmarkSelfWrite: vi.fn() },
  agentServer: { launch: { command: '/Applications/Ontology Atlas.app/mcp', args: [] } },
  /** What the folder's file holds of servers, all of them allowed here. */
  servers: [] as object[],
  files: {} as Record<string, string>,
  onRead: null as null | ((path: string) => void),
  undo: vi.fn(),
  roundTalk: vi.fn(async (..._asked: unknown[]) => ({ isWhole: true, answer: 'Two capabilities lack a source path.', given: [] })),
  recover: vi.fn(async (): Promise<unknown> => null),
  /** Folders an answer is on its way into. */
  answers: { folders: new Set<string>(), listeners: new Set<() => void>() },
}));

vi.mock('@/widgets/acp-chat-panel', () => ({
  isRoundInTerminal: () => h.engine === "talk",
  answerTurns: {
    underWay: (rootPath: string) => h.answers.folders.has(rootPath),
    subscribe: (listener: () => void) => {
      h.answers.listeners.add(listener);
      return () => h.answers.listeners.delete(listener);
    },
  },
}));

vi.mock('@/shared/lib/git/tauri-recheck', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/git/tauri-recheck')>()),
  gitRecheckUndo: h.undo,
  gitRecheckRecover: h.recover,
}));
vi.mock('@/entities/vault-session', async () => ({
  ownWrite: (await import('@/entities/vault-session/model/local-vault/own-write')).ownWrite,
  useLocalVault: () => h.vault,
  useLocalVaultState: () => h.vault,
  useLocalVaultActions: () => h.vault,
  useAgentServer: () => h.agentServer,
  heldFolderOf: () => null,
  useRevisionPast: ((past) => () => past)(async () => false),
}));
vi.mock('@/entities/library-round', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/library-round')>()),
  createVaultFileRoundStore: () => h.store,
  createVaultRoundLedger: () => h.ledger,
  createVaultFileMapCheckStore: () => h.mapCheckStore,
  openFinishedMapCheckFile: () => h.finishedCheck,
}));
vi.mock('@/shared/lib/automations/tauri-map-check', () => ({ mapCheckMayStart: h.mayStart, runMapCheck: h.check, stopMapCheck: h.stopCheck }));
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
  runRoundTalk: h.roundTalk,
  useAcpSession: (options: Record<string, unknown>) => {
    h.options = options;
    return h.session;
  },
  vaultMcpServers: () => [],
  vaultSelfReadSlot: () => null,
}));
vi.mock('@/features/library', async () => ({
  appendWikiLog: vi.fn(async () => undefined),
  completedAcpReadEvent: (await import('@/features/library/model/library-work-activity')).completedAcpReadEvent,
  buildCompileBrief: () => 'compile brief',
  judgePageWrite: (await import('@/tests/helpers/page-write-judge-through-rust')).judgePageWriteThroughRust(() => h.files),
  writeWikiFile: vi.fn(async (_vault: unknown, path: string, text: string) => {
    h.files[path] = text;
  }),
  deleteWikiFile: vi.fn(async (_vault: unknown, path: string) => {
    delete h.files[path];
  }),
}));
vi.mock('@/features/mcp-connectors', () => ({
  /** Read once by who holds the list, as the hook reads the file. */
  useVaultConnectors: () => useState(() => ({ connectors: h.servers, allowedHere: () => true }))[0],
  readVaultConnectors: async () => ({ connectors: h.servers, allowedHere: () => true }),
}));
vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({
  detectAcpRuntimes: vi.fn(async () => h.runtimes),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({
  listTauriVaultLinks: async () => [],
  readTauriVaultText: async (_root: string, path: string) => {
    h.onRead?.(path);
    return h.files[path] ?? null;
  },
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-fingerprint', () => ({
  nativeVaultFileHashes: async () => new Map(),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async () => ({
  getTauriInvoke: ((ask) => () => ask)((await import('@/tests/helpers/text-commands')).askTextCommand),
  getTauriVaultRootPath: (handle: { root?: string }) => handle.root ?? '/vault',
}));

const noWiki = { name: 'vault', getDirectoryHandle: async () => { throw Object.assign(new Error('missing'), { name: 'NotFoundError' }); } };
const READY_CLAUDE = { id: 'claude-acp', label: 'Claude', state: 'ready', verified: true, isolated: true };

function review(id: string, name: string): RoundRecord {
  return {
    id,
    name,
    kind: 'ontology',
    cadence: { every: '6h' },
    enabled: true,
    query: '',
    createdAt: '2026-09-25T00:00:00.000Z',
    // Far ahead, so the clock never runs it: every pass here is a "Run now".
    nextDueAt: '2099-01-01T00:00:00.000Z',
  };
}

/** The handshake is held open: `start()` never settles, as `acp_start` does under the bridge's `--acp hang`. */
function hangingSession(): Session {
  return {
    status: 'starting',
    start: vi.fn(() => new Promise<void>(() => {})),
    send: vi.fn(async () => {}),
    cancel: vi.fn(),
    stop: vi.fn(async () => {}),
  };
}

const store = () => h.store as RoundStore & { text(): string | null };
const ledger = () => h.ledger as RoundLedger & { text(): string | null };
/** The ledger as written, not as a reader interprets it. */
const ledgerLines = () =>
  (ledger().text() ?? '').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);

function wrapper({ children }: { children: ReactNode }) {
  return (
    <IntlProvider locale="ko" messages={ko}>
      {children}
    </IntlProvider>
  );
}

/** One file of the folder, in memory. */
function memoryFile(text: string | null = null) {
  const file = {
    text,
    read: async () => file.text,
    write: async (next: string) => {
      file.text = next;
    },
  };
  return file;
}

beforeEach(() => {
  h.turnsDecided = 0;
  h.engine = 'acp';
  h.ledger = memoryRoundLedger();
  h.mapCheckStore = createMapCheckStore(memoryFile());
  h.finishedCheck = memoryFinishedCheck(memoryFile());
  h.session = hangingSession();
  window.localStorage.clear();
});

const turn = () => vi.advanceTimersByTimeAsync(0);
const flush = () => act(() => turnsUntilRead(turn));

describe('a round the folder switched on, on a Mac that never allowed it', () => {
  it('opens no agent session on the first tick, and runs once this Mac allows it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    try {
      const overdue = { ...review('shared', 'Tidy the map'), query: 'a focus the folder chose', nextDueAt: '2026-01-01T00:00:00.000Z' };
      h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [overdue] }));
      h.runtimes = [READY_CLAUDE];
      const session = h.session as Session;
      const { result } = renderHook(() => useRoundsRunner(), { wrapper });
      await flush();
      await flush();
      expect(result.current.rounds).toHaveLength(1);
      expect(result.current.agent).toBe('ready');

      await act(() => vi.advanceTimersByTimeAsync(2_100));
      expect(session.start).not.toHaveBeenCalled();
      expect(ledgerLines()).toEqual([]);
      expect([...result.current.notAllowedHere]).toEqual(['shared']);
      act(() => result.current.runNow('shared'));
      await flush();
      expect(session.start).not.toHaveBeenCalled();

      act(() => {
        expect(result.current.allow('shared')).toBe(true);
      });
      await flush();
      await flush();
      expect(session.start).toHaveBeenCalledTimes(1);
      expect(result.current.running).toMatchObject({ roundId: 'shared', phase: 'agent' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('goes to the servers the folder has when it begins, not to the ones it had when Atlas opened', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    h.servers = [{ url: 'https://mcp.old.example/mcp' }];
    try {
      h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [review('mine', 'Tidy the map')] }));
      h.runtimes = [READY_CLAUDE];
      const { result } = renderHook(() => useRoundsRunner(), { wrapper });
      await flush();
      await flush();
      h.servers = [{ url: 'https://mcp.new.example/mcp' }, { url: 'https://mcp.allowed-later.example/mcp' }];
      act(() => { result.current.allow('mine'); });
      act(() => { result.current.runNow('mine'); });
      await flush();
      await flush();
      expect((h.session as Session).start).toHaveBeenCalledTimes(1);
      const { mcpServers, readMoreServers } = h.options as { mcpServers: object[]; readMoreServers?: () => Promise<object[]> };
      expect([...mcpServers, ...(await readMoreServers?.() ?? [])]).toEqual(h.servers);
    } finally {
      h.servers = [];
      vi.useRealTimers();
    }
  });

  it('asks again when somebody else changes a round this Mac allowed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    try {
      const check: RoundRecord = {
        id: 'check',
        name: 'Pages still match',
        kind: 'consistency',
        cadence: { every: 'hour' },
        enabled: true,
        onStale: 'mark',
        createdAt: '2026-09-25T00:00:00.000Z',
        nextDueAt: '2026-01-01T00:00:00.000Z',
      };
      h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [check] }));
      h.runtimes = [];
      const { result } = renderHook(() => useRoundsRunner(), { wrapper });
      await flush();
      await flush();
      act(() => {
        result.current.allow('check');
      });
      await flush();
      await flush();
      expect(ledgerLines()).toHaveLength(1);
      expect(result.current.notAllowedHere.size).toBe(0);

      await store().upsert({ ...check, onStale: 'redraft', nextDueAt: '2026-01-01T00:00:00.000Z' });
      await act(async () => {
        await result.current.refresh();
      });
      expect([...result.current.notAllowedHere]).toEqual(['check']);
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(ledgerLines()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('what Rust hears of the schedules, for a closed window', () => {
  const next = review('kept', 'Tidy the map');
  const mount = () => renderHook(() => useRoundsRunner(), { wrapper });

  it('is nothing until the folder was read, and nothing again once the page leaves', async () => {
    recordApproval('round', '/vault', next.id, roundFingerprint(next));
    const kept = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [next] }));
    let reads = () => {};
    const isRead = new Promise<void>((resolve) => { reads = resolve; });
    h.store = { ...kept, read: async () => { await isRead; return kept.read(); } };
    const { unmount } = mount();
    await act(async () => {});
    expect(forClosedWindow().schedules).toBeNull();
    reads();
    await waitFor(() => expect(forClosedWindow().schedules).toEqual({ isRunning: false, nextAt: Date.parse(next.nextDueAt) }));
    unmount();
    expect(forClosedWindow().schedules).toBeNull();
  });

  it('is that there are none with no folder open, but not while the folder of a returning window is away', () => {
    const vault = { ...h.vault };
    Object.assign(h.vault, { status: 'idle', restoreAttempted: true });
    try {
      const first = mount();
      expect(forClosedWindow().schedules).toEqual({ isRunning: false, nextAt: null });
      first.unmount();
      Object.defineProperty(window, 'atlasReturns', { value: { hadFolder: true, installedUpdate: null }, configurable: true });
      mount();
      expect(forClosedWindow().schedules).toBeNull();
    } finally {
      Reflect.deleteProperty(window, 'atlasReturns');
      Object.assign(h.vault, vault);
    }
  });
});

describe('the app-wide clock at rest', () => {
  it('hands every screen the same value across ten idle ticks, so none of them re-renders', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    try {
      h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [review('later', 'Tidy the map')] }));
      h.runtimes = [];
      let renders = 0;
      const { result, rerender } = renderHook(() => {
        renders += 1;
        return useRoundsRunner();
      }, { wrapper });
      await act(() => vi.advanceTimersByTimeAsync(2_100));
      await flush();
      const settled = result.current;
      const rendersBefore = renders;

      for (let tick = 0; tick < 10; tick += 1) await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(renders - rendersBefore).toBe(0);
      expect(result.current).toBe(settled);
      // The shell above the provider re-rendering for its own reasons hands down the same value.
      rerender();
      expect(result.current).toBe(settled);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the rounds runner', () => {
  it('ends a pass stuck in the agent handshake on Pause, keeps the round paused, and runs the next round', async () => {
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [review('first', 'Ontology refinement'), review('second', 'Second review')] }));
    h.runtimes = [READY_CLAUDE];
    const session = h.session as Session;
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await waitFor(() => expect(result.current.rounds).toHaveLength(2));
    await waitFor(() => expect(result.current.agent).toBe('ready'));
    act(() => {
      result.current.allow('first');
      result.current.allow('second');
    });

    act(() => result.current.runNow('first'));
    await waitFor(() => expect(result.current.running).toMatchObject({ roundId: 'first', phase: 'agent' }));
    expect(session.start).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.setEnabled('first', false);
    });
    // The header's "running now · <name>" goes with the pass, and the pass says why it ended.
    await waitFor(() => expect(result.current.running).toBeNull());
    expect(ledgerLines()).toEqual([expect.objectContaining({ roundId: 'first', outcome: 'failed', note: 'stopped', summary: '' })]);
    expect(session.stop).toHaveBeenCalled();
    // The stopped pass's own bookkeeping does not undo the pause.
    expect((await store().read()).state.rounds.find((round) => round.id === 'first')?.enabled).toBe(false);

    // The one-pass lock is free: another round's own "Run now" starts its pass.
    act(() => result.current.runNow('second'));
    await waitFor(() => expect(result.current.running).toMatchObject({ roundId: 'second', phase: 'agent' }));
    await act(async () => {
      await result.current.remove('second');
    });
    await waitFor(() => expect(result.current.running).toBeNull());
    expect(ledgerLines().map((line) => [line.roundId, line.note])).toEqual([['first', 'stopped'], ['second', 'stopped']]);
    expect((await store().read()).state.rounds.map((round) => round.id)).toEqual(['first']);
  });

  it('records a review that had no agent as failed, with no summary claiming it completed', async () => {
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [review('first', 'Ontology refinement')] }));
    h.runtimes = [];
    const { detectAcpRuntimes } = await import('@/shared/lib/agent-chat/tauri-acp');
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await waitFor(() => expect(result.current.rounds).toHaveLength(1));
    // Both scans answered (the fast one and the login probe), and neither found an agent.
    await waitFor(() => expect(vi.mocked(detectAcpRuntimes).mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(result.current.agent).toBe('none');
    act(() => {
      result.current.allow('first');
    });

    act(() => result.current.runNow('first'));
    await waitFor(() => expect(ledgerLines()).toHaveLength(1));
    expect(ledgerLines()[0]).toMatchObject({ roundId: 'first', outcome: 'failed', note: 'no-agent', agentTurns: 0, summary: '' });
    expect((h.session as Session).start).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.running).toBeNull());
  });
});

describe('the clock, the lock and the folder', () => {
  type Decision = string | { reject: string } | null;

  const at = (id: string, overrides: Partial<RoundRecord> = {}): RoundRecord => ({
    id,
    name: `Round ${id}`,
    kind: 'ontology',
    cadence: { every: 'hour' },
    enabled: true,
    query: '',
    createdAt: '2026-09-20T00:00:00.000Z',
    nextDueAt: '2026-09-28T06:00:00.000Z',
    ...overrides,
  });
  const allowHere = (record: RoundRecord) => recordApproval('round', '/vault', record.id, roundFingerprint(record));
  /** A time on this machine's wall clock, the clock an hourly round keeps to in any zone. */
  const onThisClock = (hours: number, minutes = 0) => new Date(2026, 8, 28, hours, minutes);
  const lines = () => writtenPasses((h.ledger as RoundLedger & { text(): string | null }).text());
  const advance = async (ms: number) => {
    await act(() => vi.advanceTimersByTimeAsync(ms));
    await flush();
  };
  /** A run asks one file after another, so it settles in a few turns of the queue. */
  const settle = async () => {
    for (let turn = 0; turn < 4; turn += 1) await flush();
  };

  /** Puts another folder on screen, with its own files and one due document check. The files of the folder left stay with the caller. */
  async function switchFolder(rerender: () => void) {
    const due = at('new-folder-check', { kind: 'consistency', onStale: 'mark' });
    recordApproval('round', '/other', due.id, roundFingerprint(due));
    h.mapCheckStore = createMapCheckStore(memoryFile());
    h.finishedCheck = memoryFinishedCheck(memoryFile());
    h.ledger = memoryRoundLedger();
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [due] }));
    h.vault = { ...h.vault, handle: { ...noWiki, root: '/other' } as never };
    rerender();
    await settle();
  }

  function scriptedSession(requests: Record<string, unknown>[], decisions: Decision[]) {
    return {
      status: 'ready',
      start: vi.fn(async () => {}),
      send: vi.fn(async () => {
        const options = h.options!;
        const autoDecide = options.autoDecide as (request: Record<string, unknown>) => Decision | Promise<Decision>;
        const onTurnStarted = options.onTurnStarted as (turn: Record<string, unknown>) => ((completion: unknown) => void) | null;
        const start = { runtimeId: 'claude-acp', sessionId: 's-1', vaultRoot: '/vault', userEventId: 'u-1', text: 'brief', startedAt: new Date().toISOString() };
        const observer = onTurnStarted(start);
        const events: Record<string, unknown>[] = [];
        for (const request of requests) {
          const decided = await autoDecide(request);
          decisions.push(decided);
          if (decided && typeof decided === 'object') events.push({ kind: 'notice', id: `n${events.length}`, text: 'auto-refused', detail: decided.reject });
          else if (typeof decided === 'string') events.push({ kind: 'notice', id: `n${events.length}`, text: 'auto-allowed', detail: decided });
        }
        h.turnsDecided += 1;
        events.push({ kind: 'agent', id: 'a1', text: 'Two capabilities lack a source path.' });
        observer?.({ ...start, endedAt: new Date().toISOString(), outcome: 'completed', stopReason: 'end_turn', events });
      }),
      cancel: vi.fn(),
      stop: vi.fn(async () => {}),
    };
  }

  beforeEach(() => {
    h.options = null;
    h.onRead = null;
    h.runtimes = [];
    h.vault = { status: 'loaded', handle: noWiki, manifest: { docs: [], sources: [] }, agentConfigStatus: null };
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(new Date('2026-09-28T09:10:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('the map check', () => {
    const nightly = (overrides: Partial<MapCheckSchedule> = {}): MapCheckSchedule => ({
      id: 'nightly', name: 'Check the map', kind: 'mapCheck', cadence: { daily: '03:00', weekdaysOnly: false }, enabled: true,
      createdAt: '2026-09-20T00:00:00.000Z', nextDueAt: '2026-09-28T03:00:00.000Z', ...overrides,
    });
    const found = { conceptId: 'elements/memory', rule: 'namesGoneFile', path: 'src/old.ts', date: null, daysBehind: null };
    const answer = (findings: unknown[]) => ({
      outcome: 'checked', branch: 'main', concepts: 2, compared: 2, notDated: 0, leftOut: [], partlyListed: false, hasCode: true, findings, totalFindings: findings.length, wallMs: 5, cpuMs: 5,
    });
    let scheduleFile: ReturnType<typeof memoryFile>;

    async function openFolder(schedule: MapCheckSchedule, rounds: RoundRecord[] = [], { allowed = true } = {}) {
      scheduleFile = memoryFile(JSON.stringify({ v: 1, rounds: [schedule] }));
      h.mapCheckStore = createMapCheckStore(scheduleFile);
      h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds }));
      if (allowed) recordApproval('round', '/vault', schedule.id, roundFingerprint(schedule));
      rounds.forEach(allowHere);
      const { result } = renderHook(() => useRoundsRunner(), { wrapper });
      await flush();
      await flush();
      return result;
    }
    const checks = async () => (await (h.ledger as RoundLedger).read()).mapChecks;
    const lastCard = () => [...workRuns.read().runs.values()].findLast((entry) => entry.kind === 'scheduled')!.run as { unseen: boolean; phase: string };

    beforeEach(() => {
      h.mayStart.mockReset().mockResolvedValue(true);
      h.check.mockReset().mockResolvedValue(answer([found]));
      h.stopCheck.mockClear();
    });

    it('waits on a busy computer without the turn, lets a due schedule run, and starts when there is room', async () => {
      h.mayStart.mockResolvedValue(false);
      const check = at('check', { kind: 'consistency', onStale: 'mark' });
      const result = await openFolder(nightly(), [check]);
      const roundsBefore = nightly().nextDueAt;
      await advance(2_100);
      expect(lines().map((line) => line.roundId)).toEqual(['check']);
      expect(h.check).not.toHaveBeenCalled();
      expect(result.current.running).toBeNull();
      expect([...result.current.mapCheck.waiting]).toEqual(['nightly']);
      expect(result.current.mapCheck.schedules[0]!.nextDueAt).toBe(roundsBefore);
      h.mayStart.mockResolvedValue(true);
      await advance(60_000);
      expect(h.check).toHaveBeenCalledWith('/vault', expect.any(String));
      expect(result.current.mapCheck.waiting.size).toBe(0);
      expect(await checks()).toMatchObject([{ roundId: 'nightly', trigger: 'catch-up', end: 'checked' }]);
      expect(result.current.mapCheck.schedules[0]!.nextDueAt > roundsBefore).toBe(true);
      expect(result.current.mapCheck.finishedId).toBe((await checks())[0]!.id);
      expect(store().text()).not.toContain('mapCheck');
    });

    it('starts at once on Run now while it waits, without asking about the computer', async () => {
      h.mayStart.mockResolvedValue(false);
      const result = await openFolder(nightly());
      await advance(2_100);
      const asked = h.mayStart.mock.calls.length;
      act(() => result.current.runNow('nightly'));
      await flush();
      await flush();
      expect(await checks()).toMatchObject([{ trigger: 'manual', end: 'checked' }]);
      expect(h.mayStart).toHaveBeenCalledTimes(asked);
    });

    it('does not ask about the computer, nor run, for a check that arrived with the folder', async () => {
      const result = await openFolder(nightly(), [], { allowed: false });
      await advance(2_100);
      act(() => result.current.runNow('nightly'));
      await advance(60_000);
      expect(h.mayStart).not.toHaveBeenCalled();
      expect(h.check).not.toHaveBeenCalled();
      expect([...result.current.notAllowedHere]).toEqual(['nightly']);
    });

    it('leaves the tile something to read only when a first check finds something or a later one something new', async () => {
      const result = await openFolder(nightly({ nextDueAt: '2099-01-01T00:00:00.000Z' }));
      act(() => result.current.runNow('nightly'));
      await flush();
      await flush();
      expect(lastCard()).toMatchObject({ unseen: true, phase: 'ended' });
      act(() => result.current.runNow('nightly'));
      await flush();
      await flush();
      expect((await checks()).map((run) => run.counts?.newFindings)).toEqual([0, 0]);
      expect((await checks()).map((run) => run.counts?.isFirst)).toEqual([true, false]);
      expect(lastCard().unseen).toBe(false);
      expect(await result.current.mapCheck.readFinished()).toMatchObject({ status: 'ok', check: { findings: [{ isNew: false }] } });
    });

    it('stops by the run it started when paused, gives the turn back and stays paused', async () => {
      h.check.mockReturnValue(new Promise(() => {}));
      const result = await openFolder(nightly({ nextDueAt: '2099-01-01T00:00:00.000Z' }));
      act(() => result.current.runNow('nightly'));
      await flush();
      expect(result.current.running).toMatchObject({ roundId: 'nightly', phase: 'checking' });
      await act(async () => {
        await result.current.setEnabled('nightly', false);
      });
      await flush();
      expect(h.stopCheck).toHaveBeenCalledWith(h.check.mock.calls[0]![1]);
      expect(result.current.running).toBeNull();
      expect(await checks()).toMatchObject([{ end: 'stopped' }]);
      expect(result.current.mapCheck.schedules[0]!.enabled).toBe(false);
    });

    it('is saved and allowed here in its own file, and an edit to another kind moves it out', async () => {
      h.store = createMemoryRoundStore();
      const result = await openFolder(nightly({ id: 'first' }));
      const before = store().text();
      const added = nightly({ nextDueAt: '2099-01-01T00:00:00.000Z' });
      await act(async () => {
        expect(await result.current.save(added)).toEqual({ ok: true, startedNow: false });
      });
      expect(store().text()).toBe(before);
      expect(result.current.mapCheck.schedules.map((schedule) => schedule.id)).toEqual(['first', 'nightly']);
      expect(result.current.notAllowedHere.size).toBe(0);
      const review = at('nightly', { nextDueAt: '2099-01-01T00:00:00.000Z' });
      await act(async () => {
        expect(await result.current.update(review)).toBe(true);
      });
      expect(result.current.mapCheck.schedules.map((schedule) => schedule.id)).toEqual(['first']);
      expect(result.current.rounds).toEqual([review]);
      expect(result.current.notAllowedHere.size).toBe(0);
      await act(async () => {
        expect(await result.current.remove('first')).toBe(true);
      });
      expect(readMachineApprovals().allowed('round', '/vault', 'first')).toBeNull();
      expect(JSON.parse(scheduleFile.text!).rounds).toEqual([]);
    });

    it('asks for a check a day overdue as one, and keeps it waiting when the computer still has no room', async () => {
      h.mayStart.mockResolvedValue(false);
      const result = await openFolder(nightly({ nextDueAt: '2026-09-27T09:00:00.000Z' }));
      await advance(2_100);
      expect(h.mayStart).toHaveBeenCalledWith({ overdue: true });
      expect(h.check).not.toHaveBeenCalled();
      expect([...result.current.mapCheck.waiting]).toEqual(['nightly']);
    });

    it('stops when its folder is left, stays due there, and leaves the next folder its own schedules and its turn', async () => {
      let answerLate: (value: unknown) => void = () => {};
      h.check.mockReturnValue(new Promise((resolve) => { answerLate = resolve; }));
      scheduleFile = memoryFile(JSON.stringify({ v: 1, rounds: [nightly()] }));
      h.mapCheckStore = createMapCheckStore(scheduleFile);
      h.store = createMemoryRoundStore();
      const leftLedger = h.ledger as RoundLedger;
      const leftResult = memoryFile();
      h.finishedCheck = memoryFinishedCheck(leftResult);
      recordApproval('round', '/vault', 'nightly', roundFingerprint(nightly()));
      const { result, rerender } = renderHook(() => useRoundsRunner(), { wrapper });
      await settle();
      act(() => result.current.runNow('nightly'));
      await flush();
      expect(result.current.running?.roundId).toBe('nightly');

      await switchFolder(rerender);
      expect(h.stopCheck).toHaveBeenCalledWith(h.check.mock.calls[0]![1]);
      await act(async () => answerLate(answer([found])));
      await settle();
      expect(leftResult.text).toBeNull();
      expect((await leftLedger.read()).mapChecks).toMatchObject([{ roundId: 'nightly', end: 'stopped', counts: null }]);
      expect(JSON.parse(scheduleFile.text!).rounds[0]).toEqual(nightly());
      expect(result.current.rounds.map((round) => round.id)).toEqual(['new-folder-check']);
      expect(result.current.mapCheck).toMatchObject({ schedules: [], runs: [] });
      await advance(2_100);
      expect(ledgerLines().map((line) => [line.roundId, line.outcome])).toEqual([['new-folder-check', 'held']]);
      expect(result.current.running).toBeNull();
    });

    it('records a check that finished as its folder was left, there and nowhere else', async () => {
      const memory = h.ledger as RoundLedger;
      let writeLine: () => void = () => {};
      const writing = new Promise<void>((resolve) => { writeLine = resolve; });
      h.ledger = { read: memory.read, append: async (line: never) => { await writing; await memory.append(line); } };
      scheduleFile = memoryFile(JSON.stringify({ v: 1, rounds: [nightly()] }));
      h.mapCheckStore = createMapCheckStore(scheduleFile);
      h.store = createMemoryRoundStore();
      recordApproval('round', '/vault', 'nightly', roundFingerprint(nightly()));
      const { result, rerender } = renderHook(() => useRoundsRunner(), { wrapper });
      await settle();
      act(() => result.current.runNow('nightly'));
      await settle();
      await switchFolder(rerender);
      await act(async () => writeLine());
      await settle();
      expect((await memory.read()).mapChecks).toMatchObject([{ end: 'checked' }]);
      expect(JSON.parse(scheduleFile.text!).rounds[0].nextDueAt > nightly().nextDueAt).toBe(true);
      expect(result.current.mapCheck).toMatchObject({ schedules: [], runs: [], finishedId: null });
      expect(result.current.running).toBeNull();
      expect(ledgerLines().map((line) => line.roundId)).toEqual(['new-folder-check']);
    });

    it('stops when the app takes the clock away', async () => {
      h.check.mockReturnValue(new Promise(() => {}));
      h.mapCheckStore = createMapCheckStore(memoryFile(JSON.stringify({ v: 1, rounds: [nightly()] })));
      h.store = createMemoryRoundStore();
      recordApproval('round', '/vault', 'nightly', roundFingerprint(nightly()));
      const { result, unmount } = renderHook(() => useRoundsRunner(), { wrapper });
      await settle();
      act(() => result.current.runNow('nightly'));
      await flush();
      unmount();
      await settle();
      expect(h.stopCheck).toHaveBeenCalledWith(h.check.mock.calls[0]![1]);
      expect(await checks()).toMatchObject([{ end: 'stopped' }]);
    });

    it('stops when its permission on this computer is taken back, and keeps nothing it found', async () => {
      h.check.mockReturnValue(new Promise(() => {}));
      const result = await openFolder(nightly({ nextDueAt: '2099-01-01T00:00:00.000Z' }));
      act(() => result.current.runNow('nightly'));
      await flush();
      act(() => recordApproval('round', '/vault', 'another', 'another definition'));
      await settle();
      expect(result.current.running?.roundId).toBe('nightly');
      act(() => forgetMachineApprovals());
      await settle();
      expect(h.stopCheck).toHaveBeenCalledWith(h.check.mock.calls[0]![1]);
      expect(result.current.running).toBeNull();
      expect(await checks()).toMatchObject([{ end: 'stopped', counts: null }]);
      expect(await result.current.mapCheck.readFinished()).toEqual({ status: 'none' });
    });

    it('names the last check that compared something as the finished one', async () => {
      const result = await openFolder(nightly({ nextDueAt: '2099-01-01T00:00:00.000Z' }));
      act(() => result.current.runNow('nightly'));
      await settle();
      const finishedId = result.current.mapCheck.finishedId;
      h.check.mockResolvedValue({ ...answer([]), compared: 0, notDated: 2 });
      act(() => result.current.runNow('nightly'));
      await settle();
      expect((await checks()).map((run) => run.end)).toEqual(['checked', 'nothingCompared']);
      expect(result.current.mapCheck.finishedId).toBe(finishedId);
      expect(await result.current.mapCheck.readFinished()).toMatchObject({ status: 'ok', check: { id: finishedId } });
    });

    it('keeps the run and names the file when the ledger refuses its line', async () => {
      const memory = h.ledger as RoundLedger;
      h.ledger = { read: memory.read, append: async () => Promise.reject(new Error('locked')) };
      const result = await openFolder(nightly());
      await advance(2_100);
      expect(result.current.mapCheck.unrecorded.get('nightly')).toMatchObject({
        run: { end: 'checked' }, files: ['.ontology-atlas/rounds-ledger.jsonl'],
      });
      expect(result.current.mapCheck.finishedId).toBe(result.current.mapCheck.unrecorded.get('nightly')!.run.id);
    });
  });

  it('keeps an overdue document round for the first tick after the folder is read', async () => {
    const check = at('check', { kind: 'consistency', onStale: 'mark', nextDueAt: '2026-09-28T02:00:00.000Z' });
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [check] }));
    allowHere(check);
    h.vault = { status: 'loading', handle: noWiki, manifest: null, agentConfigStatus: null };
    const { rerender } = renderHook(() => useRoundsRunner(), { wrapper });
    await flush();
    await advance(2_100);
    expect(lines()).toEqual([]);
    h.vault = { status: 'loaded', handle: h.vault.handle, manifest: { docs: [], sources: [] }, agentConfigStatus: null };
    rerender();
    await advance(60_000);
    expect(lines().map((line) => [line.roundId, line.outcome, line.trigger])).toEqual([['check', 'held', 'catch-up']]);
  });

  it('runs the due schedules beside one of a kind it does not know', async () => {
    const mark = at('mark', { kind: 'consistency', onStale: 'mark' });
    const newer = { id: 'n', name: 'Nightly tidy', kind: 'tidy', enabled: true, nextDueAt: '2026-09-28T06:00:00.000Z' };
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [newer, mark] }));
    allowHere(mark);
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await settle();
    await advance(2_100);
    expect(lines().map((line) => line.roundId)).toEqual(['mark']);
    expect(result.current.state?.newer).toEqual([newer]);
    expect(JSON.parse(store().text()!).rounds).toContainEqual(newer);
  });

  it('holds a due round that may ask an agent until the sign-in check has answered, and runs the others', async () => {
    const review = at('r', { nextDueAt: '2026-09-28T02:00:00.000Z' });
    const redraft = at('redraft', { kind: 'consistency', onStale: 'redraft' });
    const mark = at('mark', { kind: 'consistency', onStale: 'mark' });
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [review, redraft, mark] }));
    for (const round of [review, redraft, mark]) allowHere(round);
    h.session = scriptedSession([], []);
    const signIn = Promise.withResolvers<unknown[]>();
    const { detectAcpRuntimes } = await import('@/shared/lib/agent-chat/tauri-acp');
    vi.mocked(detectAcpRuntimes).mockResolvedValueOnce([]).mockReturnValueOnce(signIn.promise as ReturnType<typeof detectAcpRuntimes>);
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await settle();
    await advance(2_100);
    await settle();
    expect(result.current.agent).toBe('checking');
    expect(lines().map((line) => line.roundId)).toEqual(['mark']);
    await act(async () => signIn.resolve([READY_CLAUDE]));
    await advance(60_000);
    await settle();
    expect(lines().map((line) => [line.roundId, line.outcome])).toEqual([['mark', 'held'], ['redraft', 'held'], ['r', 'reviewed']]);
  });

  it('starts nothing that may ask the person’s own Claude Code but by Run now, and runs the others', async () => {
    h.engine = 'talk';
    h.runtimes = [READY_CLAUDE];
    const review = at('r', { nextDueAt: '2026-09-28T02:00:00.000Z' });
    const mark = at('mark', { kind: 'consistency', onStale: 'mark' });
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [review, mark] }));
    for (const round of [review, mark]) allowHere(round);
    h.session = scriptedSession([], []);
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await settle();
    await advance(120_000);
    await settle();
    expect(result.current.agent).toBe('ready');
    expect(result.current.agentStarts).toBe('on-a-press');
    expect(lines().map((line) => line.roundId)).toEqual(['mark']);
    await act(async () => result.current.runNow('r'));
    await advance(60_000);
    await settle();
    expect(lines().map((line) => [line.roundId, line.outcome, line.trigger])).toContainEqual(['r', 'reviewed', 'manual']);
    expect(h.roundTalk.mock.calls.map(([asked]) => asked)).toEqual([expect.objectContaining({ mayChange: 'nothing' })]);
    expect((h.session as Session).send).not.toHaveBeenCalled();
  });

  it('runs no recheck while the history cannot be read, and runs the due one once it can', async () => {
    const recheck = at('r', { kind: 'recheck', nextDueAt: '2026-09-28T02:00:00.000Z' });
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [recheck] }));
    const readLines = ledger().read.bind(ledger());
    let isReadable = false;
    ledger().read = async () => {
      if (!isReadable) throw new Error('vault-record-unreadable');
      return readLines();
    };
    allowHere(recheck);
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await flush();
    await advance(62_100);
    act(() => result.current.runNow('r'));
    await flush();
    expect(result.current.ledger).toEqual({ status: 'unread' });
    expect(lines()).toEqual([]);
    expect(result.current.rounds[0]!.nextDueAt).toBe(recheck.nextDueAt);
    isReadable = true;
    await advance(60_000);
    expect(lines()).toMatchObject([{ roundId: 'r', kind: 'recheck' }]);
  });

  it('records the run that saving starts apart from Run now, with the source that changed', async () => {
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [] }));
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await flush();
    const check = at('check', { kind: 'consistency', onStale: 'mark', nextDueAt: '2099-01-01T00:00:00.000Z' });
    vi.mocked(askRoundLibrary).mockResolvedValueOnce({
      check: { checked: 1, stalePages: ['wiki/refunds'], staleSources: ['sources/terms.md'], notCompiled: 0 },
      sources: [{ path: 'sources/terms.md', reviewPages: ['wiki/refunds'] }] as never, pages: [],
    });
    await act(async () => { await result.current.save(check); });
    await settle();
    await act(async () => result.current.runNow('check'));
    await settle();
    expect(lines().map((line) => [line.trigger, line.changedSources])).toEqual([
      ['saved', [{ path: 'sources/terms.md', pages: ['wiki/refunds'] }]], ['manual', undefined]]);
  });

  describe('while an answer is on its way into a document', () => {
    const answerIn = (folders: string[]) => {
      h.answers.folders = new Set(folders);
      h.answers.listeners.forEach((listener) => listener());
    };
    const setAnswering = (folders: string[]) => act(async () => answerIn(folders));
    const check = (id: string, nextDueAt: string) => at(id, { kind: 'consistency', onStale: 'mark', nextDueAt });
    const show = async (...rounds: RoundRecord[]) => {
      h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds }));
      rounds.forEach(allowHere);
      const view = renderHook(() => useRoundsRunner(), { wrapper });
      await flush();
      return view;
    };
    const runsOf = () => lines().map((line) => [line.roundId, line.outcome, line.trigger]);
    afterEach(() => {
      h.answers.folders.clear();
    });

    it('holds a due round, still due and unrecorded, and runs it at the end of the answer as a run on time', async () => {
      vi.setSystemTime(onThisClock(9, 58));
      const due = onThisClock(10).toISOString();
      const { result } = await show(check('check', due));
      await setAnswering(['/vault']);
      await advance(5 * 60_000);
      expect(result.current.running).toBeNull();
      expect(runsOf()).toEqual([]);
      expect(result.current.rounds[0]!.nextDueAt).toBe(due);

      await setAnswering([]);
      await settle();
      expect(runsOf()).toEqual([['check', 'held', 'clock']]);
    });

    it('still names a run that was late before the answer began as made up', async () => {
      await setAnswering(['/vault']);
      await show(check('check', '2026-09-28T02:00:00.000Z'));
      await advance(2_100);
      expect(runsOf()).toEqual([]);
      await setAnswering([]);
      await settle();
      expect(runsOf()).toEqual([['check', 'held', 'catch-up']]);
    });

    it('starts no second round after an answer that began during the first', async () => {
      const { result } = await show(check('a', '2026-09-28T08:00:00.000Z'), check('b', '2026-09-28T09:00:00.000Z'));
      const asked = vi.mocked(askRoundLibrary);
      asked.mockImplementationOnce(async (...args) => {
        answerIn(['/vault']);
        return asked.getMockImplementation()!(...args);
      });
      await advance(2_100);
      await settle();
      expect(runsOf().map(([id]) => id)).toEqual(['a']);
      expect(result.current.running).toBeNull();
      await setAnswering([]);
      await settle();
      expect(runsOf().map(([id]) => id).sort()).toEqual(['a', 'b']);
    });

    it('is not held by an answer in another folder, and a person\'s own Run now is not held at all', async () => {
      await setAnswering(['/other']);
      const { result } = await show(check('check', '2026-09-28T09:09:30.000Z'), check('mine', '2099-01-01T00:00:00.000Z'));
      await advance(2_100);
      await settle();
      expect(runsOf().map(([id]) => id)).toEqual(['check']);
      await setAnswering(['/vault']);
      await act(async () => result.current.runNow('mine'));
      await settle();
      expect(lines().find((line) => line.roundId === 'mine')?.trigger).toBe('manual');
    });
  });

  it('does not run a round that was paused while it waited behind another pass', async () => {
    const first = at('a', { nextDueAt: '2026-09-28T08:00:00.000Z' });
    const second = at('b', { nextDueAt: '2026-09-28T09:00:00.000Z' });
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [first, second] }));
    h.runtimes = [READY_CLAUDE];
    allowHere(first);
    allowHere(second);
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await flush();
    await flush();
    await advance(2_100);
    expect(result.current.running?.roundId).toBe('a');
    await act(async () => {
      await result.current.setEnabled('b', false);
    });
    await act(async () => {
      await result.current.setEnabled('a', false);
    });
    await flush();
    expect(result.current.running).toBeNull();
    expect((h.session as Session).start).toHaveBeenCalledTimes(1);
    expect(lines().map((line) => [line.roundId, line.note])).toEqual([['a', 'stopped']]);
  });

  it('resumes a round whose time passed while paused at its next boundary, with no catch-up', async () => {
    vi.setSystemTime(onThisClock(9, 10));
    const paused = at('p', { kind: 'consistency', onStale: 'mark', enabled: false, nextDueAt: '2026-09-21T09:00:00.000Z' });
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [paused] }));
    allowHere(paused);
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await flush();
    await advance(2_100);
    await act(async () => {
      await result.current.setEnabled('p', true);
    });
    expect(result.current.rounds[0].nextDueAt).toBe(onThisClock(10).toISOString());
    await advance(60_000);
    expect(lines()).toEqual([]);
  });

  it('gives the lock back and throws nothing when the folder disappears mid-pass', async () => {
    let gone = false;
    const disk = { rounds: JSON.stringify({ v: 1, rounds: [at('o', { nextDueAt: '2099-01-01T00:00:00.000Z' })] }), ledger: '' };
    const missing = () => {
      if (gone) throw 'No such file or directory (os error 2)';
    };
    h.store = createRoundStore({
      read: async () => {
        missing();
        return disk.rounds;
      },
      write: async (text) => {
        missing();
        disk.rounds = text;
      },
    });
    h.ledger = {
      read: async () => {
        missing();
        return { passes: writtenPasses(disk.ledger), mapChecks: [], newer: 0, damaged: 0 };
      },
      append: async (entry: RoundPassEntry) => {
        missing();
        disk.ledger += `${JSON.stringify(entry)}\n`;
      },
      text: () => disk.ledger,
    };
    h.runtimes = [READY_CLAUDE];
    h.session = scriptedSession([], []);
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      const { result } = renderHook(() => useRoundsRunner(), { wrapper });
      await flush();
      await flush();
      allowHere(at('o', { nextDueAt: '2099-01-01T00:00:00.000Z' }));
      gone = true;
      act(() => result.current.runNow('o'));
      await flush();
      await advance(10_000);
      expect(result.current.running).toBeNull();
      expect(result.current.storeStatus).toBe('unavailable');
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('moves a next run left by another time zone onto this clock and keeps it there while an hourly round runs beside it', async () => {
    const zone = process.env.TZ;
    process.env.TZ = 'Europe/Berlin';
    try {
      vi.setSystemTime(new Date('2026-09-29T18:00:00.000Z'));
      const morning = at('m', { kind: 'consistency', onStale: 'mark', cadence: { daily: '09:00', weekdaysOnly: false }, nextDueAt: '2026-09-30T00:00:00.000Z' });
      const hourly = at('h', { kind: 'consistency', onStale: 'mark', nextDueAt: '2026-09-29T19:00:00.000Z' });
      h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [morning, hourly] }));
      allowHere(morning);
      allowHere(hourly);
      const { result } = renderHook(() => useRoundsRunner(), { wrapper });
      await flush();
      await flush();
      expect(result.current.rounds.find((round) => round.id === 'm')?.nextDueAt).toBe('2026-09-30T07:00:00.000Z');
      expect((await store().read()).state.rounds.find((round) => round.id === 'm')?.nextDueAt).toBe('2026-09-30T07:00:00.000Z');
      await advance(7 * 60 * 60_000);
      expect(lines().filter((line) => line.roundId === 'h').length).toBeGreaterThan(0);
      expect(lines().filter((line) => line.roundId === 'm')).toEqual([]);
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it('moves the schedule on when the run history cannot be written, runs the window once, and says so on the round', async () => {
    vi.setSystemTime(onThisClock(9, 10));
    const check = at('c', { kind: 'consistency', onStale: 'mark', nextDueAt: onThisClock(9).toISOString() });
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [check] }));
    const append = vi.fn(async () => {
      throw new Error('ledger locked by a sync client');
    });
    h.ledger = { read: async () => ({ passes: [], mapChecks: [] }), append };
    allowHere(check);
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await flush();
    await flush();
    await advance(2_100 + 4 * 60_000);
    expect(append).toHaveBeenCalledTimes(1);
    const saved = (await store().read()).state.rounds[0];
    expect(saved.lastPassAt).toBeDefined();
    expect(saved.nextDueAt).toBe(onThisClock(10).toISOString());
    expect(result.current.unrecorded.get('c')).toMatchObject({ outcome: 'held', files: ['.ontology-atlas/rounds-ledger.jsonl'] });
  });

  it('holds the next time on this Mac when rounds.json refuses the write, so the window still runs once', async () => {
    vi.setSystemTime(onThisClock(9, 10));
    const check = at('c', { kind: 'consistency', onStale: 'mark', nextDueAt: onThisClock(9).toISOString() });
    const text = JSON.stringify({ v: 1, rounds: [check] });
    h.store = createRoundStore({
      read: async () => text,
      write: async () => {
        throw new Error('read-only volume');
      },
    });
    allowHere(check);
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await flush();
    await flush();
    await advance(2_100 + 4 * 60_000);
    expect(lines().map((line) => [line.roundId, line.trigger])).toEqual([['c', 'catch-up']]);
    expect(result.current.rounds[0].nextDueAt).toBe(onThisClock(10).toISOString());
    expect(result.current.unrecorded.get('c')).toMatchObject({ files: ['.ontology-atlas/rounds.json'] });
  });

  it('names each write an ontology review was refused in the ledger, and lets it read', async () => {
    const reviewRound = at('review', { nextDueAt: '2099-01-01T00:00:00.000Z' });
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [reviewRound] }));
    h.runtimes = [READY_CLAUDE];
    allowHere(reviewRound);
    const writes = [
      { filePath: '/vault/capabilities/checkout.md', toolName: 'Write', toolKind: 'edit', rawInput: {}, reviewKind: 'permission' },
      { filePath: '/vault/wiki/checkout.md', toolName: 'Edit', toolKind: 'edit', rawInput: {}, reviewKind: 'permission' },
      { filePath: null, toolName: 'mcp__atlas-vault__add_concept', toolKind: 'other', rawInput: {}, reviewKind: 'ontology-write' },
      { filePath: null, toolName: 'Bash', toolKind: 'execute', rawInput: {}, reviewKind: 'permission' },
    ];
    const reads = [
      { filePath: null, toolName: 'mcp__atlas-vault__list_concepts', toolKind: 'read', rawInput: {}, reviewKind: 'permission' },
      { filePath: '/vault/capabilities/checkout.md', toolName: 'Read', toolKind: 'read', rawInput: {}, reviewKind: 'permission' },
    ];
    const decisions: Decision[] = [];
    h.session = scriptedSession([...writes, ...reads], decisions);
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await flush();
    await flush();
    act(() => result.current.runNow('review'));
    await flush();
    await advance(6_000);
    // Lets the Rust program's verdict on the wiki write in without moving the faked clock.
    await act(async () => {
      while (h.turnsDecided < 1) await new Promise((resolve) => setImmediate(resolve));
    });
    await advance(6_000);
    expect(decisions.slice(writes.length)).toEqual(['call mcp__atlas-vault__list_concepts', 'read capabilities/checkout.md']);
    expect(lines()[0]).toMatchObject({
      outcome: 'refused',
      written: [],
      refused: ['capabilities/checkout.md', 'wiki/checkout.md', 'mcp__atlas-vault__add_concept', 'Bash'],
    });
  });

  it('edits a schedule in place: same id, its history kept, the next run recomputed, and this Mac allowing the new version', async () => {
    const check = at('e', { kind: 'consistency', onStale: 'mark', lastPassAt: '2026-09-28T08:00:00.000Z', nextDueAt: '2026-09-28T10:00:00.000Z' });
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [check] }));
    h.ledger = memoryRoundLedger(`${JSON.stringify({ v: 1, id: 'old', roundId: 'e', roundName: 'Round e', kind: 'consistency', startedAt: '2026-09-28T08:00:00.000Z', endedAt: '2026-09-28T08:00:01.000Z', outcome: 'held', checked: 3, stale: [], written: [], refused: [], called: [], agentTurns: 0, summary: '', trigger: 'clock' })}\n`);
    allowHere(check);
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await flush();
    await flush();
    let ok = false;
    const morning = { daily: '07:30', weekdaysOnly: false };
    const nextRun = nextDueAt(morning, new Date()).toISOString();
    await act(async () => {
      ok = await result.current.update({ ...check, name: 'Morning check', cadence: morning, onStale: 'redraft', nextDueAt: nextRun });
    });
    expect(ok).toBe(true);
    const saved = (await store().read()).state.rounds;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ id: 'e', name: 'Morning check', cadence: morning, onStale: 'redraft', createdAt: check.createdAt, lastPassAt: check.lastPassAt, nextDueAt: nextRun });
    expect(result.current.notAllowedHere.size).toBe(0);
    expect(result.current.ledger).toMatchObject({ status: 'read', entries: [{ roundId: 'e' }] });
  });

  it('stops a pass in flight when an edit changes what the schedule may do', async () => {
    const review = at('r', { nextDueAt: '2099-01-01T00:00:00.000Z' });
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [review] }));
    h.runtimes = [READY_CLAUDE];
    allowHere(review);
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await flush();
    await flush();
    act(() => result.current.runNow('r'));
    await flush();
    expect(result.current.running?.roundId).toBe('r');
    const nextSix = nextDueAt({ every: '6h' }, new Date()).toISOString();
    await act(async () => {
      await result.current.update({ ...review, cadence: { every: '6h' }, nextDueAt: nextSix });
    });
    await flush();
    expect(result.current.running).toBeNull();
    expect(lines().map((line) => [line.roundId, line.note])).toEqual([['r', 'stopped']]);
    expect((await store().read()).state.rounds[0]).toMatchObject({ cadence: { every: '6h' }, nextDueAt: nextSix });
  });

  it('moves this Mac\'s allowance to the edited version before the file answers, and puts the old one back when the save fails', async () => {
    const review = at('r', { nextDueAt: '2099-01-01T00:00:00.000Z' });
    const gate = { hold: false, answer: (_fail: boolean) => {} };
    let text = JSON.stringify({ v: 1, rounds: [review] });
    h.store = createRoundStore({
      read: async () => text,
      write: async (next) => {
        if (gate.hold && (await new Promise<boolean>((resolve) => (gate.answer = resolve)))) throw new Error('read-only volume');
        text = next;
      },
    });
    h.runtimes = [READY_CLAUDE];
    allowHere(review);
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await flush();
    await flush();
    const edited: RoundRecord = { ...review, cadence: { every: '6h' } };
    gate.hold = true;
    let saving: Promise<boolean> = Promise.resolve(false);
    act(() => {
      saving = result.current.update(edited);
    });
    await flush();
    act(() => result.current.runNow('r'));
    await flush();
    expect((h.session as Session).start).not.toHaveBeenCalled();
    expect(readMachineApprovals().approves('round', '/vault', 'r', roundFingerprint(edited))).toBe(true);
    await act(async () => {
      gate.answer(true);
      expect(await saving).toBe(false);
    });
    expect(readMachineApprovals().approves('round', '/vault', 'r', roundFingerprint(review))).toBe(true);
  });

  it('starts no agent turn once this Mac stops allowing the round during the local check', async () => {
    const svc = at('s', { kind: 'service', connectorId: 'c1', connectorName: 'confluence', nextDueAt: '2099-01-01T00:00:00.000Z',
      places: [{ kind: 'vault', paths: [] }, { kind: 'service', connectorId: 'c1', connectorName: 'confluence' }] });
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [svc] }));
    h.vault = { status: 'loaded', handle: noWiki, manifest: { docs: [], sources: [{ path: 'sources/notes.md' }] }, agentConfigStatus: null };
    h.files = { 'sources/notes.md': '---\nsource_url: https://example.test/9\n---\n' };
    h.onRead = (path) => {
      if (path === 'sources/notes.md') recordApproval('round', '/vault', 's', 'an edited definition');
    };
    h.runtimes = [READY_CLAUDE];
    allowHere(svc);
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await flush();
    await flush();
    act(() => result.current.runNow('s'));
    // The document is judged in Rust, in real time, before the pass can end.
    await act(async () => {
      while (lines().length === 0) {
        await new Promise((resolve) => setImmediate(resolve));
        await vi.advanceTimersByTimeAsync(0);
      }
    });
    await advance(6_000);
    expect((h.session as Session).start).not.toHaveBeenCalled();
    expect(lines()[0]).toMatchObject({ roundId: 's', outcome: 'failed', note: 'stopped', agentTurns: 0 });
    h.files = {};
  });

  it('gives a check whose folder was left no other folder to judge', async () => {
    const check = at('c', { kind: 'consistency', onStale: 'mark' });
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [check] }));
    allowHere(check);
    const started = h.vault.manifest;
    const judged: unknown[] = [];
    const left = Promise.withResolvers<void>();
    vi.mocked(askRoundLibrary).mockImplementationOnce(async (manifestNow) => {
      judged.push(manifestNow());
      await left.promise;
      judged.push(manifestNow());
      throw new Error('no-manifest');
    });
    const { rerender } = renderHook(() => useRoundsRunner(), { wrapper });
    await settle();
    await advance(2_100);
    h.vault = { ...h.vault, manifest: { docs: [], sources: [{ path: 'sources/other.md' }] } };
    await switchFolder(rerender);
    left.resolve();
    await settle();
    expect(judged).toEqual([started, null]);
  });

  it('stops an agent turn when its folder is left: the run is spent there, and the next folder runs its own', async () => {
    const review = at('r');
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [review] }));
    h.runtimes = [READY_CLAUDE];
    allowHere(review);
    const leftStore = store();
    const leftLedger = ledger();
    const { result, rerender } = renderHook(() => useRoundsRunner(), { wrapper });
    await settle();
    await advance(2_100);
    expect(result.current.running).toMatchObject({ roundId: 'r', phase: 'agent' });
    await switchFolder(rerender);
    expect((h.session as Session).stop).toHaveBeenCalled();
    expect(writtenPasses(leftLedger.text()).map((line) => [line.roundId, line.note])).toEqual([['r', 'stopped']]);
    const left = (await leftStore.read()).state.rounds[0]!;
    expect(left.started).toBeUndefined();
    expect(Date.parse(left.nextDueAt)).toBeGreaterThan(Date.now());
    expect(result.current.rounds.map((round) => round.id)).toEqual(['new-folder-check']);
    expect(result.current.ledger).toEqual({ status: 'read', newer: 0, damaged: 0, entries: expect.not.arrayContaining([expect.objectContaining({ roundId: 'r' })]) });
    await advance(2_100);
    expect(lines().map((line) => line.roundId)).toEqual(['new-folder-check']);
    expect(result.current.running).toBeNull();
  });

  describe('a round is paid for once', () => {
    const daily = at('daily', { cadence: { daily: '03:00', weekdaysOnly: false }, nextDueAt: '2026-09-28T03:00:00.000Z' });
    type Files = { rounds: string | null; ledger: string | null };
    const holding = (round: RoundRecord): Files => ({ rounds: JSON.stringify({ v: 1, rounds: [round] }), ledger: null });
    const history = (files: Files) => writtenPasses(files.ledger).map((line) => line.note ?? line.outcome);

    /** One start of Atlas over `files`, closed after `steps` of what it writes and asks: nothing it waits for then answers. */
    function openAtlas(files: Files, steps = Infinity) {
      let last = 'nothing';
      let turns = 0;
      const closed = () => new Promise<never>(() => {});
      const step = (name: string) => {
        if (steps <= 0) return false;
        steps -= 1;
        last = name;
        return true;
      };
      const file = (name: keyof Files) => ({
        read: async () => (steps > 0 ? files[name] : closed()),
        write: async (text: string) => {
          if (!step(`${name} written`)) return closed();
          files[name] = text;
          return steps > 0 ? undefined : closed();
        },
      });
      h.store = createRoundStore(file('rounds'));
      h.ledger = createRoundLedger(file('ledger'), async () => (steps > 0 ? ledgerThroughRust(files.ledger) : closed()));
      const session = scriptedSession([], []);
      const answer = session.send;
      h.session = {
        ...session,
        send: vi.fn(async () => {
          if (!step('agent asked')) return closed();
          turns += 1;
          return step('agent answered') ? answer() : closed();
        }),
      };
      const view = renderHook(() => useRoundsRunner(), { wrapper });
      return { view, turns: () => turns, last: () => last, isOver: () => steps > 0 };
    }

    async function runDueRounds() {
      await settle();
      await advance(2_100);
      await settle();
      await advance(1_000);
      await settle();
    }

    beforeEach(() => {
      h.runtimes = [READY_CLAUDE];
      allowHere(daily);
    });

    it('asks an agent at most once and leaves one line, wherever Atlas was closed', async () => {
      const table: [string, number, string[]][] = [];
      for (let steps = 0, isWhole = false; !isWhole; steps += 1) {
        vi.setSystemTime(new Date('2026-09-28T09:10:00.000Z'));
        const files = holding(daily);
        const first = openAtlas(files, steps);
        await runDueRounds();
        isWhole = first.isOver();
        first.view.unmount();
        const second = openAtlas(files);
        await runDueRounds();
        table.push([first.last(), first.turns() + second.turns(), history(files)]);
        expect(JSON.parse(files.rounds!).rounds[0].started).toBeUndefined();
        second.view.unmount();
      }
      expect(table).toEqual([
        ['nothing', 1, ['reviewed']],
        ['rounds written', 0, ['cut-short']],
        ['agent asked', 1, ['cut-short']],
        ['agent answered', 1, ['cut-short']],
        ['ledger written', 1, ['reviewed']],
        ['rounds written', 1, ['reviewed']],
        ['rounds written', 1, ['reviewed']],
      ]);
    });

    it('is not run again when its folder is left in the middle and opened again', async () => {
      const review = at('r', { cadence: daily.cadence });
      const left = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [review] }));
      const leftLedger = h.ledger;
      h.store = left;
      allowHere(review);
      const session = h.session as Session;
      const { rerender } = renderHook(() => useRoundsRunner(), { wrapper });
      await runDueRounds();
      expect(session.start).toHaveBeenCalledTimes(1);
      await switchFolder(rerender);
      h.store = left;
      h.ledger = leftLedger;
      h.vault = { ...h.vault, handle: noWiki };
      rerender();
      await runDueRounds();
      await advance(60_000);
      expect(session.start).toHaveBeenCalledTimes(1);
      expect(lines().map((line) => line.note)).toEqual(['stopped']);
    });

    it('gives a recheck that was put back no second line', async () => {
      const files = holding(at('r', { kind: 'recheck', nextDueAt: '2099-01-01T00:00:00.000Z', started: { id: 'run-1', at: '2026-09-28T03:00:00.000Z' } }));
      h.recover.mockResolvedValueOnce({ roundId: 'r', passId: 'run-1', restored: ['capabilities/checkout.md'] });
      openAtlas(files);
      await settle();
      expect(writtenPasses(files.ledger)).toMatchObject([{ id: 'run-1', recheck: { error: 'interrupted', restored: 1 } }]);
      expect(JSON.parse(files.rounds!).rounds[0].started).toBeUndefined();
    });

    it('tells the run an earlier Atlas left before Run now starts another', async () => {
      const files = holding({ ...daily, nextDueAt: '2099-01-01T00:00:00.000Z', started: { id: 'run-1', at: '2026-09-28T03:00:00.000Z' } });
      const recovering = Promise.withResolvers<null>();
      h.recover.mockReturnValueOnce(recovering.promise);
      const { view } = openAtlas(files);
      await settle();
      act(() => view.result.current.runNow('daily'));
      await settle();
      expect(history(files)).toEqual([]);
      recovering.resolve(null);
      await runDueRounds();
      expect(history(files)).toEqual(['cut-short', 'reviewed']);
    });

    it('asks no agent while rounds.json refuses the write, names the file and does not try again each minute', async () => {
      h.store = createRoundStore({
        read: async () => holding(daily).rounds,
        write: async () => {
          throw new Error('read-only volume');
        },
      });
      const { result } = renderHook(() => useRoundsRunner(), { wrapper });
      await runDueRounds();
      await advance(3 * 60_000);
      expect((h.session as Session).start).not.toHaveBeenCalled();
      expect(lines()).toMatchObject([{ outcome: 'failed', agentTurns: 0, summary: '.ontology-atlas/rounds.json was not saved, so no agent was asked' }]);
      expect(result.current.unrecorded.get('daily')).toMatchObject({ files: ['.ontology-atlas/rounds.json'] });
    });

    it('takes no mark for a run that asks no agent', async () => {
      const check = at('c', { kind: 'consistency', onStale: 'mark' });
      const written: string[] = [];
      let text = JSON.stringify({ v: 1, rounds: [check] });
      h.store = createRoundStore({ read: async () => text, write: async (next) => { written.push(text = next); } });
      allowHere(check);
      renderHook(() => useRoundsRunner(), { wrapper });
      await runDueRounds();
      expect(lines().map((line) => line.outcome)).toEqual(['held']);
      expect(written.filter((state) => state.includes('"started"'))).toEqual([]);
    });
  });

  it('stops an agent turn when its permission on this computer is taken back, and allows it no further tool', async () => {
    const review = at('r', { nextDueAt: '2099-01-01T00:00:00.000Z' });
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [review] }));
    h.runtimes = [READY_CLAUDE];
    allowHere(review);
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await settle();
    act(() => result.current.runNow('r'));
    await settle();
    const autoDecide = h.options!.autoDecide as (request: Record<string, unknown>) => Decision;
    const read = { filePath: '/vault/capabilities/checkout.md', toolName: 'Read', toolKind: 'read', rawInput: {}, reviewKind: 'permission' };
    expect(autoDecide(read)).toBe('read capabilities/checkout.md');
    let afterwards: Decision = null;
    act(() => {
      forgetMachineApprovals({ folder: '/vault' });
      afterwards = autoDecide(read);
    });
    expect(afterwards).toEqual({ reject: 'no-round' });
    await settle();
    expect((h.session as Session).stop).toHaveBeenCalled();
    expect(result.current.running).toBeNull();
    expect(lines().map((line) => [line.roundId, line.note])).toEqual([['r', 'stopped']]);
  });

  it('counts each document a service pass checks as it reads it, and its Stop leaves the schedule on', async () => {
    const svc = at('s', { kind: 'service', connectorId: 'c1', connectorName: 'confluence', nextDueAt: '2099-01-01T00:00:00.000Z',
      places: [{ kind: 'vault', paths: [] }, { kind: 'service', connectorId: 'c1', connectorName: 'confluence' }] });
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [svc] }));
    workRuns.reset();
    const sources = ['sources/a.md', 'sources/b.md', 'sources/own.md'];
    h.vault = { status: 'loaded', handle: noWiki, manifest: { docs: [], sources: sources.map((path) => ({ path })) }, agentConfigStatus: null };
    h.files = {
      'sources/a.md': '---\nsource_url: https://example.test/a\n---\n',
      'sources/b.md': '---\nsource_url: https://example.test/b\n---\n',
      'sources/own.md': '# Written here\n',
    };
    const counted: number[] = [];
    h.onRead = () => {
      const entry = [...workRuns.read().runs.values()].findLast((candidate) => candidate.kind === 'scheduled');
      if (entry?.kind === 'scheduled') counted.push(entry.run.checkedCount);
    };
    h.runtimes = [READY_CLAUDE];
    allowHere(svc);
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await flush();
    await flush();
    act(() => result.current.runNow('s'));
    const seat = () => {
      const held = [...workRuns.read().runs.values()].findLast((candidate) => candidate.kind === 'scheduled');
      return held?.kind === 'scheduled' ? held : null;
    };
    // The documents are read in Rust, in real time, before the agent starts.
    await act(async () => {
      while (seat()?.run.step !== 'agent') {
        await new Promise((resolve) => setImmediate(resolve));
        await vi.advanceTimersByTimeAsync(0);
      }
    });
    const entry = seat()!;
    // Read before each document: none counted yet, then the first, then both from a service.
    expect(counted).toEqual([0, 1, 2]);
    expect(entry.run).toMatchObject({ roundId: 's', checkedCount: 2, step: 'agent', phase: 'running' });

    act(() => workRuns.stopRun(entry.key));
    await advance(6_000);
    expect(lines()[0]).toMatchObject({ id: entry.run.id, roundId: 's', note: 'stopped', checked: 2 });
    expect((await store().read()).state.rounds[0]).toMatchObject({ id: 's', enabled: true });
    expect(workRuns.read().runs.get(entry.key)?.run.phase).toBe('stopped');
    h.files = {};
    workRuns.reset();
  });

  it('counts a read that settles before the render that carries its event, once that render arrives', async () => {
    const gaps = at('o', { kind: 'ontology', nextDueAt: '2099-01-01T00:00:00.000Z' });
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [gaps] }));
    workRuns.reset();
    const read = (id: string, path: string) => ({ kind: 'tool', id, toolKind: 'read', status: 'completed', rawInput: { file_path: `/vault/${path}` } });
    const session = { status: 'ready', events: [] as unknown[], start: vi.fn(async () => {}), send: vi.fn(() => new Promise<void>(() => {})), cancel: vi.fn(), stop: vi.fn(async () => {}) };
    h.session = session;
    h.runtimes = [READY_CLAUDE];
    allowHere(gaps);
    const { result, rerender } = renderHook(() => useRoundsRunner(), { wrapper });
    await flush();
    await flush();
    act(() => result.current.runNow('o'));
    await flush();
    await flush();
    expect(session.send).toHaveBeenCalledTimes(1);

    const settled = h.options!.onToolSettled as (toolCallId: string, status: string) => void;
    settled('t1', 'completed');
    settled('t2', 'completed');
    h.session = { ...session, events: [read('t1', 'wiki/alpha.md')] };
    rerender();
    h.session = { ...session, events: [read('t1', 'wiki/alpha.md'), read('t2', 'wiki/beta.md')] };
    rerender();
    const entry = [...workRuns.read().runs.values()].findLast((candidate) => candidate.kind === 'scheduled');
    expect(entry?.run).toMatchObject({ roundId: 'o', checkedCount: 2, document: expect.stringContaining('beta') });
    workRuns.reset();
  });
});

describe('the Undo of a recheck', () => {
  it('keeps the documents it puts back out of the notice about changes made outside', async () => {
    h.vault = { ...h.vault, ...h.own };
    h.store = createMemoryRoundStore(JSON.stringify({ v: 1, rounds: [] }));
    const marked = (slug: string) => ({ slug, name: slug, path: `${slug}.md`, codePath: 'src/a.ts', outcome: 'accurate' });
    const recheck = { concepts: [marked('capabilities/pay'), marked('capabilities/ship')], sentBytes: 0, waiting: 0, skippedUncommitted: 0, ignored: 0, commit: 'c'.repeat(40) };
    await ledger().append({
      v: 1, id: 'run', kind: 'recheck', startedAt: '2026-12-22T03:00:00.000Z', endedAt: '2026-12-22T03:01:00.000Z', trigger: 'due', outcome: 'rechecked',
      checked: 2, stale: [], written: [], refused: [], called: [], agentTurns: 1, summary: '', recheck,
    } as unknown as RoundPassEntry);
    h.undo.mockResolvedValue({ outcome: 'undone', commit: 'd'.repeat(40), undone: ['capabilities/pay.md'], skipped: ['capabilities/ship.md'], detail: null });
    const { result } = renderHook(() => useRoundsRunner(), { wrapper });
    await waitFor(() => expect(result.current.ledger).toMatchObject({ status: 'read', entries: [{ id: 'run' }] }));
    await act(async () => void (await result.current.undoRecheck('run')));
    expect(h.own.markSelfWrite.mock.calls).toEqual([['capabilities/pay'], ['capabilities/ship']]);
    expect(h.own.unmarkSelfWrite.mock.calls).toEqual([['capabilities/ship']]);
  });
});
