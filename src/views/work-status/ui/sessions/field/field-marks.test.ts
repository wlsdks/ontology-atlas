import { describe, expect, it } from 'vitest';

import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';

import { sessionOf } from '../../../model/monitor.fixture';
import { changedIn, lightOf } from './field.fixture';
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
  it('colours a dot by its newest change and draws the newest dot last', () => {
    const marks = marksOf([
      lightOf(4, { uncommitted: [changedIn('a', 50), changedIn('b', 90)] }),
      lightOf(5, { uncommitted: [changedIn('a', 60)] }),
    ], both);
    expect(marks.map(mark => mark.dot)).toEqual([5, 4]);
    expect(colours(marks)).toEqual([[1], [2, 1]]);
  });

  it('lights an uncommitted file grey when its worktree has no session or more than one', () => {
    const changed = (worktreeId: string) => [lightOf(4, { uncommitted: [changedIn(worktreeId, 10)] })];
    expect(colours(marksOf(changed('gone'), both))).toEqual([[null]]);
    expect(colours(marksOf(changed('a'), [...both, session(3, 'a')]))).toEqual([[null]]);
    expect(colours(marksOf(changed('a'), both))).toEqual([[1]]);
  });

  it('rings a file two worktrees changed, and no two files that share a dot', () => {
    const [a, b] = [changedIn('a', 10), changedIn('b', 20)];
    expect(marksOf([lightOf(4, { uncommitted: [a, b] })], both)[0]!.twice).toBe(true);
    expect(marksOf([lightOf(4, { uncommitted: [a] }), lightOf(4, { path: 'other.ts', uncommitted: [b] })], both)[0]!.twice).toBe(false);
  });
});

describe('litFiles', () => {
  it('counts each file once, in however many worktrees it changed and however many share a dot', () => {
    const marks = marksOf([
      lightOf(4, { path: 'a', uncommitted: [changedIn('a', 50)] }),
      lightOf(4, { path: 'b', uncommitted: [changedIn('a', 10), changedIn('b', 20)] }),
    ], both);
    expect(litFiles(marks)).toBe(2);
  });
});

describe('onlyOf', () => {
  it('leaves one session its own part of a shared dot, without the ring', () => {
    const marks = marksOf([
      lightOf(4, { uncommitted: [changedIn('a', 10), changedIn('b', 20)] }),
      lightOf(5, { uncommitted: [changedIn('b', 90)] }),
    ], both);
    const alone = onlyOf(marks, both[0]!.key);
    expect(alone).toMatchObject([{ dot: 4, twice: false }]);
    expect(colours([...alone])).toEqual([[1]]);
  });
});
