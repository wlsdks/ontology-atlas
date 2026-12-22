import { describe, expect, it } from 'vitest';

import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';

import { sessionOf } from '../../../model/monitor.fixture';
import { lightOf, openedBy } from './field.fixture';
import { lightAlike, litFiles, marksOf, onlyOf, ownersOf } from './field-marks';

const session = (number: number, worktreeId: string, patch: Partial<RunningAgent> = {}) => sessionOf(number, { pid: 100 + number, worktreeId, ...patch });
const both = [session(1, 'a'), session(2, 'b')];
const colours = (marks: ReturnType<typeof marksOf>) => marks.map(({ parts }) => parts.map(part => part.session?.number ?? null));

describe('ownersOf', () => {
  it('gives a worktree to its one session, to none when two share it, and to one at work before one that ended', () => {
    const ended = { ...session(3, 'a'), endedAtMs: 5 };
    expect(ownersOf([...both, ended]).get('a')?.number).toBe(1);
    expect(ownersOf([...both, session(3, 'a')]).get('a')).toBeNull();
    expect(ownersOf([ended]).get('a')?.number).toBe(3);
  });
});

describe('lightAlike', () => {
  it('is false only when who works where, or in which colour, changed', () => {
    const read = (patch: Partial<RunningAgent>) => [session(1, 'a', patch), session(2, 'b')];
    expect(lightAlike(both, read({ state: 'quiet' }))).toBe(true);
    expect(lightAlike(both, read({ worktreeId: 'c' }))).toBe(false);
    expect(lightAlike(both, read({ pid: 9 }))).toBe(false);
    expect(lightAlike(both, [{ ...both[0]!, name: 'renamed' }, both[1]!])).toBe(false);
    expect(lightAlike(both, [both[0]!, { ...both[1]!, endedAtMs: 5 }])).toBe(false);
    expect(lightAlike(both, both.slice(0, 1))).toBe(false);
  });
});

describe('marksOf', () => {
  it('lights nothing for a program no session row stands for', () => {
    expect(marksOf([lightOf(4, { hands: [openedBy(999, 10)] })], both, true)).toEqual([]);
  });

  it('keeps the lights of a session whose program ended', () => {
    const atWork = session(1, 'a');
    const ended = { ...atWork, agent: { ...atWork.agent, pid: null }, endedAtMs: 60 };
    expect(colours(marksOf([lightOf(4, { hands: [openedBy(101, 50)] })], [ended], true))).toEqual([[1]]);
  });

  it('colours a dot by its newest act and draws the newest dot last', () => {
    const marks = marksOf([
      lightOf(4, { hands: [openedBy(101, 50), openedBy(102, 90)] }),
      lightOf(5, { hands: [openedBy(101, 60)] }),
    ], both, true);
    expect(marks.map(mark => mark.dot)).toEqual([5, 4]);
    expect(colours(marks)).toEqual([[1], [2, 1]]);
  });

  it('lights an uncommitted file grey when its worktree has no session or more than one', () => {
    const changed = (worktreeId: string) => [lightOf(4, { uncommitted: [{ worktreeId, changedAtMs: 10 }] })];
    expect(colours(marksOf(changed('gone'), both, true))).toEqual([[null]]);
    expect(colours(marksOf(changed('a'), [...both, session(3, 'a')], true))).toEqual([[null]]);
    expect(colours(marksOf(changed('a'), both, true))).toEqual([[1]]);
  });

  it('keeps only uncommitted files, without their readers, while steps are not read', () => {
    const marks = marksOf([
      lightOf(4, { hands: [openedBy(101, 50)] }),
      lightOf(5, { hands: [openedBy(102, 90)], uncommitted: [{ worktreeId: 'a', changedAtMs: 10 }] }),
    ], both, false);
    expect(marks.map(mark => mark.dot)).toEqual([5]);
    expect(colours(marks)).toEqual([[1]]);
  });

  it('rings a file two worktrees changed, and no two files that share a dot', () => {
    const [a, b] = [{ worktreeId: 'a', changedAtMs: 10 }, { worktreeId: 'b', changedAtMs: 20 }];
    expect(marksOf([lightOf(4, { uncommitted: [a, b] })], both, true)[0]!.twice).toBe(true);
    expect(marksOf([lightOf(4, { uncommitted: [a] }), lightOf(4, { path: 'other.ts', uncommitted: [b] })], both, true)[0]!.twice).toBe(false);
  });
});

describe('litFiles', () => {
  it('counts each file once, whoever opened it, and none that lights nothing', () => {
    const marks = marksOf([
      lightOf(4, { path: 'a', hands: [openedBy(101, 50), openedBy(102, 90)] }),
      lightOf(4, { path: 'b', hands: [openedBy(101, 50)], uncommitted: [{ worktreeId: 'a', changedAtMs: 10 }, { worktreeId: 'b', changedAtMs: 20 }] }),
      lightOf(5, { path: 'c', hands: [openedBy(999, 50)] }),
    ], both, true);
    expect(litFiles(marks)).toEqual({ read: 1, changed: 1 });
  });
});

describe('onlyOf', () => {
  it('leaves one session its own part of a shared dot, without the ring', () => {
    const marks = marksOf([
      lightOf(4, { uncommitted: [{ worktreeId: 'a', changedAtMs: 10 }, { worktreeId: 'b', changedAtMs: 20 }] }),
      lightOf(5, { hands: [openedBy(102, 90)] }),
    ], both, true);
    const alone = onlyOf(marks, both[0]!.key);
    expect(alone).toMatchObject([{ dot: 4, twice: false, parts: [{ uncommitted: true }] }]);
    expect(colours([...alone])).toEqual([[1]]);
  });
});
