import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { waitAgesOf, waitInkOf } from '@/shared/lib/work-status/signals/wait-ages';
import type { AgentSessionRow } from '@/shared/lib/work-status/tauri-work-status';
import { buildWorkTracks } from '@/shared/lib/work-status/work-tracks';
import { forgetSessionWatch, noteSessionAnswer, UNWATCHED_AFTER_MS } from './session-watch';
import { useSessionStateSince } from './use-session-state-since';

const MINUTE = 60_000;
const tracks = (startedAtS: number) => buildWorkTracks({
  status: 'ready', root: '/repo', repository: 'repo', host: null, baseBranch: 'main',
  worktrees: [{
    id: 'a', path: '/repo/a', branch: 'feat/a', head: 'h', mainCheckout: false, missing: false, standing: 'ahead', ahead: 1,
    lastCommitAt: null, lastCommitAuthor: null, lock: null, acpPid: null, agentProcesses: [{ pid: 41, tool: 'claudeCode', startedAt: startedAtS, terminal: null }],
  }],
});
const rows = (state: AgentSessionRow['state']): AgentSessionRow[] => [{ worktreeId: 'a', pid: 41, state }];

/** One answer of the session list, as `useAgentSessions` hands it on: the watch hears it first. */
function answer(atMs: number, state: AgentSessionRow['state']) {
  act(() => noteSessionAnswer(atMs));
  return { read: rows(state), atMs };
}

describe('useSessionStateSince', () => {
  beforeEach(() => forgetSessionWatch());
  afterEach(() => vi.useRealTimers());

  it('counts a session first seen from its start, and a later state from the read that brought it', () => {
    const shown = tracks(1_000);
    const { result, rerender } = renderHook(({ read, atMs }) => useSessionStateSince(read, atMs, shown, true), { initialProps: answer(5_000_000, 'working') });
    expect(result.current.get(41)).toMatchObject({ state: 'working', sinceMs: 1_000_000, sinceStart: true });

    rerender(answer(5_010_000, 'waitingApproval'));
    expect(result.current.get(41)).toMatchObject({ state: 'waitingApproval', sinceMs: 5_010_000, sinceStart: false, unwatched: false });
  });

  it('keeps a wait seen to begin through 31 minutes away from Workshop, "about" and red on return', () => {
    const shown = tracks(1_000);
    const first = renderHook(({ read, atMs }) => useSessionStateSince(read, atMs, shown, true), { initialProps: answer(5_000_000, 'working') });
    first.rerender(answer(5_010_000, 'waitingApproval'));
    expect(waitAgesOf(first.result.current, 5_010_000)).toEqual([{ pid: 41, minutes: 0, about: false }]);
    first.unmount();

    const returnedMs = 5_010_000 + 31 * MINUTE;
    const pending = renderHook(({ read, atMs }) => useSessionStateSince(read, atMs, shown, true), { initialProps: { read: [] as AgentSessionRow[], atMs: 0 } });
    expect(pending.result.current.size).toBe(0);
    pending.rerender(answer(returnedMs, 'waitingApproval'));
    const [age] = waitAgesOf(pending.result.current, returnedMs);
    expect(age).toEqual({ pid: 41, minutes: 31, about: true });
    expect(waitInkOf(age.minutes)).toBe('act');
  });

  it('reads an agent waiting since before Workshop opened "about" and red after 31 minutes hidden', () => {
    const openedMs = 5_000_000;
    const shown = tracks(openedMs / 1000 - 60);
    const { result } = renderHook(({ read, atMs }) => useSessionStateSince(read, atMs, shown, true), { initialProps: answer(openedMs, 'waitingAnswer') });
    expect(waitAgesOf(result.current, openedMs)).toEqual([{ pid: 41, minutes: 0, about: true }]);

    const returnedMs = openedMs + 31 * MINUTE;
    act(() => noteSessionAnswer(returnedMs));
    const [age] = waitAgesOf(result.current, returnedMs);
    expect(age).toEqual({ pid: 41, minutes: 31, about: true });
    expect(waitInkOf(age.minutes)).toBe('act');
  });

  it('marks a hidden span inside a wait while the screen stays mounted, without resetting it', () => {
    const shown = tracks(1_000);
    const { result, rerender } = renderHook(({ read, atMs }) => useSessionStateSince(read, atMs, shown, true), { initialProps: answer(5_000_000, 'working') });
    const waiting = answer(5_010_000, 'waitingApproval');
    rerender(waiting);
    act(() => noteSessionAnswer(5_010_000 + UNWATCHED_AFTER_MS));
    expect(result.current.get(41)).toMatchObject({ sinceMs: 5_010_000, unwatched: false });

    act(() => noteSessionAnswer(5_010_000 + 2 * UNWATCHED_AFTER_MS + 1));
    rerender({ ...waiting });
    expect(result.current.get(41)).toMatchObject({ sinceMs: 5_010_000, unwatched: true });
  });

  it('starts from nothing after the read is switched off', () => {
    const shown = tracks(1_000);
    const first = renderHook(({ read, atMs }) => useSessionStateSince(read, atMs, shown, true), { initialProps: answer(5_000_000, 'working') });
    first.rerender(answer(5_010_000, 'waitingApproval'));
    first.unmount();
    act(() => forgetSessionWatch());

    const again = renderHook(({ read, atMs }) => useSessionStateSince(read, atMs, shown, true), { initialProps: answer(6_000_000, 'waitingApproval') });
    expect(again.result.current.get(41)).toMatchObject({ sinceMs: 6_000_000, sinceStart: true });
  });

  it('owns no timer', () => {
    vi.useFakeTimers();
    const shown = tracks(1_000);
    const { rerender } = renderHook(({ read, atMs }) => useSessionStateSince(read, atMs, shown, true), { initialProps: answer(5_000_000, 'working') });
    rerender(answer(5_010_000, 'waitingApproval'));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps a wait through an answer that did not name the sessions, then counts on from where it was', () => {
    const shown = tracks(1_000);
    const { result, rerender } = renderHook(
      ({ read, atMs, named }) => useSessionStateSince(read, atMs, shown, named),
      { initialProps: { ...answer(5_000_000, 'waitingAnswer'), named: true } },
    );
    expect(result.current.get(41)).toMatchObject({ state: 'waitingAnswer', sinceMs: 5_000_000 });

    act(() => noteSessionAnswer(5_002_000));
    rerender({ read: [], atMs: 5_002_000, named: false });
    expect(result.current.get(41)).toMatchObject({ state: 'waitingAnswer', sinceMs: 5_000_000 });

    rerender({ ...answer(5_004_000, 'waitingAnswer'), named: true });
    expect(result.current.get(41)).toMatchObject({ state: 'waitingAnswer', sinceMs: 5_000_000, sinceStart: true });
  });
});
