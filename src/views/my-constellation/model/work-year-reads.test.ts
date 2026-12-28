import { expect, it, vi } from 'vitest';

import type { WorkYear } from '@/shared/contract/agent-harness';

import { createWorkYearReads } from './work-year-reads';

type Read = Parameters<typeof createWorkYearReads>[0];

const year = (lastDate: string) => ({ lastDate }) as WorkYear;
const told = (lastDate: string) => ({ kind: 'ok', value: year(lastDate) }) as const;
const REFUSED = { kind: 'failed', failure: { code: 'vault-unreadable', class: 'outside', retry: { kind: 'ask' } } } as const;

it('starts no second read for a person who leaves and returns while the first goes', async () => {
  let answer = (_: Awaited<ReturnType<Read>>) => {};
  const read = vi.fn<Read>(() => new Promise((resolve) => (answer = resolve)));
  const reads = createWorkYearReads(read, () => 0);
  const first = reads.readUnlessFresh('/a');
  await reads.readUnlessFresh('/a');
  expect(read).toHaveBeenCalledTimes(1);
  answer(told('2026-12-28'));
  await first;
  await reads.readUnlessFresh('/a');
  expect(read).toHaveBeenCalledTimes(1);
  expect(reads.of('/a').year).toEqual(year('2026-12-28'));
});

it('reads a stale year again with the last answer still shown, and keeps it when that read fails', async () => {
  let nowMs = 0;
  const read = vi.fn<Read>().mockResolvedValueOnce(told('2026-12-28')).mockResolvedValueOnce(REFUSED);
  const reads = createWorkYearReads(read, () => nowMs);
  await reads.readUnlessFresh('/a');
  nowMs = 60 * 60_000;
  const again = reads.readUnlessFresh('/a');
  expect(reads.of('/a')).toMatchObject({ year: year('2026-12-28'), isReading: true });
  await again;
  expect(reads.of('/a')).toEqual({ year: year('2026-12-28'), failure: 'vault-unreadable', isReading: false });
});

it('keeps the years of two folders apart', async () => {
  const reads = createWorkYearReads(async (path) => told(path), () => 0);
  await Promise.all([reads.readUnlessFresh('/a'), reads.readUnlessFresh('/b')]);
  expect([reads.of('/a').year, reads.of('/b').year]).toEqual([year('/a'), year('/b')]);
});
