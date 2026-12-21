import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';
import { ACTIVITY_BEAT_MS, ACTIVITY_MIN_GAP_MS, activityDue, beatFor, useWorktreeActivity } from './use-worktree-activity';

const native = vi.hoisted(() => ({ readActivityStamps: vi.fn(), readWorktreeActivity: vi.fn() }));
vi.mock('@/shared/lib/work-status/tauri-work-status', () => native);

describe('activityDue', () => {
  const read = { atMs: 0, stamp: 's1', unanswered: false };

  it('reads a worktree first, then only when its stamp moves or its beat comes', () => {
    expect(activityDue(undefined, 's1', null, 0)).toBe(true);
    expect(activityDue(read, 's1', null, ACTIVITY_BEAT_MS * 10)).toBe(false);
    expect(activityDue(read, 's2', null, ACTIVITY_MIN_GAP_MS)).toBe(true);
    expect(activityDue(read, 's1', ACTIVITY_BEAT_MS, ACTIVITY_BEAT_MS)).toBe(true);
    expect(activityDue(read, 's1', ACTIVITY_BEAT_MS, ACTIVITY_BEAT_MS - 1)).toBe(false);
  });

  it('never reads one worktree twice within ten seconds, however its stamp moves', () => {
    expect(activityDue(read, 's2', ACTIVITY_BEAT_MS, ACTIVITY_MIN_GAP_MS - 1)).toBe(false);
  });

  it('reads a worktree again once a file change is counted after its last read, still not within ten seconds', () => {
    expect(activityDue(read, 's1', null, ACTIVITY_MIN_GAP_MS, 1)).toBe(true);
    expect(activityDue(read, 's1', null, ACTIVITY_MIN_GAP_MS, 0)).toBe(false);
    expect(activityDue(read, 's1', null, ACTIVITY_MIN_GAP_MS - 1, 1)).toBe(false);
  });

  it('shares about four beat reads a minute across every running worktree', () => {
    for (const running of [1, 6, 40]) expect(running * (60_000 / beatFor(running))).toBeLessThanOrEqual(4);
  });
});

describe('useWorktreeActivity', () => {
  const KEYS = ['feat-a'];
  const NONE_RUNNING: ReadonlySet<string> = new Set();
  const READ: WorktreeActivity = { stamp: 's1', commits: [], onBase: false, uncommitted: 2, latestFile: 'a.ts', files: [], behind: null, unpushed: null, committedFiles: [], committedCount: null };
  const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    native.readActivityStamps.mockReset().mockResolvedValue({ 'feat-a': 's1' });
    native.readWorktreeActivity.mockReset().mockResolvedValue(READ);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('holds a read Git did not answer as not read, never as still reading, and asks again on the beat', async () => {
    native.readWorktreeActivity.mockRejectedValueOnce(new Error('ipc closed'));
    const { result } = renderHook(() => useWorktreeActivity('/repo', 'main', KEYS, NONE_RUNNING));
    await settle(0);
    expect(result.current.get('feat-a')).toMatchObject({ commits: null, uncommitted: null, files: [] });

    await settle(beatFor(0));
    expect(native.readWorktreeActivity).toHaveBeenCalledTimes(2);
    expect(result.current.get('feat-a')).toBe(READ);
  });

  it('asks a quiet worktree again only when its stamp moves once it was read', async () => {
    const { result } = renderHook(() => useWorktreeActivity('/repo', 'main', KEYS, NONE_RUNNING));
    await settle(0);
    expect(result.current.get('feat-a')).toBe(READ);
    await settle(beatFor(0) * 4);
    expect(native.readWorktreeActivity).toHaveBeenCalledTimes(1);
  });
});
