import { act, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { RESTS_AFTER_MS, useHandHold } from './use-hand-hold';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('holds the rows while the pointer moves over them and lets them go once it lies still', () => {
  const list = document.createElement('div');
  const report = vi.fn();
  const { result } = renderHook(() => useHandHold({ current: list }, report));
  fireEvent.pointerMove(list);
  expect(result.current).toBe(true);
  act(() => void vi.advanceTimersByTime(RESTS_AFTER_MS - 100));
  fireEvent.pointerMove(list);
  act(() => void vi.advanceTimersByTime(RESTS_AFTER_MS - 100));
  expect(result.current).toBe(true);
  act(() => void vi.advanceTimersByTime(200));
  expect(result.current).toBe(false);
  expect(report).toHaveBeenLastCalledWith(false);
});
