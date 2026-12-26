import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TURN_SILENCE_LIMIT_MS } from '@/features/acp-session/model/turn-liveness';

import { useTurnSilence } from './use-turn-timing';

afterEach(() => {
  vi.useRealTimers();
});

describe('chat panel: honest about what it cannot do', () => {
  it('a turn that keeps talking is never called stalled however long it runs', async () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(
      ({ lastTurnUpdateAt }) => useTurnSilence({ busy: true, lastTurnUpdateAt, waitsForPerson: false, status: 'thinking' }),
      { initialProps: { lastTurnUpdateAt: Date.now() } },
    );

    // Three quiet stretches, each just under the limit, with one word between them: a real sweep.
    for (let round = 0; round < 3; round += 1) {
      await act(() => vi.advanceTimersByTimeAsync(TURN_SILENCE_LIMIT_MS - 10_000));
      expect(result.current.turnSilent, `quiet stretch ${round}`).toBe(false);
      rerender({ lastTurnUpdateAt: Date.now() });
    }
    expect(result.current.turnSilent).toBe(false);

    // The same turn left quiet past the limit is called silent, so the sweep above proves something.
    await act(() => vi.advanceTimersByTimeAsync(TURN_SILENCE_LIMIT_MS + 6_000));
    expect(result.current.turnSilent).toBe(true);
  });
});
