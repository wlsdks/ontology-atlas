import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lateAfter, type ReadOf } from '@/tests/helpers/late-read';
import type { AgentSessionRow, AgentSessionsRead, AgentSteps, AgentSubagents } from '@/shared/contract/work-status';
import { HIDDEN_KEEP_MS, SESSIONS_ASK_MS, STARTED_TASKS_ALONE, useAgentSessions } from './use-agent-sessions';

const native = vi.hoisted(() => ({ readAgentSessions: vi.fn<ReadOf<'work_status_agent_sessions'>>(), setAgentSessionsRead: vi.fn(), setSessionNamesRead: vi.fn() }));
vi.mock('@/shared/lib/work-status/tauri-work-status', async () => (await import('@/tests/helpers/late-read')).asReplies(native));

const WAITING: AgentSessionsRead = { status: 'read', readSerial: 1, rows: [{ worktreeId: 'feat-a', pid: 41, state: 'waitingApproval' }] };
const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('useAgentSessions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    native.readAgentSessions.mockReset().mockResolvedValue(WAITING);
    native.setAgentSessionsRead.mockReset().mockResolvedValue(undefined);
    native.setSessionNamesRead.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  });
  afterEach(() => vi.useRealTimers());

  it('asks while the read is on and hands over the rows with how the read went', async () => {
    const { result } = renderHook(() => useAgentSessions('/repo', true));
    expect(result.current.status).toBe('pending');
    await settle(0);
    expect(result.current).toMatchObject({ status: WAITING.status, rows: WAITING.rows });
    await settle(SESSIONS_ASK_MS * 3);
    expect(native.readAgentSessions).toHaveBeenCalledTimes(4);
    expect(native.setAgentSessionsRead.mock.calls).toEqual([[true]]);
  });

  it('asks for the started tasks alone without a repository, and hands over their sessions apart', async () => {
    const inTasks = [{ worktreeId: 'task-1', pid: 9, state: 'waitingApproval' as const }];
    native.readAgentSessions.mockResolvedValue({ ...WAITING, rows: [], inTasks });
    const { result } = renderHook(() => useAgentSessions(STARTED_TASKS_ALONE, true));
    await settle(0);
    expect(native.readAgentSessions).toHaveBeenLastCalledWith(null, null, false);
    expect(result.current).toMatchObject({ status: 'read', rows: [], inTasks });
  });

  it('says the read failed, keeping its rows, when the runtime refuses an ask', async () => {
    const { result } = renderHook(() => useAgentSessions('/repo', true));
    await settle(0);
    expect(result.current).toMatchObject({ status: 'read', rows: WAITING.rows });

    native.readAgentSessions.mockRejectedValueOnce(new Error('runtime gone'));
    await settle(SESSIONS_ASK_MS);
    expect(result.current).toMatchObject({ status: 'atlasFailed', rows: WAITING.rows });

    await settle(SESSIONS_ASK_MS);
    expect(result.current.status).toBe('read');
    expect(native.readAgentSessions).toHaveBeenLastCalledWith('/repo', null, false);
  });

  it('says the list was not read while the switch cannot be sent, and sends it again with each ask', async () => {
    native.setAgentSessionsRead.mockRejectedValueOnce(new Error('ipc closed'));
    const { result } = renderHook(() => useAgentSessions('/repo', true));
    await settle(0);
    expect(result.current.status).toBe('atlasFailed');
    expect(native.readAgentSessions).not.toHaveBeenCalled();
    await settle(SESSIONS_ASK_MS);
    expect(result.current.status).toBe('read');
    await settle(SESSIONS_ASK_MS);
    expect(native.setAgentSessionsRead).toHaveBeenCalledTimes(2);
  });

  it('asks for no list until Rust has heard that names are off, and sends that again before each ask', async () => {
    const { result, rerender } = renderHook(({ names }) => useAgentSessions('/repo', true, names), { initialProps: { names: true } });
    await settle(0);
    native.readAgentSessions.mockClear();
    native.setSessionNamesRead.mockClear();
    native.setSessionNamesRead.mockRejectedValueOnce(new Error('ipc closed')).mockRejectedValueOnce(new Error('ipc closed'));
    rerender({ names: false });
    await settle(SESSIONS_ASK_MS);
    expect(native.setSessionNamesRead.mock.calls).toEqual([[false], [false]]);
    expect(native.readAgentSessions, 'Rust would read the names the page shows as off').not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ status: 'atlasFailed', rows: WAITING.rows });

    await settle(SESSIONS_ASK_MS);
    expect(native.setSessionNamesRead).toHaveBeenCalledTimes(3);
    expect(native.readAgentSessions).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('read');
    await settle(SESSIONS_ASK_MS * 3);
    expect(native.setSessionNamesRead).toHaveBeenCalledTimes(3);
  });

  it('sends the newest choice of names when an older one was lost', async () => {
    native.setSessionNamesRead.mockRejectedValueOnce(new Error('ipc closed'));
    const { rerender } = renderHook(({ names }) => useAgentSessions('/repo', false, names), { initialProps: { names: false } });
    await settle(0);
    rerender({ names: true });
    await settle(SESSIONS_ASK_MS);
    expect(native.setSessionNamesRead.mock.calls).toEqual([[false], [true]]);
  });

  it('never sends a lost choice of names again once its screen has gone, as another may have sent its own', async () => {
    let lose = (_: Error) => {};
    native.setSessionNamesRead.mockReturnValueOnce(new Promise((_, reject) => { lose = reject; }));
    const { unmount } = renderHook(() => useAgentSessions('/repo', true, true));
    await settle(0);
    unmount();
    lose(new Error('ipc closed'));
    await settle(SESSIONS_ASK_MS);
    expect(native.setSessionNamesRead.mock.calls).toEqual([[true]]);
  });

  it('asks nothing while the read is off, however long the screen stays open', async () => {
    const { result } = renderHook(() => useAgentSessions('/repo', false));
    await settle(SESSIONS_ASK_MS * 30);
    expect(native.readAgentSessions).not.toHaveBeenCalled();
    expect(native.setAgentSessionsRead.mock.calls).toEqual([[false]]);
    expect(result.current).toMatchObject({ rows: [], status: 'off' });
  });

  it('asks nothing while the screen is hidden, and asks again once it shows', async () => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    renderHook(() => useAgentSessions('/repo', true));
    await settle(SESSIONS_ASK_MS * 30);
    expect(native.readAgentSessions).not.toHaveBeenCalled();

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    await settle(SESSIONS_ASK_MS);
    expect(native.readAgentSessions).toHaveBeenCalledTimes(1);
  });

  it('stops asking, drops its rows and tells Rust when the read is switched off', async () => {
    const { result, rerender } = renderHook(({ enabled }) => useAgentSessions('/repo', enabled), { initialProps: { enabled: true } });
    await settle(0);
    expect(result.current.rows).toHaveLength(1);

    rerender({ enabled: false });
    const asked = native.readAgentSessions.mock.calls.length;
    await settle(SESSIONS_ASK_MS * 30);
    expect(native.readAgentSessions).toHaveBeenCalledTimes(asked);
    expect(native.setAgentSessionsRead.mock.calls).toEqual([[true], [false]]);
    expect(result.current).toMatchObject({ rows: [], status: 'off' });
  });

  it('starts from nothing when the read is switched on again', async () => {
    const { result, rerender } = renderHook(({ enabled }) => useAgentSessions('/repo', enabled), { initialProps: { enabled: true } });
    await settle(0);
    rerender({ enabled: false });
    native.readAgentSessions.mockReturnValue(new Promise(() => undefined));
    rerender({ enabled: true });
    expect(result.current).toMatchObject({ rows: [], status: 'pending' });
  });

  it('sends back the serial it holds and keeps its object while Rust answers that nothing changed', async () => {
    const { result } = renderHook(() => useAgentSessions('/repo', true));
    await settle(0);
    const held = result.current;
    expect(native.readAgentSessions.mock.calls[0]).toEqual(['/repo', null, false]);
    native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: 1 });
    await settle(SESSIONS_ASK_MS);
    expect(native.readAgentSessions.mock.calls[1]).toEqual(['/repo', 1, false]);
    expect(result.current).toBe(held);
  });

  it('asks for steps only when its screen shows them, and follows the switch without starting over', async () => {
    const { rerender } = renderHook(({ steps }: { steps: boolean }) => useAgentSessions('/repo', true, true, undefined, steps), { initialProps: { steps: true } });
    await settle(0);
    expect(native.readAgentSessions.mock.calls[0]).toEqual(['/repo', null, true]);
    rerender({ steps: false });
    await settle(SESSIONS_ASK_MS);
    expect(native.readAgentSessions.mock.calls.at(-1)?.[2]).toBe(false);
  });

  it('keeps what it had while Rust answers that a read is running', async () => {
    const { result } = renderHook(() => useAgentSessions('/repo', true));
    await settle(0);
    native.readAgentSessions.mockResolvedValue(null);
    await settle(SESSIONS_ASK_MS);
    expect(result.current).toMatchObject({ status: WAITING.status, rows: WAITING.rows });
  });

  it('hands on no name while names are off, tells Rust, and puts the name in no call, storage or address', async () => {
    const planted = `ATLAS_PLANTED_7f3c${'x'.repeat(500)}`;
    native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: 1, rows: [{ worktreeId: 'feat-a', pid: 41, state: 'working', name: planted }] });
    const { result, rerender } = renderHook(({ names }) => useAgentSessions('/repo', true, names), { initialProps: { names: true } });
    await settle(0);
    expect(result.current.rows[0].name).toBe(planted);

    rerender({ names: false });
    expect(result.current.rows).toEqual([{ worktreeId: 'feat-a', pid: 41, state: 'working' }]);
    expect(native.setSessionNamesRead.mock.calls).toEqual([[true], [false]]);
    await settle(SESSIONS_ASK_MS);
    expect(result.current.rows[0]).not.toHaveProperty('name');

    const sent = JSON.stringify([...native.readAgentSessions.mock.calls, ...native.setAgentSessionsRead.mock.calls, ...native.setSessionNamesRead.mock.calls]);
    expect(sent).not.toContain('ATLAS_PLANTED_7f3c');
    const stored = Object.keys(window.localStorage).map(key => `${key}=${window.localStorage.getItem(key)}`).join('\n');
    expect(stored).not.toContain('ATLAS_PLANTED_7f3c');
    expect(window.location.href).not.toContain('ATLAS_PLANTED_7f3c');
  });

  it('hands on a name the next answer brings once names are on', async () => {
    native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: 1, rows: [{ worktreeId: 'feat-a', pid: 41, state: 'working' }] });
    const { result } = renderHook(() => useAgentSessions('/repo', true));
    await settle(0);
    native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: 2, rows: [{ worktreeId: 'feat-a', pid: 41, state: 'working', name: 'feat-a-x1' }] });
    await settle(SESSIONS_ASK_MS);
    expect(result.current.rows[0].name).toBe('feat-a-x1');
  });

  it('hands on a new tool-use step on a row whose state and name did not change', async () => {
    const row: AgentSessionRow = { worktreeId: 'feat-a', pid: 41, state: 'working', model: 'claude-opus-5-5', toolUses: [{ atMs: 20_000, count: 1 }] };
    native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: 1, rows: [row] });
    const { result } = renderHook(() => useAgentSessions('/repo', true));
    await settle(0);
    const stepped = { ...row, toolUses: [...row.toolUses!, { atMs: 40_000, count: 2 }] };
    native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: 2, rows: [stepped] });
    await settle(SESSIONS_ASK_MS);
    expect(result.current.rows[0].toolUses).toEqual(stepped.toolUses);
  });

  it('keeps the model, tool uses and subagents of a row while names are off', async () => {
    const subagents: AgentSubagents = { status: 'read', running: [], unknown: 1 };
    const row: AgentSessionRow = { worktreeId: 'feat-a', pid: 41, state: 'working', name: 'feat-a-x1', model: 'claude-opus-5-5', toolUses: [{ atMs: 20_000, count: 3 }], subagents };
    native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: 1, rows: [row] });
    const { result } = renderHook(() => useAgentSessions('/repo', true, false));
    await settle(0);
    expect(result.current.rows).toEqual([{ worktreeId: 'feat-a', pid: 41, state: 'working', model: 'claude-opus-5-5', toolUses: [{ atMs: 20_000, count: 3 }], subagents }]);
  });

  it('asks nothing once the screen that asked is gone', async () => {
    const { unmount } = renderHook(() => useAgentSessions('/repo', true));
    await settle(0);
    unmount();
    const asked = native.readAgentSessions.mock.calls.length;
    await settle(SESSIONS_ASK_MS * 30);
    expect(native.readAgentSessions).toHaveBeenCalledTimes(asked);
  });

  it('tells the watch of each answer but none while hidden, and that it was switched off', async () => {
    const watch = { noteAnswer: vi.fn(), forget: vi.fn() };
    const { rerender } = renderHook(({ enabled }) => useAgentSessions('/repo', enabled, true, watch), { initialProps: { enabled: true } });
    await settle(SESSIONS_ASK_MS * 3);
    expect(watch.noteAnswer).toHaveBeenCalledTimes(native.readAgentSessions.mock.calls.length);

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    const noted = watch.noteAnswer.mock.calls.length;
    await settle(SESSIONS_ASK_MS * 30);
    expect(watch.noteAnswer).toHaveBeenCalledTimes(noted);
    expect(watch.forget).not.toHaveBeenCalled();

    rerender({ enabled: false });
    expect(watch.forget).toHaveBeenCalledTimes(1);
  });

  it('holds no step, question or task 10 s after it is hidden, and asks for all of it at once when shown', async () => {
    const steps: AgentSteps = { recent: [{ tool: 'Bash', line: { words: ['PLANTED'], full: null, description: null, scriptLines: null, kind: null }, startedAtMs: 1, endedAtMs: null, failed: false }], background: [], question: 'PLANTED', contextTokens: 1 };
    const subagents: AgentSubagents = { status: 'read', unknown: 0, running: [{ type: 'implementer', model: null, worktreeId: null, startedAtMs: null, lastRecordAtMs: null, toolUses: [], number: 1, task: 'PLANTED', steps }] };
    const row: AgentSessionRow = { worktreeId: 'feat-a', pid: 41, state: 'working', name: 'feat-a-x1', steps, subagents, heardFrom: [{ fromPid: 42, atMs: 1 }] };
    native.readAgentSessions.mockResolvedValue({ status: 'read', readSerial: 1, rows: [row] });
    const { result } = renderHook(() => useAgentSessions('/repo', true, true, undefined, true));
    await settle(0);
    const show = (value: string) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    act(() => show('hidden'));
    await settle(HIDDEN_KEEP_MS - 1);
    expect(result.current.rows).toEqual([row]);
    await settle(1);
    expect(JSON.stringify(result.current)).not.toContain('PLANTED');
    expect(result.current.rows[0]).not.toHaveProperty('heardFrom');
    expect(result.current.rows).toMatchObject([{ pid: 41, name: 'feat-a-x1', subagents: { running: [{ type: 'implementer', number: 1 }] } }]);

    act(() => show('visible'));
    await settle(0);
    expect(native.readAgentSessions).toHaveBeenLastCalledWith('/repo', null, true);
    expect(result.current.rows).toEqual([row]);
    const asked = native.readAgentSessions.mock.calls.length;
    await settle(SESSIONS_ASK_MS * 2);
    expect(native.readAgentSessions).toHaveBeenCalledTimes(asked + 2);
  });

  it('holds no step of an answer that lands long after the page hid', async () => {
    let answer = (_: AgentSessionsRead) => {};
    native.readAgentSessions.mockReturnValueOnce(new Promise(resolve => { answer = resolve; }));
    const { result } = renderHook(() => useAgentSessions('/repo', true, true, undefined, true));
    await settle(0);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await settle(HIDDEN_KEEP_MS + 1000);
    await act(async () => answer({ status: 'read', readSerial: 1, rows: [{ worktreeId: 'feat-a', pid: 41, state: 'working', steps: { recent: [], background: [], question: 'PLANTED', contextTokens: null } }] }));
    expect(result.current.rows).toEqual([{ worktreeId: 'feat-a', pid: 41, state: 'working' }]);
  });

  it('says an ask was late, not that the program failed, and keeps the rows', async () => {
    const { result } = renderHook(() => useAgentSessions('/repo', true));
    await settle(0);
    native.readAgentSessions.mockImplementationOnce(lateAfter(15_000));
    await settle(SESSIONS_ASK_MS + 15_000);
    expect(result.current).toMatchObject({ status: 'late', rows: WAITING.rows });
    await settle(SESSIONS_ASK_MS);
    expect(result.current.status).toBe('read');
  });
});
