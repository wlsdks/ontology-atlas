import { describe, expect, it } from 'vitest';

import { parseSearch, stringifySearch } from '@/shared/lib/navigation/atlas-search';
import { monitorSearch } from '@/shared/lib/navigation/screen-searches';

import { addressOf, addressOnTab, PLAIN_ADDRESS, searchWith } from './monitor-address';

const read = (query: string) => addressOf(monitorSearch(parseSearch(query)));
const written = (query: string, address: Parameters<typeof searchWith>[1]) => stringifySearch(searchWith(parseSearch(query), address));

describe("Monitor's address", () => {
  it('opens Sessions with nothing selected on the plain address', () => {
    expect(read('')).toEqual(PLAIN_ADDRESS);
    expect(written('', PLAIN_ADDRESS)).toBe('');
  });

  it('reads and writes every key Timeline holds', () => {
    const query = '?view=timeline&session=k12&unit=memory&span=5&at=1766400000000';
    expect(read(query)).toEqual({ tab: 'timeline', session: 'k12', task: null, unit: 'memory', span: 5, at: 1_766_400_000_000 });
    expect(written('', read(query))).toBe(query);
  });

  it.each(['?view=sessions', '?view=clock', '?unit=gpu', '?span=60', '?at=soon', '?session=48213', '?session=Sample', '?session=k', '?session=k1x'])(
    'drops %s, which is on none of the lists',
    query => expect(read(query)).toEqual(PLAIN_ADDRESS),
  );

  it('keeps unit, span and moment to Timeline', () => {
    expect(read('?view=worktrees&session=k2&unit=memory&span=5&at=1')).toEqual({ ...PLAIN_ADDRESS, tab: 'worktrees', session: 'k2' });
    expect(written('', { tab: 'worktrees', session: 'k2', task: null, unit: 'memory', span: 15, at: 9 })).toBe('?view=worktrees&session=k2');
  });

  it('names the open task beside no place, and only as it was written', () => {
    expect(read('?session=k2&task=a-1')).toEqual({ ...PLAIN_ADDRESS, session: 'k2', task: 'a-1' });
    expect(read('?view=worktrees&task=a-1').task).toBeNull();
    expect(read('?task=../a').task).toBeNull();
    expect(written('?task=a-1', { ...PLAIN_ADDRESS, session: 'k3', task: 'old' })).toBe('?task=a-1&session=k3');
    expect(written('?task=a-1', { ...PLAIN_ADDRESS, tab: 'worktrees' })).toBe('?view=worktrees');
  });

  it('takes the address of this computer for the tasks its panel stands over', () => {
    expect(read('?view=resources&task=a-1')).toEqual({ ...PLAIN_ADDRESS, task: 'a-1' });
  });

  it('leaves a key of another screen where it is', () => {
    expect(written('?guides=off&view=timeline&at=5', { ...PLAIN_ADDRESS, session: 'k3' })).toBe('?guides=off&session=k3');
  });

  it('carries the session to the next tab, and the moment only when asked', () => {
    const timeline = read('?view=timeline&session=k2&unit=memory&at=7');
    expect(addressOnTab(timeline, 'worktrees')).toEqual({ ...PLAIN_ADDRESS, tab: 'worktrees', session: 'k2' });
    expect(addressOnTab(timeline, 'sessions', { session: null })).toEqual(PLAIN_ADDRESS);
    expect(addressOnTab(PLAIN_ADDRESS, 'timeline', { session: 'k1', at: 9 })).toEqual({ ...PLAIN_ADDRESS, tab: 'timeline', session: 'k1', at: 9 });
  });
});
