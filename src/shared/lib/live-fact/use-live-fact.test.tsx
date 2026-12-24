import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { useLiveFact } from './use-live-fact';

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const show = (state: DocumentVisibilityState) =>
  act(async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
  });
const fact = (name: string, everyMs = 1_000, repository = '/a') => ({ name, repository, everyMs });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('goes on with the other facts while one hangs and one throws, and calls the hanging one old', async () => {
  const hanging = vi.fn<() => Promise<string>>().mockResolvedValueOnce('before').mockReturnValue(new Promise(() => {}));
  const throwing = vi.fn(() => {
    throw new Error('refused');
  });
  let count = 0;
  const quick = vi.fn(async () => (count += 1));
  const { result, unmount } = renderHook(() => ({
    hung: useLiveFact(fact('hung'), hanging),
    thrown: useLiveFact(fact('thrown'), throwing),
    quick: useLiveFact(fact('quick'), quick),
  }));
  await pass(1_500);
  expect(result.current.hung).toEqual({ value: 'before', isOld: false, hasFailed: false });
  await pass(58_500);
  expect(result.current.quick.value).toBe(quick.mock.calls.length);
  expect(quick.mock.calls.length).toBeGreaterThan(55);
  expect(hanging, 'one read in flight').toHaveBeenCalledTimes(2);
  expect(result.current.hung).toEqual({ value: 'before', isOld: true, hasFailed: false });
  expect(result.current.thrown).toEqual({ value: undefined, isOld: false, hasFailed: true });
  expect(throwing.mock.calls.length, 'later each time').toBeLessThan(8);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('keeps the value of before beside a failure, and reads at its own pace again once one answers', async () => {
  const read = vi.fn<() => Promise<string>>().mockResolvedValueOnce('first').mockRejectedValueOnce(new Error('no')).mockResolvedValue('second');
  const { result } = renderHook(() => useLiveFact(fact('flaky'), read));
  await pass(1_000);
  expect(result.current).toEqual({ value: 'first', isOld: true, hasFailed: true });
  await pass(2_000);
  expect(result.current).toEqual({ value: 'second', isOld: false, hasFailed: false });
  await pass(3_000);
  expect(read).toHaveBeenCalledTimes(6);
});

it('reads nothing while hidden, and once at once when shown again, with the value called old until then', async () => {
  let now = 'before';
  const read = vi.fn(async () => now);
  const { result } = renderHook(() => useLiveFact(fact('shown', 30_000), read));
  await pass(0);
  await show('hidden');
  now = 'after';
  await pass(10 * 60_000);
  expect(read).toHaveBeenCalledTimes(1);

  let answer = () => {};
  read.mockImplementationOnce(() => new Promise(resolve => (answer = () => resolve(now))));
  await show('visible');
  expect(read).toHaveBeenCalledTimes(2);
  expect(result.current).toMatchObject({ value: 'before', isOld: true });
  await act(async () => answer());
  expect(result.current).toEqual({ value: 'after', isOld: false, hasFailed: false });
  await pass(5_000);
  await show('hidden');
  await pass(5_000);
  expect(read).toHaveBeenCalledTimes(2);
  await show('visible');
  expect(read, 'before its pace').toHaveBeenCalledTimes(3);
  await pass(29_000);
  expect(read).toHaveBeenCalledTimes(3);
});

it('reads again at once after a read that began before the window was hidden', async () => {
  let answer = (_: string) => {};
  const read = vi.fn(() => new Promise<string>(resolve => (answer = resolve)));
  const { result } = renderHook(() => useLiveFact(fact('slow'), read));
  await show('hidden');
  await show('visible');
  expect(read, 'one read in flight').toHaveBeenCalledTimes(1);
  await act(async () => answer('from before'));
  expect(result.current).toMatchObject({ value: 'from before', isOld: true });
  await pass(0);
  expect(read).toHaveBeenCalledTimes(2);
  await act(async () => answer('now'));
  expect(result.current).toMatchObject({ value: 'now', isOld: false });
});

it('never shows the answer of one repository for another', async () => {
  const answers = new Map<string, (value: string) => void>();
  const drawn: [string, string | undefined][] = [];
  const { result, rerender } = renderHook(
    ({ repository }) => {
      const shown = useLiveFact(fact('branch', 1_000, repository), () => new Promise<string>(resolve => answers.set(repository, resolve)));
      drawn.push([repository, shown.value]);
      return shown;
    },
    { initialProps: { repository: '/a' } },
  );
  await act(async () => answers.get('/a')!('main of a'));
  await pass(1_000);
  rerender({ repository: '/b' });
  expect(result.current.value).toBeUndefined();
  await act(async () => answers.get('/a')!('late from a'));
  expect(result.current.value).toBeUndefined();
  await act(async () => answers.get('/b')!('main of b'));
  expect(result.current.value).toBe('main of b');
  expect(drawn.filter(([repository, value]) => value && !value.endsWith(repository.slice(1)))).toEqual([]);
});

it('reads once for two screens that show the same fact, until both have gone', async () => {
  const read = vi.fn(async () => 'same');
  const one = renderHook(() => useLiveFact(fact('shared'), read));
  const other = renderHook(() => useLiveFact(fact('shared'), read));
  await pass(500);
  expect(read).toHaveBeenCalledTimes(1);
  expect(other.result.current.value).toBe('same');
  one.unmount();
  await pass(1_000);
  expect(read).toHaveBeenCalledTimes(2);
  other.unmount();
  await pass(5_000);
  expect(read).toHaveBeenCalledTimes(2);
});

it('goes on reading after the clock was set back', async () => {
  const read = vi.fn(async () => 'now');
  renderHook(() => useLiveFact(fact('clock'), read));
  await pass(1_500);
  vi.setSystemTime(Date.now() - 24 * 60 * 60_000);
  read.mockClear();
  await pass(5_000);
  expect(read.mock.calls.length).toBeGreaterThanOrEqual(4);
});
