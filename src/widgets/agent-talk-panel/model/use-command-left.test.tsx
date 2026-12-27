import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { LOOK_AGAIN_MS } from './use-look-again';
import { STILL_RUNS_AFTER_MS, useCommandLeft } from './use-command-left';

let runs = true;
const commandRuns = vi.fn(async () => runs);
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const isHidden = vi.spyOn(document, 'hidden', 'get');

beforeEach(() => {
  runs = true;
  isHidden.mockReturnValue(false);
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

it('names no command that is over a moment after the agent came to rest', async () => {
  const { result } = renderHook(() => useCommandLeft(true, commandRuns));
  await pass(0);
  expect(result.current).toBe(false);
  runs = false;
  await pass(STILL_RUNS_AFTER_MS + LOOK_AGAIN_MS);
  expect(result.current).toBe(false);
});

it('names one that goes on, until it has ended', async () => {
  const { result } = renderHook(() => useCommandLeft(true, commandRuns));
  await pass(STILL_RUNS_AFTER_MS);
  expect(result.current).toBe(true);
  runs = false;
  await pass(LOOK_AGAIN_MS);
  expect(result.current).toBe(false);
});

it('looks again as the window is seen again, and not while it is covered', async () => {
  const { result } = renderHook(() => useCommandLeft(true, commandRuns));
  await pass(STILL_RUNS_AFTER_MS);
  isHidden.mockReturnValue(true);
  runs = false;
  await pass(3 * LOOK_AGAIN_MS);
  expect(result.current).toBe(true);
  isHidden.mockReturnValue(false);
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  expect(result.current).toBe(false);
});
