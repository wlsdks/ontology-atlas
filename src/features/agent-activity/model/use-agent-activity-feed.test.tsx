import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({
  vault: { agentActivityLog: { kind: 'absent' }, agentActivityStatus: null, agentWork: { kind: 'absent' }, manifest: null, status: 'idle' } as Record<string, unknown>,
}));
const health = vi.hoisted(() => ({ ask: vi.fn() }));
vi.mock('@/entities/vault-session', () => ({
  useLocalVaultState: () => session.vault,
  freshHeartbeat: () => null,
  useVaultIdentityScope: () => 'test',
  heldFolderOf: (manifest: { identity: unknown } | null) => manifest,
}));
vi.mock('@/shared/lib/open-vault/tauri-open-vault-graph', () => ({ healthOfOpenVault: health.ask }));
vi.mock('@/shared/lib/preferences/agent-activity-preferences', () => ({
  useAgentActivityStatusEnabled: () => true,
  useAgentNotificationsEnabled: () => true,
  useMutedAgentNotificationKinds: () => new Set(),
}));
vi.mock('use-intl', () => ({ useLocale: () => 'en' }));

import { useAgentActivityFeed } from './use-agent-activity-feed';

const TEN_MINUTES_MS = 10 * 60_000;

describe('the app-wide work feed in a hidden window', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('wakes 0 times in ten hidden minutes and twice a minute once shown', () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 15, 9) });
    let visibility: DocumentVisibilityState = 'hidden';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    const { result } = renderHook(() => useAgentActivityFeed());
    const shown: number[] = [];
    const record = () => shown.push(result.current.nowMs);
    record();
    act(() => vi.advanceTimersByTime(TEN_MINUTES_MS));
    record();
    expect(new Set(shown).size).toBe(1);

    visibility = 'visible';
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const back = result.current.nowMs;
    expect(back).toBe(Date.now());
    act(() => vi.advanceTimersByTime(60_000));
    expect(result.current.nowMs - back).toBe(60_000);
  });
});

it('is never behind the work it tells, though its clock ticks each half minute', () => {
  const now = Date.UTC(2026, 11, 15, 9);
  vi.useFakeTimers({ now });
  const { result, rerender } = renderHook(() => useAgentActivityFeed());
  vi.setSystemTime(now + 16_000);
  session.vault = { ...session.vault, agentActivityLog: { kind: 'read', entries: [{ at: new Date(now + 16_000).toISOString(), tool: 'patch_concept', target: 'capabilities/a', summary: 'patch_concept capabilities/a', why: null, agent: 'claude' }] } };
  rerender();
  expect(result.current.lastAt).toBe(now + 16_000);
  expect(result.current.nowMs).toBe(now + 16_000);
  session.vault = { ...session.vault, agentActivityLog: { kind: 'absent' } };
  vi.useRealTimers();
});

describe('what a finished piece of work did to the folder\'s health', () => {
  const NOW = Date.UTC(2026, 11, 15, 9);
  const answer = (unresolved: number, cycles: number) => ({
    status: 'needs_attention',
    checks: [{ id: 'unresolved_edges', status: 'warn', count: unresolved }, { id: 'dependency_cycles', status: 'pass', count: cycles }],
    dependencyCyclesPartial: false,
    islands: [],
  });
  const entry = (minutesAgo: number) => ({ at: new Date(NOW - minutesAgo * 60_000).toISOString(), tool: 'patch_concept', target: 'capabilities/a', summary: 'patch_concept capabilities/a', why: null, agent: 'claude' });
  const revision = (number: number) => ({ docs: [], identity: { openId: 1, revision: number } });
  const problemsOf = (feed: ReturnType<typeof useAgentActivityFeed>) =>
    feed.changes.rows.flatMap((row) => (row.kind === 'turn' ? row.notices : [])).map((item) => item.problems);
  const settle = () => act(() => vi.advanceTimersByTimeAsync(0));

  afterEach(() => {
    vi.useRealTimers();
    session.vault = { ...session.vault, agentActivityLog: { kind: 'absent' }, manifest: null, status: 'idle' };
  });

  it('is measured once per work, at a revision Rust still holds, and told only when it got worse', async () => {
    vi.useFakeTimers({ now: NOW });
    health.ask.mockReset();
    health.ask.mockResolvedValueOnce(answer(1, 0));
    session.vault = { ...session.vault, status: 'loaded', agentActivityLog: { kind: 'read', entries: [entry(60)] }, manifest: revision(1) };
    const { result, rerender } = renderHook(() => useAgentActivityFeed());
    await settle();
    expect(problemsOf(result.current)).toEqual([]);

    // The second work's last write makes a revision the page hears of only after it asked.
    health.ask.mockRejectedValueOnce('stale-revision').mockResolvedValueOnce(answer(3, 1));
    session.vault = { ...session.vault, agentActivityLog: { kind: 'read', entries: [entry(60), entry(10)] }, manifest: revision(2) };
    rerender();
    await settle();
    expect(problemsOf(result.current)).toEqual([]);
    session.vault = { ...session.vault, manifest: revision(3) };
    rerender();
    await settle();
    expect(problemsOf(result.current)).toEqual([{ unresolvedEdges: 2, dependencyCycles: 1 }]);

    session.vault = { ...session.vault, manifest: revision(4) };
    rerender();
    await settle();
    expect(health.ask.mock.calls.map(([at]) => at.revision)).toEqual([1, 2, 3]);
  });
});
