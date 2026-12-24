import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type {
  CheckPrepared,
  FixRecord,
  FixStarted,
  FixVerdict,
  WorkaroundFinding,
  WorkaroundPlace,
  WorkaroundProgress,
  WorkaroundReport,
  WorkaroundShape,
  WorkaroundWeek,
} from './tauri-workarounds';

/**
 * Rust serializes its types to this fixture (`workaround-count/tests/contract.rs`); here each object
 * must hold exactly the keys its TypeScript type names. The key lists are typed by the types, so a
 * field renamed on either side fails one of the two tests.
 */
const crate = join(import.meta.dirname, '..', '..', '..', '..', 'src-tauri', 'crates', 'workaround-count');
const contract = JSON.parse(readFileSync(join(crate, 'tests', 'fixtures', 'contract.json'), 'utf8')) as Record<string, unknown>;
const shapeRows = JSON.parse(readFileSync(join(crate, 'shapes.json'), 'utf8')) as { id: string }[];

/** Every key of `T`, optional ones too: the compiler refuses a missing or extra one. */
type Keys<T> = { [K in keyof Required<T>]: true };

const findingKeys: Keys<WorkaroundFinding> = { shape: true, file: true, line: true, text: true, rule: true };
const placeKeys: Keys<WorkaroundPlace> = {
  id: true,
  conceptId: true,
  folder: true,
  count: true,
  countEightWeeksAgo: true,
  rank: true,
  shapes: true,
  files: true,
};
const shapeCountKeys: Keys<WorkaroundPlace['shapes'][number]> = { shape: true, count: true, rule: true, example: true, fixBranch: true };
const fileCountKeys: Keys<WorkaroundPlace['files'][number]> = { file: true, count: true };
const weekKeys: Keys<WorkaroundWeek> = { weekStart: true, commit: true, total: true, byPlace: true };
const reportKeys: Keys<WorkaroundReport> = {
  status: true,
  total: true,
  filesCounted: true,
  unreadable: true,
  offMapTotal: true,
  places: true,
  weeks: true,
  historyStart: true,
  head: true,
};
const fixStartedKeys: Keys<FixStarted> = { fixId: true, branch: true, worktree: true, baseCommit: true, brief: true };
const fixRecordKeys: Keys<FixRecord> = {
  fixId: true,
  branch: true,
  worktree: true,
  placeId: true,
  shape: true,
  state: true,
  verdict: true,
};
const checkPreparedKeys: Keys<CheckPrepared> = {
  fixId: true,
  baseWorktree: true,
  worktree: true,
  checkFiles: true,
  brief: true,
  leftOut: true,
};
const verdictKeys: { [K in FixVerdict['kind']]: Keys<Extract<FixVerdict, { kind: K }>> } = {
  fixed: { kind: true, before: true, after: true, removed: true, check: true },
  nothingRemoved: { kind: true },
  noCheck: { kind: true },
  checkPassesOld: { kind: true, check: true },
  checkFailsNew: { kind: true, check: true },
  newWorkaround: { kind: true, count: true, first: true },
  notRun: { kind: true, reason: true },
  worktreeGone: { kind: true },
};
const progressKeys: { [K in WorkaroundProgress['kind']]: Keys<Extract<WorkaroundProgress, { kind: K }>> } = {
  now: { kind: true, report: true },
  week: { kind: true, index: true, week: true },
};
const shapes: Record<WorkaroundShape, true> = {
  focusLater: true,
  stateLater: true,
  waitLayout: true,
  waitStore: true,
  retryFrames: true,
  swallowed: true,
  emptyCatch: true,
  lintOff: true,
};

type Json = Record<string, unknown>;

/** `value` holds exactly `keys`; an optional key may be left out, as Rust leaves out a `None` it skips. */
function expectShape(value: unknown, keys: Record<string, true>, optional: string[] = []) {
  const found = Object.keys(value as Json).sort();
  const wanted = Object.keys(keys).filter((key) => !optional.includes(key) || found.includes(key)).sort();
  expect(found).toEqual(wanted);
}

function expectFinding(value: unknown) {
  expectShape(value, findingKeys, ['rule']);
  expect(shapes).toHaveProperty((value as WorkaroundFinding).shape);
}

function expectWeek(value: unknown) {
  expectShape(value, weekKeys);
}

describe('the workarounds bridge reads what Rust writes', () => {
  it('a report holds exactly the fields its type names', () => {
    const report = contract.report as WorkaroundReport;
    expectShape(report, reportKeys);
    expect(['ready', 'noRepository', 'noLanguage']).toContain(report.status);
    expect(report.places.length).toBeGreaterThan(1);
    for (const place of report.places) {
      expectShape(place, placeKeys);
      expect(place.id).toMatch(/^(concept|folder):/);
      for (const shape of place.shapes) {
        expectShape(shape, shapeCountKeys, ['rule']);
        expectFinding(shape.example);
      }
      for (const file of place.files) expectShape(file, fileCountKeys);
    }
    expect(report.places.flatMap((place) => place.shapes).some((shape) => shape.example.rule)).toBe(true);
    for (const week of report.weeks) expectWeek(week);
  });

  it('progress, fixes, checks and every verdict hold exactly their fields', () => {
    for (const progress of contract.progress as WorkaroundProgress[]) {
      expectShape(progress, progressKeys[progress.kind]);
      if (progress.kind === 'week') expectWeek(progress.week);
    }
    expectShape(contract.fixStarted, fixStartedKeys);
    expectShape(contract.fixRecord, fixRecordKeys);
    expectShape(contract.checkPrepared, checkPreparedKeys);
    const verdicts = contract.verdicts as FixVerdict[];
    expect(verdicts.map((verdict) => verdict.kind).sort()).toEqual(Object.keys(verdictKeys).sort());
    for (const verdict of verdicts) {
      expectShape(verdict, verdictKeys[verdict.kind]);
      if (verdict.kind === 'fixed') verdict.removed.forEach(expectFinding);
      if (verdict.kind === 'newWorkaround') expectFinding(verdict.first);
    }
  });

  it('names every shape shapes.json counts, and no other', () => {
    expect(shapeRows.map((row) => row.id).sort()).toEqual(Object.keys(shapes).sort());
  });
});
