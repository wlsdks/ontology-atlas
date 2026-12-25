import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({ nativeInvoke: () => invoke }));

import { LOOKED_AFTER_MS, LOOK_RENEWED_MS, useLookKept } from './use-look-kept';

const LIST = { vaultPath: '/map', line: 'l'.repeat(64), tip: 'a'.repeat(40) };

function show(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
}
const move = () => window.dispatchEvent(new Event('pointermove'));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => { vi.useFakeTimers(); invoke.mockClear(); show('visible'); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

test('a list is looked at after ten seconds in front and a sign of somebody there', async () => {
  const { result } = renderHook(() => useLookKept(LIST));
  move();
  await wait(LOOKED_AFTER_MS - 1);
  expect(invoke).not.toHaveBeenCalled();
  expect(result.current).toBe(false);
  await wait(1);
  expect(invoke).toHaveBeenCalledExactlyOnceWith('last_place_write', { rootPath: '/map', record: { line: LIST.line, tip: LIST.tip } });
  expect(result.current).toBe(true);
});

test('a window nobody touches keeps nothing, however long it stands open', async () => {
  renderHook(() => useLookKept(LIST));
  await wait(3 * 24 * 60 * 60_000);
  expect(invoke).not.toHaveBeenCalled();
  move();
  await wait(0);
  expect(invoke).toHaveBeenCalledTimes(1);
});

test('a window left open after a look is not taken for a person who stayed', async () => {
  renderHook(() => useLookKept(LIST));
  move();
  await wait(LOOKED_AFTER_MS);
  await wait(3 * 24 * 60 * 60_000);
  expect(invoke).toHaveBeenCalledTimes(1);
});

test('time behind another window does not count', async () => {
  renderHook(() => useLookKept(LIST));
  move();
  await wait(6_000);
  show('hidden');
  await wait(60_000);
  show('visible');
  await wait(3_999);
  expect(invoke).not.toHaveBeenCalled();
  await wait(1);
  expect(invoke).toHaveBeenCalledTimes(1);
});

test('a long reading renews the time, and a newer commit on screen is looked at anew', async () => {
  const { rerender } = renderHook(({ list }) => useLookKept(list), { initialProps: { list: LIST } });
  move();
  await wait(LOOKED_AFTER_MS + 5 * 60_000);
  move();
  await wait(5 * 60_000 - 1);
  expect(invoke).toHaveBeenCalledTimes(1);
  await wait(1);
  expect(LOOK_RENEWED_MS).toBe(10 * 60_000);
  expect(invoke).toHaveBeenCalledTimes(2);
  rerender({ list: { ...LIST, tip: 'b'.repeat(40) } });
  await wait(LOOKED_AFTER_MS);
  expect(invoke).toHaveBeenCalledTimes(2);
  move();
  await wait(0);
  expect(invoke).toHaveBeenLastCalledWith('last_place_write', { rootPath: '/map', record: { line: LIST.line, tip: 'b'.repeat(40) } });
});
