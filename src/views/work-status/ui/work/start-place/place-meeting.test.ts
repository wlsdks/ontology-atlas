import { describe, expect, it } from 'vitest';

import type { AtPlace } from '@/shared/contract/work-changes';
import type { WikiChange, WikiPartOutput } from '@/shared/contract/wiki';

import { lastReasonOf, meetingOf, type PlaceRead } from './place-meeting';

const read = (now: Partial<AtPlace> = {}): PlaceRead => ({ kind: 'read', folder: 'src/pay', now: { tasks: [], untold: 0, ...now } });
const fact = (value: PlaceRead | undefined, was: { isOld?: boolean; hasFailed?: boolean } = {}) => ({ value, isOld: false, hasFailed: false, ...was });

describe('meetingOf', () => {
  it('says that nobody is there only by a whole answer of now', () => {
    expect(meetingOf(fact(read()))).toEqual({ is: 'nobody' });
    expect(meetingOf(fact(undefined))).toEqual({ is: 'reading' });
    expect(meetingOf(fact(undefined, { hasFailed: true }))).toEqual({ is: 'failed' });
    expect(meetingOf(fact(read(), { isOld: true }))).toEqual({ is: 'reading' });
    expect(meetingOf(fact(read(), { isOld: true, hasFailed: true }))).toEqual({ is: 'failed' });
    expect(meetingOf(fact(read({ untold: 2 })))).toEqual({ is: 'untold', count: 2 });
    expect(meetingOf(fact({ kind: 'unread', why: 'not-granted' }))).toEqual({ is: 'failed' });
    expect(meetingOf(fact({ kind: 'no-such-place' }))).toEqual({ is: 'noCode' });
  });

  it('keeps the task it met while the next answer is missing, and says that it is old', () => {
    const tasks = [{ task: 'a', files: 9 }, { task: 'b', files: 1 }];
    expect(meetingOf(fact(read({ tasks, untold: 1 }), { isOld: true, hasFailed: true }))).toEqual({ is: 'met', most: tasks[0], others: 1, untold: 1, isOld: true });
  });
});

describe('lastReasonOf', () => {
  const change = (committedAt: string | null, lead: string): WikiChange => ({ commit: 'c', committedAt, title: 'T', lead, paragraphs: [], lines: 1, files: [], moreFiles: 0 });
  const part = (lists: { reasons?: WikiChange[]; repairs?: WikiChange[]; rest?: WikiChange[] }): WikiPartOutput => ({ kind: 'read', lines: 1, filesUnread: 0, reasons: [], repairs: [], rest: [], restCount: 0, isCut: false, ...lists });

  it('takes the newest change that said why, wherever it stands', () => {
    const lists = { reasons: [change('2026-12-01T00:00:00.000Z', 'Most lines.')], repairs: [change('2026-12-28T00:00:00.000Z', 'The till closed early.')], rest: [change('2026-12-29T00:00:00.000Z', ''), change(null, 'Undated.')] };
    expect(lastReasonOf(part(lists))).toEqual({ at: '2026-12-28T00:00:00.000Z', says: 'The till closed early.' });
    expect(lastReasonOf(part({ rest: [change('2026-12-29T00:00:00.000Z', '')] }))).toBeNull();
  });
});
