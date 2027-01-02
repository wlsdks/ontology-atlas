import { describe, expect, it } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import { cross, onlyOpen, openTask, pairOf, putOn, settled, showTab, type Sides, swap, without } from './side-by-side';
import { NEW_TASK } from './start-boxes';
import { claude, shell } from './work-desk.fixture';

const alone: Sides = { open: 'a', shown: {}, slot: 0, beside: null };
/** `a` at the left with the keyboard, `b` at the right. */
const two = putOn(alone, 'second', { task: 'b', tab: null });
const [a, b] = ['a', 'b'].map((id) => ({ ...startedTask, id, terminals: [{ ...claude, id: `${id}-agent` }, { ...shell, id: `${id}-shell` }] })) as [typeof startedTask, typeof startedTask];
/** What stands at the left and at the right, the one with the keyboard marked. */
const told = (sides: Sides) => {
  const other = pairOf(sides);
  const say = (task: string, tab: string | null) => (tab ? `${task}/${tab}` : task);
  const open = `[${say(sides.open!, sides.shown[sides.open!] ?? null)}]`;
  if (!other) return open;
  const beside = say(other.task, other.tab);
  return other.side === 'first' ? `${beside} ${open}` : `${open} ${beside}`;
};

describe('two in the middle', () => {
  it('leaves the keyboard where it was as one is put beside', () => {
    expect(told(two)).toBe('[a] b');
  });

  it('goes over without moving either, and draws each in the place it had', () => {
    const over = cross(two);
    expect(told(over)).toBe('a [b]');
    expect([two.slot, pairOf(two)!.slot]).toEqual([pairOf(over)!.slot, over.slot]);
    expect(told(cross(over))).toBe('[a] b');
  });

  it('changes places and takes the keyboard along', () => {
    expect(told(swap(two))).toBe('b [a]');
    expect(swap(two).slot).toBe(two.slot);
  });

  it('opens another task on the side with the keyboard and leaves the other', () => {
    expect(told(openTask(two, 'c'))).toBe('[c] b');
    expect(told(openTask(cross(two), 'c'))).toBe('a [c]');
  });

  it('goes over to a task that stands at the other side already', () => {
    expect(told(openTask(two, 'b'))).toBe('a [b]');
  });

  it('puts one on the other side without the keyboard, and swaps what stands opposite', () => {
    expect(told(putOn(two, 'second', { task: 'c', tab: null }))).toBe('[a] c');
    expect(told(putOn(two, 'first', { task: 'c', tab: null }))).toBe('[c] b');
    expect(told(putOn(two, 'second', { task: 'a', tab: null }))).toBe('b [a]');
  });

  it('keeps the side it was asked to, whichever has the keyboard', () => {
    expect(told(onlyOpen(two))).toBe('[a]');
    expect(told(onlyOpen(cross(two)))).toBe('[b]');
  });

  it('comes back behind the page of a new task, and takes the started task in', () => {
    const behind = openTask(two, NEW_TASK);
    expect(pairOf(behind)).toBeNull();
    expect(told(openTask(behind, 'a'))).toBe('[a] b');
    expect(told(openTask(behind, 'b'))).toBe('a [b]');
    expect(told(openTask(openTask(behind, NEW_TASK), 'c'))).toBe('[c] b');
  });
});

describe('two terminals of one task', () => {
  const pair = putOn(alone, 'second', { task: 'a', tab: 'a-shell' });

  it('keeps the tab of each through a step across', () => {
    expect(told(pair)).toBe('[a] a/a-shell');
    expect(told(cross(pair))).toBe('a [a/a-shell]');
    expect(told(cross(cross(pair)))).toBe('[a] a/a-shell');
  });

  it('goes over as the tab opposite is chosen', () => {
    expect(told(showTab(pair, { task: 'a', tab: 'a-shell' }))).toBe('a [a/a-shell]');
  });

  it('keeps the tab of the one that stays as another task takes a side', () => {
    expect(told(openTask(pair, 'b'))).toBe('[b] a/a-shell');
    expect(told(openTask(cross(pair), 'b'))).toBe('a [b]');
  });

  it('comes back behind the page of a new task with the same tabs', () => {
    expect(told(openTask(openTask(pair, NEW_TASK), 'a'))).toBe('[a] a/a-shell');
  });

  it('gives a side up once its tab is gone, and the agent stands at the other', () => {
    const closed = { ...a, terminals: [a.terminals[0]!] };
    expect(told(settled(pair, [closed]))).toBe('[a]');
    expect(told(settled(pair, [a]))).toBe('[a] a/a-shell');
  });
});

describe('a task that goes', () => {
  it('gives its side to the other, in the place that one was drawn', () => {
    const left = without(two, 'a', 'c');
    expect([told(left), left.slot]).toEqual(['[b]', pairOf(two)!.slot]);
    expect(told(without(two, 'b', 'c'))).toBe('[a]');
    expect(told(without(alone, 'a', 'c'))).toBe('[c]');
  });

  it('does so as well where the list tells of it, and opens nothing by itself', () => {
    expect(told(settled(two, [b]))).toBe('[b]');
    expect(told(settled(two, [a]))).toBe('[a]');
    expect(settled(alone, [b]).open).toBeNull();
    expect(settled(two, []).open).toBeNull();
  });

  it('leaves no side empty that waits behind the page of a new task', () => {
    const behind = openTask(two, NEW_TASK);
    expect(settled(behind, [b]).beside).toBeNull();
    expect(settled(behind, [a]).beside).toBeNull();
    expect(settled(behind, [a, b]).beside).not.toBeNull();
  });
});
