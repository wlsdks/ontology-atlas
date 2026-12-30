import { beforeEach, expect, it, vi } from 'vitest';

import type { BuildOutputRead } from '@/shared/contract/work-status';
import { buildOutputAnswers } from '@/tests/helpers/build-output-answers';

import { clearableOthers, measureOther, type OtherRepository } from './clean-up-others';

const readBuildOutput = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/work-status/tauri-build-output', () => ({ readBuildOutput }));
vi.mock('@/shared/lib/scheduling/delays', () => ({ pollAgain: (run: () => void) => queueMicrotask(run) }));

const GB = 1_000_000_000;
type Offered = Extract<BuildOutputRead, { kind: 'offered' }>;
const idle: Offered = { ...buildOutputAnswers().somethingToClear, figure: null };
const figure = (gb: number, readAt: number) => ({ incrementalBytes: 0, wholeProfileBytes: gb * GB, hasOutput: true, worktrees: null, readAt: new Date(readAt).toISOString() });
let disks: Record<string, Offered>;
let asked: string[];
let onMeasure: (path: string) => void;

beforeEach(() => {
  disks = { '/shop': idle, '/other': idle };
  asked = [];
  onMeasure = (path) => { disks[path] = { ...idle, figure: figure(9, Date.now()) }; };
  readBuildOutput.mockImplementation(async (path: string, reads: string) => {
    const now = disks[path]!;
    if (reads === 'output') {
      asked.push(path);
      onMeasure(path);
    }
    return { kind: 'ok', value: now };
  });
});

it('lets the reading of the repository on the page end before it begins', async () => {
  disks['/shop'] = { ...idle, isMeasuring: true };
  let looks = 0;
  const answer = readBuildOutput.getMockImplementation()!;
  readBuildOutput.mockImplementation(async (path: string, reads: string) => {
    if (path === '/shop' && ++looks === 3) disks['/shop'] = idle;
    if (reads === 'output') expect(looks).toBeGreaterThanOrEqual(3);
    return answer(path, reads);
  });
  await expect(measureOther('/other', '/shop', { isOver: false })).resolves.toMatchObject({ kind: 'measured', cacheBytes: 9 * GB });
});

it('takes no figure of before the press, and asks again where another reading took its place', async () => {
  disks['/other'] = { ...idle, figure: figure(50, Date.now() - 60_000) };
  onMeasure = (path) => { if (asked.length === 2) disks[path] = { ...idle, figure: figure(9, Date.now()) }; };
  await expect(measureOther('/other', '/shop', { isOver: false })).resolves.toMatchObject({ cacheBytes: 9 * GB });
  expect(asked).toEqual(['/other', '/other']);
});

it('measures nothing on another disk', async () => {
  disks['/other'] = { ...idle, diskBytes: idle.diskBytes * 2 };
  await expect(measureOther('/other', '/shop', { isOver: false })).resolves.toEqual({ kind: 'otherDisk' });
  expect(asked).toEqual([]);
});

it('has the press take only what was measured and gives 1 GB', () => {
  const other = (path: string, size: OtherRepository['size']): OtherRepository => ({ path, name: path, shownPath: path, size });
  const rows = clearableOthers([other('/a', { kind: 'measured', cacheBytes: 2 * GB, atMs: 0 }), other('/b', { kind: 'measured', cacheBytes: 0.5 * GB, atMs: 0 }), other('/c', { kind: 'unmeasured' }), other('/d', { kind: 'measuring' }), other('/e', { kind: 'unread' }), other('/f', { kind: 'otherDisk' })]);
  expect(rows.map(({ id }) => id)).toEqual(['/a']);
});
