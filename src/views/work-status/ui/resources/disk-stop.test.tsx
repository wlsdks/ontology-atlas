import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { BuildOutputRead } from '@/shared/contract/work-status';
import { buildOutputAnswers } from '@/tests/helpers/build-output-answers';
import { invokeOf } from '@/tests/helpers/fake-operations';

import { diskNow, pressClear, pressStop, useDiskRun } from './disk-run';

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke, isTauri: () => true }));

const answers = buildOutputAnswers();
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const seconds = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 1000));

it('keeps a Stop pressed before Rust clears, and sends it once Rust does, with the tab left by then', async () => {
  let told: BuildOutputRead = answers.somethingToClear;
  let stops = 0;
  native.invoke.mockImplementation(invokeOf({
    build_output_read: () => told,
    build_output_clear: asked => (asked.ask === 'offer' ? { act: 'build_output_clear', id: 'offer-1', shown: null } : new Promise<never>(() => undefined)),
    build_output_stop: () => {
      stops += 1;
      return null;
    },
  }));
  const { result, unmount } = renderHook(() => useDiskRun('/shop', true));
  await seconds(1);
  await act(async () => void pressClear('whole-profile'));
  await act(async () => void pressStop());
  await seconds(5);
  expect(diskNow(result.current)?.clearing).toEqual({ phase: 'stopping', step: 'whole-profile' });
  expect(stops).toBe(0);

  unmount();
  told = answers.clearingAll;
  await seconds(5);
  expect(stops).toBe(1);
});
