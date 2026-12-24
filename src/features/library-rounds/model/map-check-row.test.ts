import { describe, expect, it } from 'vitest';

import type { MapCheckCounts, MapCheckRun, MapCheckSchedule } from '@/entities/library-round';

import { selectMapCheckOutcome, selectMapCheckRow } from './map-check-row';
import type { MapCheckRunnerValue } from './rounds-runner-value';

const counts: MapCheckCounts = {
  concepts: 87, compared: 84, notDated: 3, partlyListed: true, hasCode: true, totalFindings: 63, newFindings: 3, foundConcepts: 55, changedConcepts: 51, newConcepts: 2, tooMany: false, isFirst: false, newKnown: true,
};
const run = (overrides: Partial<MapCheckRun> = {}): MapCheckRun => ({
  id: 'm1', roundId: 'nightly', roundName: 'Check the map', trigger: 'clock',
  startedAt: '2026-12-17T03:00:00.000Z', endedAt: '2026-12-17T03:00:02.000Z', end: 'checked', counts,
  branch: 'feat/shop', otherBranch: 'main', detail: null, wallMs: 1, cpuMs: 1, ...overrides,
});
const withCounts = (change: Partial<MapCheckCounts>) => selectMapCheckOutcome(run({ counts: { ...counts, ...change } }));

describe('what a map check run says', () => {
  it('leads with what is new and carries what was not compared', () => {
    expect(selectMapCheckOutcome(run())).toEqual({
      kind: 'somethingNew', compared: 84, newConcepts: 2, newFindings: 3, foundConcepts: 55, totalFindings: 63, newKnown: true, notInReviewCount: 4,
      notes: { notDated: 3, partlyListed: true, noCode: false, tooMany: false, otherBranch: 'main' },
    });
  });

  it('says nothing new, nothing found and too many apart', () => {
    expect(withCounts({ newFindings: 0, newConcepts: 0 })).toMatchObject({ kind: 'nothingNew', foundConcepts: 55 });
    expect(withCounts({ totalFindings: 0, newFindings: 0, hasCode: false })).toMatchObject({ kind: 'nothingFound', notes: { noCode: true } });
    expect(withCounts({ totalFindings: 6_000, newFindings: 0, tooMany: true, foundConcepts: null })).toMatchObject({ kind: 'nothingNew', foundConcepts: null, notes: { tooMany: true } });
  });

  it('says what a first check found without calling it new', () => {
    expect(withCounts({})).toMatchObject({ foundConcepts: 55, notInReviewCount: 4 });
    expect(withCounts({ changedConcepts: null })).toMatchObject({ notInReviewCount: 0 });
    expect(withCounts({ isFirst: true, newKnown: false, newFindings: 0, newConcepts: 0 })).toMatchObject({ kind: 'firstFound', foundConcepts: 55 });
    expect(withCounts({ isFirst: true, totalFindings: 0, newFindings: 0 })).toMatchObject({ kind: 'nothingFound' });
  });

  it('says a folder without a concept holds nothing to recheck', () => {
    expect(withCounts({ concepts: 0, compared: 0, notDated: 0, totalFindings: 0, newFindings: 0 })).toMatchObject({ kind: 'nothingFound', compared: 0 });
  });

  it('names each end that does not count', () => {
    const ended = (end: MapCheckRun['end']) => selectMapCheckOutcome(run({ end, counts: null, detail: 'fatal' }));
    expect((['nothingCompared', 'noGit', 'stopped', 'overTime', 'failedFolder'] as const).map((end) => ended(end))).toEqual(
      [{ kind: 'nothingCompared' }, { kind: 'noGit' }, { kind: 'stopped' }, { kind: 'overTime' }, { kind: 'failedFolder' }]);
    expect(ended('failedGit')).toEqual({ kind: 'failedGit', detail: 'fatal' });
    expect(ended('failedRecord')).toEqual({ kind: 'failedRecord', file: '.ontology-atlas/map-check-result.json' });
    expect(selectMapCheckOutcome(run({ end: 'failedRecord', counts: null, detail: 'written-by-newer-atlas' }))).toMatchObject({ kind: 'failedRecordNewer' });
  });
});

describe('a map check row', () => {
  const schedule: MapCheckSchedule = {
    id: 'nightly', name: 'Check the map', kind: 'mapCheck', cadence: { daily: '03:00', weekdaysOnly: false }, enabled: true,
    createdAt: '2026-12-16T00:00:00.000Z', nextDueAt: '2026-12-18T03:00:00.000Z',
  };
  const runner = (mapCheck: Partial<MapCheckRunnerValue> = {}, rest: { running?: string; notAllowed?: string[] } = {}) => ({
    mapCheck: {
      storeStatus: 'ok' as const, schedules: [schedule], runs: [], waiting: new Set<string>(), unrecorded: new Map(), finishedId: null,
      readFinished: async () => ({ status: 'none' as const }), ...mapCheck,
    },
    running: rest.running ? { roundId: rest.running, roundName: '', startedAt: '2026-12-17T03:00:00.000Z', phase: 'checking' as const } : null,
    notAllowedHere: new Set(rest.notAllowed),
  });
  const nowOf = (...args: Parameters<typeof runner>) => selectMapCheckRow(runner(...args), 'nightly')?.now;

  it('reads scheduled, waiting, working, off on this computer and paused', () => {
    const waiting = new Set(['nightly']);
    expect(nowOf()).toBe('scheduled');
    expect(nowOf({ waiting })).toBe('waiting');
    expect(nowOf({ waiting }, { running: 'nightly' })).toBe('working');
    expect(nowOf({}, { running: 'another' })).toBe('scheduled');
    expect(nowOf({ waiting }, { notAllowed: ['nightly'] })).toBe('offHere');
    expect(nowOf({ schedules: [{ ...schedule, enabled: false }] }, { notAllowed: ['nightly'] })).toBe('paused');
    expect(selectMapCheckRow(runner(), 'gone')).toBeNull();
  });

  it('shows its own newest run, and the one a file refused with that file', () => {
    const older = run({ id: 'old', endedAt: '2026-12-16T03:00:02.000Z' });
    const other = run({ id: 'other', roundId: 'else', endedAt: '2026-12-19T03:00:02.000Z' });
    const row = selectMapCheckRow(runner({ runs: [run(), older, other] }), 'nightly');
    expect(row).toMatchObject({ last: { runId: 'm1', outcome: { kind: 'somethingNew' } }, unrecordedFiles: [] });
    const lost = { run: run({ id: 'lost', endedAt: '2026-12-18T03:00:02.000Z' }), files: ['.ontology-atlas/rounds-ledger.jsonl'] };
    expect(selectMapCheckRow(runner({ runs: [run()], unrecorded: new Map([['nightly', lost]]) }), 'nightly'))
      .toMatchObject({ last: { runId: 'lost' }, unrecordedFiles: lost.files });
  });
});
