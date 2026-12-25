import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({ nativeInvoke: () => invoke }));

import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { LOOKED_AFTER_MS, LOOK_RENEWED_MS, useLookKept } from './use-look-kept';

const LIST = { vaultPath: '/map', line: 'l'.repeat(64), tip: 'a'.repeat(40) };
const NEWER = 'b'.repeat(40);

function show(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
}
let hasFocus = true;
function focus(next: boolean) {
  hasFocus = next;
  window.dispatchEvent(new Event(next ? 'focus' : 'blur'));
}
const move = () => window.dispatchEvent(new Event('pointermove'));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  invoke.mockClear();
  clearArrivalMemory();
  vi.spyOn(document, 'hasFocus').mockImplementation(() => hasFocus);
  show('visible');
  focus(true);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

test('a list is looked at ten seconds after the first sign of somebody there', async () => {
  const { result } = renderHook(() => useLookKept(LIST));
  await wait(3 * 24 * 60 * 60_000);
  move();
  await wait(LOOKED_AFTER_MS - 1);
  expect(invoke, 'the days nobody was there do not count').not.toHaveBeenCalled();
  expect(result.current).toBe(false);
  await wait(1);
  expect(invoke).toHaveBeenCalledExactlyOnceWith('last_place_write', { rootPath: '/map', record: { line: LIST.line, tip: LIST.tip } });
  expect(result.current).toBe(true);
});

test('a window left open after a look is not taken for a person who stayed', async () => {
  renderHook(() => useLookKept(LIST));
  move();
  await wait(LOOKED_AFTER_MS);
  await wait(3 * 24 * 60 * 60_000);
  expect(invoke).toHaveBeenCalledTimes(1);
});

test.each([
  ['hidden', () => show('hidden'), () => show('visible')],
  ['beside the window in use', () => focus(false), () => focus(true)],
])('time %s does not count', async (_, leave, come) => {
  renderHook(() => useLookKept(LIST));
  move();
  await wait(6_000);
  leave();
  move();
  await wait(60_000);
  come();
  await wait(3_999);
  expect(invoke).not.toHaveBeenCalled();
  await wait(1);
  expect(invoke).toHaveBeenCalledTimes(1);
});

test('a newer commit on screen is looked at anew', async () => {
  const { rerender, result } = renderHook(({ list }) => useLookKept(list), { initialProps: { list: LIST } });
  move();
  await wait(LOOKED_AFTER_MS);
  rerender({ list: { ...LIST, tip: NEWER } });
  expect(result.current).toBe(false);
  await wait(LOOKED_AFTER_MS);
  expect(invoke).toHaveBeenCalledTimes(1);
  move();
  await wait(LOOKED_AFTER_MS);
  expect(invoke).toHaveBeenLastCalledWith('last_place_write', { rootPath: '/map', record: { line: LIST.line, tip: NEWER } });
});

test('reading on in another part of Merged renews the look, with the commit last seen', async () => {
  const { rerender } = renderHook(({ list }: { list: Parameters<typeof useLookKept>[0] }) => useLookKept(list), { initialProps: { list: LIST as Parameters<typeof useLookKept>[0] } });
  rerender({ list: { ...LIST, tip: null } });
  move();
  await wait(LOOK_RENEWED_MS);
  expect(invoke, 'nothing was seen yet').not.toHaveBeenCalled();
  rerender({ list: LIST });
  move();
  await wait(LOOKED_AFTER_MS);
  rerender({ list: { ...LIST, tip: null } });
  move();
  await wait(LOOK_RENEWED_MS - 1);
  expect(invoke).toHaveBeenCalledTimes(1);
  await wait(1);
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(invoke).toHaveBeenLastCalledWith('last_place_write', { rootPath: '/map', record: { line: LIST.line, tip: LIST.tip } });
  rerender({ list: { ...LIST, line: 'm'.repeat(64), tip: null } });
  move();
  await wait(LOOK_RENEWED_MS);
  expect(invoke, 'a look at one branch is none at another').toHaveBeenCalledTimes(2);
});
