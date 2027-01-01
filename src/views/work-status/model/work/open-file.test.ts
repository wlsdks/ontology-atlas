import { describe, expect, it } from 'vitest';

import { isApplePlatform } from '@/shared/lib/keyboard/command-key';
import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';

import { fileAfter, fileKeyAct, keyboardAfterClosing, neighbourOf, nextToRead, readingOf, rests, type Look, type TaskFile } from './open-file';

const finished = (endedAtMs: number | null): Pick<RunningAgent, 'state' | 'line'> => ({ state: 'finished', line: { kind: 'finished', endedAtMs, files: null, sinceMs: null } });
const atRest: Look = { keyboard: 'terminal', doesRest: true, isTypingInSight: true };
const open: TaskFile = { path: 'src/a.ts', isOpen: true };
const closed: TaskFile = { path: 'src/a.ts', isOpen: false };

describe('an agent that can ask nothing', () => {
  it('rests from the end of an answer that came after the last Enter', () => {
    expect(rests(finished(2000), undefined)).toBe(true);
    expect(rests(finished(2000), 1999)).toBe(true);
    expect(rests({ ...finished(2000), state: 'idle' }, 1000)).toBe(true);
  });

  it.each<[string, Pick<RunningAgent, 'state' | 'line'> | null, number | undefined]>([
    ['nobody has read', null, undefined],
    ['is told of as it was before the last Enter', finished(2000), 2001],
    ['ended in the very millisecond of the Enter', finished(2000), 2000],
    ['ended at no known time', finished(null), undefined],
    ...(['asks', 'waitingApproval', 'waitingAnswer', 'failed', 'quiet', 'endedWithWork', 'working'] as const).map((state): [string, Pick<RunningAgent, 'state' | 'line'>, undefined] => [`is ${state}`, { ...finished(2000), state }, undefined]),
    ['says finished on a line of another kind', { state: 'finished', line: { kind: 'noStep', sinceMs: 1 } }, undefined],
  ])('does not rest where it %s', (_, agent, enterAtMs) => expect(rests(agent, enterAtMs)).toBe(false));
});

describe('the rule of the open file', () => {
  it('opens at a press, also of the row it was last read from', () => {
    expect(fileAfter(null, { is: 'press', path: 'src/a.ts' })).toEqual(open);
    expect(fileAfter(closed, { is: 'press', path: 'src/a.ts' })).toEqual(open);
  });

  it.each([true, false])('stays while the keyboard is in it or in no terminal of the agent (rests: %s)', (doesRest) => {
    for (const keyboard of ['file', 'elsewhere'] as const) expect(fileAfter(open, { is: 'look', keyboard, doesRest, isTypingInSight: false })).toBe(open);
  });

  it('stays under the keyboard in the terminal only while the agent rests and what is typed shows', () => {
    expect(fileAfter(open, { is: 'look', ...atRest })).toBe(open);
    expect(fileAfter(open, { is: 'look', ...atRest, doesRest: false })).toEqual(closed);
    expect(fileAfter(open, { is: 'look', ...atRest, isTypingInSight: false })).toEqual(closed);
  });

  it('closes at Enter, however the agent was last seen, and keeps which file it was', () => {
    expect(fileAfter(open, { is: 'enter' })).toEqual(closed);
    expect(fileAfter(open, { is: 'look', ...atRest, doesRest: rests(finished(2000), 3000) })).toEqual(closed);
  });

  it('never opens by itself once it closed', () => {
    for (const keyboard of ['file', 'terminal', 'elsewhere'] as const) expect(fileAfter(closed, { is: 'look', ...atRest, keyboard })).toBe(closed);
  });

  it('gives the keyboard to the terminal only where a second Escape can cancel no question', () => {
    expect(fileAfter(open, { is: 'close' })).toEqual(closed);
    expect(keyboardAfterClosing(true)).toBe('terminal');
    expect(keyboardAfterClosing(false)).toBe('row');
  });
});

const key = (name: string, patch: Partial<KeyboardEvent> = {}) => fileKeyAct({ key: name, repeat: false, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...patch });

it('acts on Escape once, on the arrows, and on what writes, deletes and sends a note', () => {
  expect([key('Escape'), key('ArrowLeft'), key('ArrowRight'), key('ArrowRight', { repeat: true })]).toEqual(['close', 'before', 'after', 'after']);
  expect(key('Escape', { repeat: true })).toBeNull();
  for (const held of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const) expect(key('ArrowLeft', { [held]: true })).toBeNull();
  expect([key('ArrowUp'), key('ArrowDown', { repeat: true }), key('ArrowDown', { shiftKey: true })]).toEqual(['up', 'down', 'reach-down']);
  expect([key('Enter'), key('Backspace'), key('Enter', { [isApplePlatform() ? 'metaKey' : 'ctrlKey']: true })]).toEqual(['write', 'remove', 'send']);
  for (const once of [{ repeat: true }, { shiftKey: true }, { altKey: true, ctrlKey: true }]) expect(key('Enter', once)).toBeNull();
  for (const other of [' ', 'Tab', 'Home', 'PageDown']) expect(key(other)).toBeNull();
});

it('goes to the file before or after, stops at the ends, and goes on from the place of one that left', () => {
  const paths = ['a', 'b', 'c'];
  expect([neighbourOf(paths, 'b', 1, 'before'), neighbourOf(paths, 'b', 1, 'after')]).toEqual(['a', 'c']);
  expect([neighbourOf(paths, 'a', 0, 'before'), neighbourOf(paths, 'c', 2, 'after')]).toEqual([null, null]);
  expect([neighbourOf(paths, 'gone', 1, 'before'), neighbourOf(paths, 'gone', 1, 'after')]).toEqual(['a', 'b']);
});

it('takes the changes of a task as read once a file was opened after its agent last came to rest', () => {
  const at = (openedAtMs: number | null, turnEndedAtMs: number | null, isOpen = false) => readingOf({ isOpen, openedAtMs, turnEndedAtMs });
  expect([at(null, 100), at(90, 100), at(110, 100), at(null, null), at(90, null)]).toEqual(['unread', 'unread', 'read', 'unread', 'read']);
  expect(at(90, 100, true)).toBe('open');
});

it('goes on with the file last read, and with the first once that one is no longer changed', () => {
  expect(nextToRead(['a', 'b'], 'b')).toBe('b');
  expect([nextToRead(['a', 'b'], null), nextToRead(['a', 'b'], 'gone')]).toEqual(['a', 'a']);
  expect(nextToRead([], 'b')).toBeNull();
});
