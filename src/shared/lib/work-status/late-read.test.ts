// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { OperationFailure } from '@/shared/contract/failure';
import { replyOf } from '@/shared/lib/atlas-client/call';
import { lateRead } from '@/tests/helpers/late-read';
import { PARTIAL_AGAIN_MS, readUntilInTime } from './late-read';

const settle = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const busy: OperationFailure = { code: 'busy', class: 'not-now', retry: { kind: 'after', afterMs: 250 } };
const refusing = (failure: unknown) => vi.fn(() => replyOf<string>(Promise.reject(failure)));
const heard = () => ({ answered: vi.fn(), late: vi.fn(), failed: vi.fn() });

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
});
afterEach(() => vi.useRealTimers());

it('asks again when the failure says so, whatever its code', async () => {
  const unheardOf: OperationFailure = { code: 'a-code-no-page-knows', class: 'not-now', retry: { kind: 'after', afterMs: 700 } };
  const read = refusing(unheardOf);
  const told = heard();
  readUntilInTime({ read, ...told });
  await settle(699);
  expect(read).toHaveBeenCalledTimes(1);
  read.mockImplementation(() => replyOf(Promise.resolve('here')));
  await settle(1);
  expect(told.answered.mock.calls).toEqual([['here']]);
  expect(told.late).toHaveBeenCalledTimes(1);
  expect(told.failed).not.toHaveBeenCalled();
  await settle(PARTIAL_AGAIN_MS);
  expect(read).toHaveBeenCalledTimes(2);
});

it.each([
  ['never', { code: 'invalid-input', class: 'invalid', retry: { kind: 'never' } }],
  ['only when the person says so', { code: 'git-failed', class: 'outside', retry: { kind: 'ask' } }],
] satisfies [string, OperationFailure][])('tells a failure that comes back %s once, and asks no more', async (_when, failure) => {
  const read = refusing(failure);
  const told = heard();
  readUntilInTime({ read, ...told });
  await settle(PARTIAL_AGAIN_MS * 2);
  expect(told.failed.mock.calls).toEqual([[failure]]);
  expect(read).toHaveBeenCalledTimes(1);
});

it('asks no more after a rejection that is no failure of an operation', async () => {
  for (const broken of ['command work_status_read not found', new Error('ipc closed'), null, { code: 'x' }]) {
    const read = refusing(broken);
    const told = heard();
    readUntilInTime({ read, ...told });
    await settle(PARTIAL_AGAIN_MS);
    expect(told.failed.mock.calls).toEqual([[{ code: 'bridge-broken', class: 'defect', retry: { kind: 'never' } }]]);
    expect(read).toHaveBeenCalledTimes(1);
  }
});

it('tells a failure whose short pauses came to ten seconds, whatever its code', async () => {
  const read = refusing(busy);
  const told = heard();
  readUntilInTime({ read, ...told });
  await settle(9_999);
  expect(told.failed).not.toHaveBeenCalled();
  await settle(251);
  expect(told.failed.mock.calls).toEqual([[busy]]);
  const asked = read.mock.calls.length;
  await settle(PARTIAL_AGAIN_MS);
  expect(read).toHaveBeenCalledTimes(asked);
});

it('counts no time in which it asked nothing', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  const read = refusing(busy);
  const told = heard();
  const withdraw = readUntilInTime({ read, ...told });
  await settle(300);
  visibility.mockReturnValue('hidden');
  await settle(30_000);
  visibility.mockReturnValue('visible');
  await settle(5000);
  expect(told.failed).not.toHaveBeenCalled();
  expect(read.mock.calls.length).toBeGreaterThan(15);
  withdraw();
  visibility.mockRestore();
});

it('goes on for ever with a late read, whose folder may answer yet', async () => {
  const read = refusing(lateRead(1000));
  const told = heard();
  const withdraw = readUntilInTime({ read, ...told });
  await settle(60_000);
  expect(told.failed).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(61);
  withdraw();
  await settle(60_000);
  expect(read).toHaveBeenCalledTimes(61);
});

it('waits its own minute after an answer with a part missing, and hands it on', async () => {
  const read = vi.fn(() => replyOf(Promise.resolve('half')));
  const told = heard();
  const withdraw = readUntilInTime({ read, ...told, isPartial: () => true });
  await settle(PARTIAL_AGAIN_MS - 1);
  expect(told.answered.mock.calls).toEqual([['half']]);
  await settle(1);
  expect(read).toHaveBeenCalledTimes(2);
  withdraw();
});
