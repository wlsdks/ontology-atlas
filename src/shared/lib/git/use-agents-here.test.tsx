import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { writeSessionListRead } from '@/shared/lib/preferences/work-status-preferences';

import { AGENTS_ASK_MS, useAgentsHere } from './use-agents-here';

const native = vi.hoisted(() => ({ invoke: vi.fn(), setAgentSessionsRead: vi.fn() }));
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({ nativeInvoke: () => native.invoke }));
vi.mock('@/shared/lib/work-status/tauri-work-status', () => ({ setAgentSessionsRead: native.setAgentSessionsRead }));

const working = { readSerial: 4, openWorktreeId: 'main', sessions: [{ state: 'working', worktreeId: 'main' }] };
const NOBODY = { here: [], everywhere: [] };
const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

// The rest of its behaviour is proven on the screen, in `tests/e2e/git/agent-here.spec.ts`.
describe('useAgentsHere', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    native.invoke.mockReset().mockResolvedValue(working);
    native.setAgentSessionsRead.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    localStorage.clear();
    vi.useRealTimers();
  });

  it('keeps an agent of another worktree apart from those the open folder has to mind', async () => {
    const own = { state: 'open', worktreeId: 'fix' };
    const other = { state: 'working', worktreeId: 'main' };
    native.invoke.mockResolvedValue({ readSerial: 1, openWorktreeId: 'fix', sessions: [other, own] });
    const { result } = renderHook(() => useAgentsHere('/repo'));
    await settle(0);
    expect(result.current).toEqual({ here: [own], everywhere: [other, own] });
  });

  it('drops what it saw, tells Rust and asks no more once the read is switched off', async () => {
    const { result } = renderHook(() => useAgentsHere('/repo'));
    await settle(AGENTS_ASK_MS);
    expect(result.current).toEqual({ here: working.sessions, everywhere: working.sessions });
    act(() => writeSessionListRead(false));
    expect(result.current).toEqual(NOBODY);
    const asked = native.invoke.mock.calls.length;
    await settle(AGENTS_ASK_MS * 30);
    expect(native.invoke).toHaveBeenCalledTimes(asked);
    expect(native.setAgentSessionsRead.mock.calls).toEqual([[true], [false]]);

    act(() => writeSessionListRead(true));
    expect(result.current).toEqual(NOBODY);
    await settle(0);
    expect(native.invoke).toHaveBeenLastCalledWith('git_agents_here', { vaultPath: '/repo', readSerial: null });
  });

  it('asks nothing until Rust has heard that the read is on, and says so again until it has', async () => {
    native.setAgentSessionsRead.mockRejectedValueOnce(new Error('lost on its way'));
    const { result } = renderHook(() => useAgentsHere('/repo'));
    await settle(0);
    expect(native.invoke).not.toHaveBeenCalled();
    await settle(AGENTS_ASK_MS);
    expect(native.setAgentSessionsRead.mock.calls).toEqual([[true], [true]]);
    expect(result.current).toEqual({ here: working.sessions, everywhere: working.sessions });
    await settle(AGENTS_ASK_MS * 3);
    expect(native.setAgentSessionsRead).toHaveBeenCalledTimes(2);
  });

  it('never shows one folder the answer of another, even one that arrives late', async () => {
    let answerLate = (_: unknown) => {};
    native.invoke.mockImplementation((_, args: { vaultPath: string }) =>
      args.vaultPath === '/repo' ? new Promise((resolve) => (answerLate = resolve)) : Promise.resolve({ readSerial: 5, openWorktreeId: 'main', sessions: [] }),
    );
    const { result, rerender } = renderHook(({ folder }) => useAgentsHere(folder), { initialProps: { folder: '/repo' } });
    await settle(0);
    rerender({ folder: '/other' });
    await settle(0);
    answerLate(working);
    await settle(0);
    expect(result.current).toEqual(NOBODY);
    expect(native.invoke).toHaveBeenLastCalledWith('git_agents_here', { vaultPath: '/other', readSerial: null });
  });
});
