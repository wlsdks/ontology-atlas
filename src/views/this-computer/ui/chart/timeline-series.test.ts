import { describe, expect, it } from 'vitest';

import { closedAt, EMPTY_LOAD_HISTORY, withLoadSample, type LoadHistory } from '@/shared/lib/work-status/signals/load-history';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';

import { FIXTURE_NOW_MS as NOW, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import { holdersOf, momentAt, momentsIn, movedTo, peaksOf, recordOf, scaleOf, windowOf, type Moment } from './timeline-series';

const S = 1000;
const MIN = 60 * S;
const GB = 1024 ** 3;

const FAILED: LoadRead = { status: 'failed', sessions: {}, mac: null, ports: null, outsidePrograms: null, weights: [] };
/** Cores by session number; the whole computer uses one core more. */
const read = (cores: Record<number, number>, total?: number | null): LoadRead => ({
  status: 'read',
  sessions: Object.fromEntries(Object.entries(cores).map(([number, cpuCores]) => [String(300 + Number(number)), { cpuCores, memoryBytes: 2 * GB, groups: [] }])),
  mac: { cpuCores: total === undefined ? Object.values(cores).reduce((sum, each) => sum + each, 1) : total, coreCount: 18, memoryUsedBytes: 30 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', gpuPercent: null, loadAverage1: null },
  ports: null,
  outsidePrograms: null, weights: [],
});
/** One entry each 5 s, the last at NOW: a sample, or `closed`. */
const history = (...entries: (LoadRead | 'closed')[]): LoadHistory =>
  entries.reduce((held, entry, index) => {
    const atMs = NOW - (entries.length - 1 - index) * 5 * S;
    return entry === 'closed' ? closedAt(held, atMs) : withLoadSample(held, entry, atMs);
  }, EMPTY_LOAD_HISTORY);
const sessions = [sessionOf(1), sessionOf(2)];
const recorded = (held: LoadHistory, only = null as (typeof sessions)[number] | null) => {
  const window = windowOf(held, NOW, null);
  return { ...recordOf(held, sessions, only, 'cpu', window), window };
};
const values = (runs: readonly (readonly Moment[])[]) => runs.map(run => run.map(({ value }) => value));
const moment = (agoS: number, value: number, parts: number[] = []): Moment => ({ atMs: NOW - agoS * S, value, parts });

describe('the record drawn', () => {
  it('splits each moment by session, in their order', () => {
    const { runs, unread } = recorded(history(read({ 1: 2, 2: 3 }), read({ 2: 1 })));
    expect(runs).toEqual([[{ atMs: NOW - 5 * S, value: 6, parts: [2, 3] }, { atMs: NOW, value: 2, parts: [0, 1] }]]);
    expect(unread, 'the rest of the first minute').toEqual([{ fromMs: NOW - 60 * S, toMs: NOW - 5 * S, why: 'before' }]);
  });

  it('breaks the line at a failed sample', () => {
    const { runs, unread } = recorded(history(read({}), read({}), FAILED, read({}), read({})));
    expect(values(runs)).toEqual([[1, 1], [1, 1]]);
    expect(unread.at(-1)).toEqual({ fromMs: NOW - 15 * S, toMs: NOW - 5 * S, why: 'unread' });
  });

  it('breaks it for a hidden stretch, up to the first sample that has a CPU figure again', () => {
    const { runs, unread } = recorded(history(read({}), 'closed', FAILED, read({}, null), read({})));
    expect(values(runs)).toEqual([[1], [1]]);
    expect(unread.at(-1)).toEqual({ fromMs: NOW - 20 * S, toMs: NOW, why: 'closed' });
  });

  it('breaks it where samples are missing without a word, and says nothing of the time after the last', () => {
    const held = withLoadSample(withLoadSample(EMPTY_LOAD_HISTORY, read({}), NOW - 60 * S), read({}), NOW - 20 * S);
    const { runs, unread } = recorded(held);
    expect(runs).toHaveLength(2);
    expect(unread.map(({ why }) => why)).toEqual(['unread', 'unread']);
    expect(unread.at(-1)!.toMs).toBe(NOW);
  });

  it('charts one session only while it ran, never under a pid another program had before', () => {
    const later = sessionOf(1, { startedAtMs: NOW - 5 * S });
    const held = history(read({ 1: 9 }), read({ 1: 2 }), read({ 1: 3 }));
    expect(values(recordOf(held, [later], later, 'cpu', windowOf(held, NOW, null)).runs)).toEqual([[2, 3]]);
  });

  it('enters a full window at its edge, with the one moment before it', () => {
    let held = EMPTY_LOAD_HISTORY;
    for (let ago = 20 * MIN; ago >= 0; ago -= 5 * S) held = withLoadSample(held, read({}), NOW - ago);
    const { runs, unread, window } = recorded(held);
    expect(window.minutes).toBe(15);
    expect(unread).toEqual([]);
    expect(runs[0]![0]!.atMs).toBeLessThanOrEqual(window.fromMs);
    expect(momentsIn({ runs, unread }, window)[0]!.atMs).toBe(window.fromMs);
  });
});

describe('the window', () => {
  const long = (minutes: number) => history(...Array.from({ length: minutes * 12 + 1 }, () => read({})));
  it.each([[1, 5, 1], [4, 5, 4], [5, 15, 5], [9, 15, 9], [20, 15, 15]])('after %d minutes stands at %d and shows the %d recorded', (recordedMin, minutes, shown) => {
    expect(windowOf(long(recordedMin), NOW, null)).toEqual({ fromMs: NOW - shown * MIN, toMs: NOW, minutes, growing: shown < 15 });
  });
  it('begins at the first figure, not at the samples without one, and is never without a length', () => {
    expect(windowOf(history(...Array.from({ length: 20 }, () => FAILED), read({}, null), ...Array.from({ length: 19 }, () => read({}))), NOW, null).fromMs).toBe(NOW - 90 * S);
    expect(windowOf(history(read({})), NOW, null).fromMs, 'its first points stand at the right of a whole minute').toBe(NOW - 60 * S);
  });
  it('is the whole span the person chose, with the time before the record told apart from a gap', () => {
    const held = long(2);
    const window = windowOf(held, NOW, 15);
    expect(window).toEqual({ fromMs: NOW - 15 * MIN, toMs: NOW, minutes: 15, growing: false });
    expect(recordOf(held, [], null, 'cpu', window).unread).toEqual([{ fromMs: NOW - 15 * MIN, toMs: NOW - 2 * MIN, why: 'before' }]);
  });
  it('ends at the newest sample, and at now once none came', () => {
    expect(windowOf(history(read({})), NOW + 4 * S, null).toMs).toBe(NOW);
    expect(windowOf(history(read({})), NOW + 40 * S, null).toMs).toBe(NOW + 40 * S);
  });
});

describe('the scale', () => {
  it.each([
    [0.4, 18, 'cpu', false, { top: 2, ticks: [1, 2] }],
    [0.1, 18, 'cpu', true, { top: 0.5, ticks: [0.25, 0.5] }],
    [7.9, 18, 'cpu', true, { top: 18, ticks: [6, 12, 18] }],
    [16.2, 18, 'cpu', false, { top: 18, ticks: [6, 12, 18] }],
    [6, 10, 'cpu', false, { top: 8, ticks: [4, 8] }],
    [9, 10, 'cpu', false, { top: 10, ticks: [5, 10] }],
    [30, 64, 'memory', false, { top: 32, ticks: [16, 32] }],
    [34.4, 64, 'memory', false, { top: 64, ticks: [32, 64] }],
  ] as const)('of %d of %d in %s, one session %s', (high, capacity, unit, single, scale) => {
    expect(scaleOf(high, capacity, unit, single)).toEqual(scale);
  });
});

describe('peaks', () => {
  const window = { fromMs: NOW - 15 * MIN, toMs: NOW };
  it('keep the high and the climbs of their own, highest first, at most four', () => {
    const line = [moment(800, 5), moment(600, 9), moment(560, 8.9), moment(400, 2), moment(300, 7), moment(150, 6), moment(10, 16)];
    expect(peaksOf(line, window, false).map(({ moment: { value }, high }) => [value, high])).toEqual([[16, true], [9, false], [7, false], [6, false]]);
    expect(peaksOf(line, window, true)).toHaveLength(3);
  });
  it('are only the high while the rest stays low', () => {
    expect(peaksOf([moment(400, 2.4), moment(10, 3)], window, false).map(({ moment: { value } }) => value)).toEqual([3]);
    expect([peaksOf([], window, false), peaksOf([moment(10, 0.04)], window, true)]).toEqual([[], []]);
  });
  it('name both of two sessions at 7.8 and 7.7, the larger first', () => {
    expect(holdersOf(moment(0, 16.2, [7.7, 7.8]), sessions).map(({ session, value }) => [session.number, value])).toEqual([[2, 7.8], [1, 7.7]]);
  });
  it('name nobody when none held a quarter', () => {
    expect(holdersOf(moment(0, 8, [1.9, 1]), sessions)).toEqual([]);
    expect(holdersOf(moment(0, 0, [0, 0]), sessions)).toEqual([]);
  });
});

describe('the crosshair', () => {
  const line = [moment(200, 1), moment(195, 1), moment(130, 1), moment(125, 1), moment(5, 1), moment(0, 1)];
  const from = (agoS: number | null, move: Parameters<typeof movedTo>[2]) => (NOW - movedTo(line, agoS === null ? null : NOW - agoS * S, move)!) / S;
  it('finds the moment read there, and none inside a stretch without one', () => {
    expect(momentAt(line, NOW - 3 * S)!.atMs).toBe(NOW - 5 * S);
    expect(momentAt(line, NOW - 160 * S)).toBeNull();
    expect(momentAt([], NOW)).toBeNull();
  });
  it('moves by one sample or one minute, over a stretch without one, and stays inside', () => {
    expect([from(5, 'back'), from(130, 'back'), from(200, 'back'), from(0, 'on')]).toEqual([125, 195, 200, 0]);
    expect([from(0, 'minuteBack'), from(195, 'minuteOn'), from(5, 'minuteOn'), from(200, 'minuteBack')]).toEqual([125, 130, 0, 200]);
    expect([from(5, 'first'), from(200, 'last'), from(null, 'back')]).toEqual([200, 0, 0]);
    expect(movedTo([], null, 'back')).toBeNull();
  });
});
