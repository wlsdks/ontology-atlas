import { beforeEach, expect, it, vi } from 'vitest';

import type { WorkYear } from '@/shared/contract/agent-harness';

import { createWorkYearReads } from './work-year-reads';

type Read = Parameters<typeof createWorkYearReads>[0];

const MINUTE = 60_000;
const FRIDAY = '2026-12-25';
const MONDAY = '2026-12-28';
const year = (lastDate: string, gaps: Partial<Pick<WorkYear, 'commitGaps' | 'sessionGaps'>> = {}) => ({ lastDate, commitGaps: [], sessionGaps: [], ...gaps }) as unknown as WorkYear;
const told = (value: WorkYear) => ({ kind: 'ok', value }) as const;
const REFUSED = { kind: 'failed', failure: { code: 'vault-unreadable', class: 'outside', retry: { kind: 'ask' } } } as const;
const TOO_SLOW = year(MONDAY, { commitGaps: ['too-slow'] });

let nowMs = 0;
let today = MONDAY;
const read = vi.fn<Read>();
const readSoFar = vi.fn<Parameters<typeof createWorkYearReads>[1]>();
const opened = () => createWorkYearReads(read, readSoFar, () => nowMs, () => today);

beforeEach(() => {
  nowMs = 0;
  today = MONDAY;
  read.mockReset();
  readSoFar.mockReset().mockResolvedValue({ kind: 'ok', value: null });
});

it('starts no second read for a person who leaves and returns while the first goes', async () => {
  let answer = (_: Awaited<ReturnType<Read>>) => {};
  read.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const reads = opened();
  const first = reads.readOnOpening('/a');
  await reads.readOnOpening('/a');
  await reads.readOnReturn('/a');
  answer(told(year(MONDAY)));
  await first;
  nowMs = 9 * MINUTE;
  await reads.readOnOpening('/a');
  expect(read).toHaveBeenCalledTimes(1);
  expect(reads.of('/a')).toEqual({ year: year(MONDAY), failure: null, isReading: false, soFar: null });
});

it.each([
  ['refused', REFUSED, 'vault-unreadable'],
  ['broke off', told(TOO_SLOW), 'partial'],
] as const)('keeps the fuller year, still shown meanwhile, when a later read was %s', async (_, reply, failure) => {
  read.mockResolvedValueOnce(told(year(MONDAY))).mockResolvedValueOnce(reply);
  const reads = opened();
  await reads.readOnOpening('/a');
  nowMs = 11 * MINUTE;
  const again = reads.readOnOpening('/a');
  expect(reads.of('/a')).toMatchObject({ year: year(MONDAY), isReading: true });
  await again;
  expect(reads.of('/a')).toEqual({ year: year(MONDAY), failure, isReading: false, soFar: null });
});

it('replaces a broken-off year with a later one that broke off no worse', async () => {
  const later = year(MONDAY, { commitGaps: ['too-slow'], sessionGaps: ['never-checked'] });
  read.mockResolvedValueOnce(told(TOO_SLOW)).mockResolvedValueOnce(told(later));
  const reads = opened();
  await reads.readOnOpening('/a');
  await reads.readAgain('/a');
  expect(reads.of('/a')).toEqual({ year: later, failure: null, isReading: false, soFar: null });
});

it.each([
  ['never-checked', told(year(MONDAY, { sessionGaps: ['never-checked'] }))],
  ['too-slow', told(TOO_SLOW)],
  ['refused', REFUSED],
])('reads once for twenty returns of the window in a minute when the answer was %s, and again on an opening after it', async (_, reply) => {
  read.mockResolvedValue(reply);
  const reads = opened();
  await reads.readOnOpening('/a');
  for (let turn = 0; turn < 20; turn += 1) {
    nowMs += 2_900;
    await reads.readOnReturn('/a');
    await reads.readOnOpening('/a');
  }
  expect(read).toHaveBeenCalledTimes(1);
  nowMs = 2 * MINUTE;
  await reads.readOnReturn('/a');
  expect(read).toHaveBeenCalledTimes(1);
  await reads.readOnOpening('/a');
  expect(read).toHaveBeenCalledTimes(2);
});

it('asks anew on each visit and each return while Git has no name, and rests once it has one', async () => {
  const nameless = told(year(MONDAY, { commitGaps: ['no-person'] }));
  read.mockResolvedValueOnce(nameless).mockResolvedValueOnce(nameless).mockResolvedValue(told(year(MONDAY)));
  const reads = opened();
  await reads.readOnOpening('/a');
  nowMs += 1_000;
  await reads.readOnReturn('/a');
  expect(read).toHaveBeenCalledTimes(2);
  nowMs += 1_000;
  await reads.readOnOpening('/a');
  expect(reads.of('/a').year).toEqual(year(MONDAY));
  nowMs += 1_000;
  await reads.readOnOpening('/a');
  await reads.readOnReturn('/a');
  expect(read).toHaveBeenCalledTimes(3);
});

it('reads on the first return of a new day, once though that read is refused, and after a clock set back', async () => {
  today = FRIDAY;
  read.mockResolvedValueOnce(told(year(FRIDAY))).mockResolvedValue(REFUSED);
  const reads = opened();
  await reads.readOnOpening('/a');
  today = MONDAY;
  nowMs = MINUTE;
  await reads.readOnReturn('/a');
  await reads.readOnReturn('/a');
  expect(read).toHaveBeenCalledTimes(2);
  nowMs = -60 * MINUTE;
  await reads.readOnReturn('/a');
  expect(read).toHaveBeenCalledTimes(3);
});

it('keeps the years of two folders apart', async () => {
  read.mockImplementation(async (path) => told(year(path)));
  const reads = opened();
  await Promise.all([reads.readOnOpening('/a'), reads.readOnOpening('/b')]);
  expect([reads.of('/a').year, reads.of('/b').year]).toEqual([year('/a'), year('/b')]);
});

it('shows the days a first read has met, asks no more once all are known, and lets them go with the year', async () => {
  vi.useFakeTimers();
  let answer = (_: Awaited<ReturnType<Read>>) => {};
  read.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const some = { lastDate: MONDAY, days: [], areAllKnown: false };
  const all = { ...some, areAllKnown: true };
  readSoFar.mockResolvedValueOnce({ kind: 'ok', value: null }).mockResolvedValueOnce({ kind: 'ok', value: some }).mockResolvedValue({ kind: 'ok', value: all });
  const reads = opened();
  const met: unknown[] = [];
  reads.subscribe(() => met.push(reads.of('/a').soFar));
  const first = reads.readOnOpening('/a');
  await vi.advanceTimersByTimeAsync(2_000);
  expect(met).toEqual([null, some, all]);
  expect(readSoFar).toHaveBeenCalledTimes(3);
  answer(told(year(MONDAY)));
  await first;
  expect(reads.of('/a').soFar).toBeNull();
  vi.useRealTimers();
});

it('asks for no day while an older year stands', async () => {
  vi.useFakeTimers();
  read.mockResolvedValueOnce(told(year(MONDAY)));
  const reads = opened();
  await reads.readOnOpening('/a');
  read.mockImplementation(() => new Promise(() => {}));
  nowMs = 11 * MINUTE;
  void reads.readOnOpening('/a');
  await vi.advanceTimersByTimeAsync(2_000);
  expect(readSoFar).not.toHaveBeenCalled();
  vi.useRealTimers();
});
