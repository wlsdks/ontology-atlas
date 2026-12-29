import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LastWords } from '@/shared/contract/work-status';
import { HIDDEN_KEEP_MS } from '@/shared/lib/work-status/use-agent-sessions';
import type { ReadOf } from '@/tests/helpers/late-read';
import { useLastWords } from './use-last-words';
import { FIRST_TRAIL_ASK_MS, TRAIL_ASK_MS } from '@/shared/lib/work-status/use-step-trail';

const native = vi.hoisted(() => ({ readLastWords: vi.fn<ReadOf<'work_status_last_words'>>() }));
vi.mock('@/shared/lib/work-status/tauri-work-status', async () => (await import('@/tests/helpers/late-read')).asReplies(native));

const NOT_READ: LastWords = { kind: 'not-read' };
const said = (text: string): LastWords => ({ kind: 'read', request: { text, isCut: false }, answer: null });
const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

let visibility: DocumentVisibilityState = 'visible';
const setVisibility = (next: DocumentVisibilityState) => act(() => {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
});
const open = (pid: number | null = 41) => renderHook(({ of }) => useLastWords('/repo', of), { initialProps: { of: pid } });

describe('useLastWords', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    native.readLastWords.mockReset().mockImplementation(async (_, pid) => (pid === null ? NOT_READ : said(`to ${pid}`)));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('asks nothing while no session is named', async () => {
    const { result } = open(null);
    await settle(TRAIL_ASK_MS * 2);
    expect(result.current).toBeNull();
    expect(native.readLastWords).not.toHaveBeenCalled();
  });

  it('asks again soon until they are read, and keeps them through an ask that read nothing', async () => {
    native.readLastWords.mockResolvedValueOnce(NOT_READ);
    const { result } = open();
    await settle(0);
    expect(result.current).toBeNull();
    await settle(FIRST_TRAIL_ASK_MS);
    expect(result.current?.request?.text).toBe('to 41');
    native.readLastWords.mockResolvedValueOnce(NOT_READ);
    await settle(TRAIL_ASK_MS);
    expect(result.current?.request?.text).toBe('to 41');
  });

  it('lets go at once as the session is left, and never shows one session what another said', async () => {
    const { result, rerender } = open();
    await settle(0);
    let land: (words: LastWords) => void = () => undefined;
    native.readLastWords.mockReturnValueOnce(new Promise((resolve) => (land = resolve)));
    await settle(TRAIL_ASK_MS);
    rerender({ of: 42 });
    expect(result.current).toBeNull();
    expect(native.readLastWords.mock.calls.slice(-2)).toEqual([['/repo', null], ['/repo', 42]]);
    await act(async () => land(said('late, to 41')));
    await settle(0);
    expect(result.current?.request?.text).toBe('to 42');
    rerender({ of: null });
    expect(result.current).toBeNull();
    expect(native.readLastWords.mock.lastCall).toEqual(['/repo', null]);
  });

  it('asks nothing while hidden, and holds nothing 10 seconds later', async () => {
    const { result } = open();
    await settle(0);
    setVisibility('hidden');
    const asks = native.readLastWords.mock.calls.length;
    await settle(HIDDEN_KEEP_MS - 1);
    expect(result.current).not.toBeNull();
    await settle(1);
    expect(result.current).toBeNull();
    expect(native.readLastWords).toHaveBeenCalledTimes(asks);
    setVisibility('visible');
    await settle(0);
    expect(result.current?.request?.text).toBe('to 41');
  });

  it('draws nothing old after a long hide in which no timer ran', async () => {
    const { result } = open();
    await settle(0);
    setVisibility('hidden');
    vi.setSystemTime(Date.now() + HIDDEN_KEEP_MS);
    native.readLastWords.mockResolvedValueOnce(NOT_READ);
    setVisibility('visible');
    expect(result.current).toBeNull();
  });
});
