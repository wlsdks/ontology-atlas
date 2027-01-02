import { describe, expect, it } from 'vitest';

import { closedAt, EMPTY_LOAD_HISTORY, withLoadSample, type LoadHistory } from '@/shared/lib/work-status/signals/load-history';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';

import { FIXTURE_NOW_MS as NOW, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import { highOf, momentAt, momentsIn, movedTo, recordOf, windowOf, type Moment } from './record';

const S = 1000;
const MIN = 60 * S;
const GB = 1024 ** 3;

const FAILED: LoadRead = { status: 'failed', sessions: {}, mac: null, ports: null, outsidePrograms: null, weights: [] };
/** Cores by session number; the whole computer uses one core more. */
const read = (cores: Record<number, number>, total?: number | null): LoadRead => ({
  status: 'read',
  sessions: Object.fromEntries(Object.entries(cores).map(([number, cpuCores]) => [String(300 + Number(number)), { cpuCores, memoryBytes: 2 * GB, commands: [], groups: [] }])),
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
const recorded = (held: LoadHistory) => {
  const window = windowOf(held, NOW, 15);
  return { ...recordOf(held, sessions, 'cpu', window), window };
};
const values = (runs: readonly (readonly Moment[])[]) => runs.map(run => run.map(({ value }) => value));
const moment = (agoS: number, value: number, parts: number[] = []): Moment => ({ atMs: NOW - agoS * S, value, parts });

describe('the record drawn', () => {
  it('splits each moment by session, in their order', () => {
    const { runs, unread } = recorded(history(read({ 1: 2, 2: 3 }), read({ 2: 1 })));
    expect(runs).toEqual([[{ atMs: NOW - 5 * S, value: 6, parts: [2, 3] }, { atMs: NOW, value: 2, parts: [0, 1] }]]);
    expect(unread, 'the time before the record').toEqual([{ fromMs: NOW - 15 * MIN, toMs: NOW - 5 * S, why: 'before' }]);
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
    expect(unread.map(({ why }) => why)).toEqual(['before', 'unread', 'unread']);
    expect(unread.at(-1)!.toMs).toBe(NOW);
  });

  it('gives a session its part only while it ran, never under a pid another program had before', () => {
    const later = sessionOf(1, { startedAtMs: NOW - 5 * S });
    const held = history(read({ 1: 9 }), read({ 1: 2 }), read({ 1: 3 }));
    expect(recordOf(held, [later], 'cpu', windowOf(held, NOW, 15)).runs[0]!.map(({ parts }) => parts)).toEqual([[0], [2], [3]]);
  });

  it('enters a full window at its edge, with the one moment before it', () => {
    let held = EMPTY_LOAD_HISTORY;
    for (let ago = 20 * MIN; ago >= 0; ago -= 5 * S) held = withLoadSample(held, read({}), NOW - ago);
    const { runs, unread, window } = recorded(held);
    expect(unread).toEqual([]);
    expect(runs[0]![0]!.atMs).toBeLessThanOrEqual(window.fromMs);
    expect(momentsIn({ runs, unread }, window)[0]!.atMs).toBe(window.fromMs);
  });
});

describe('the window', () => {
  it('is the whole span, with the time before the record told apart from a gap', () => {
    const held = history(...Array.from({ length: 25 }, () => read({})));
    const window = windowOf(held, NOW, 15);
    expect(window).toEqual({ fromMs: NOW - 15 * MIN, toMs: NOW });
    expect(recordOf(held, [], 'cpu', window).unread).toEqual([{ fromMs: NOW - 15 * MIN, toMs: NOW - 2 * MIN, why: 'before' }]);
  });
  it('ends at the newest sample, and at now once none came', () => {
    expect(windowOf(history(read({})), NOW + 4 * S, 5).toMs).toBe(NOW);
    expect(windowOf(history(read({})), NOW + 40 * S, 5).toMs).toBe(NOW + 40 * S);
  });
});

describe('the high', () => {
  const line = [5, 6, 9, 9, 7, 2];
  const at = (parts: (value: number) => number[]) => highOf(line.map((value, index) => moment(30 - index * 5, value, parts(value))), sessions, 'cpu');
  it('is the newest of equal ones, with the session that held most then', () => {
    const high = at((value) => [1, value / 2])!;
    expect([high.moment.atMs, high.moment.value, high.holder?.number]).toEqual([NOW - 15 * S, 9, 2]);
  });
  it('names no session that held next to nothing, and is none of a few moments', () => {
    expect(at(() => [0.2, 0.1])!.holder).toBeNull();
    expect(highOf([moment(0, 9, [9, 0])], sessions, 'cpu')).toBeNull();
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
