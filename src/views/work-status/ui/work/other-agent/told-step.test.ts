import { expect, it } from 'vitest';

import type { ChangedFile } from '@/shared/contract/work-changes';

import type { RowStanding } from '../../../model/talk/row-standing';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { mayWork, toldStepOf } from './told-step';

const file = (kind: ChangedFile['kind'], changedAt: string | null) => ({ path: 'src/login.ts', kind, changedAt }) as ChangedFile;
const changed = (files: ChangedFile[], landed: 'whole' | 'nothing' = 'nothing') => ({ kind: 'read', landed, files }) as unknown as TaskChangesRead;
const CODE = changed([file('code', '2027-01-02T01:00:00Z'), file('code', '2027-01-02T02:00:00Z'), file('code', null)]);
const DONE: RowStanding = { is: 'done', atMs: 1 };
const untold = (at: 'begins' | 'runs' | 'left' | 'leftAtOnce'): RowStanding => ({ is: 'untold', at, drewAtMs: 7 });

it('gives when it last drew and when a file last changed, of one that nothing tells of', () => {
  expect(toldStepOf(untold('runs'), CODE)).toEqual({ is: 'unknown', drewAtMs: 7, changedAtMs: Date.parse('2027-01-02T02:00:00Z') });
  expect(toldStepOf(untold('left'), null)).toEqual({ is: 'left', drewAtMs: 7, changedAtMs: null });
  expect(toldStepOf(untold('begins'), CODE)).toBeNull();
});

it('asks for the checks only once it is done, and only of code that is not in the base branch yet', () => {
  expect(toldStepOf(DONE, CODE)).toEqual({ is: 'checks' });
  expect(toldStepOf({ is: 'works' }, CODE)).toBeNull();
  expect(toldStepOf(DONE, changed([file('docs', null)]))).toBeNull();
  expect(toldStepOf(DONE, changed([file('code', null)], 'whole'))).toBeNull();
});

it('takes one that nobody can tell of for one that may be at work, until its program closed', () => {
  expect([untold('runs'), untold('left'), DONE].map(mayWork)).toEqual([true, false, false]);
});
