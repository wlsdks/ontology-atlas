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

  it.each(['?view=sessions', '?view=clock', '?session=48213', '?session=Sample', '?session=k', '?session=k1x'])(
    'drops %s, which is on none of the lists',
    query => expect(read(query)).toEqual(PLAIN_ADDRESS),
  );

  it('names the open task beside no place, and only as it was written', () => {
    expect(read('?session=k2&task=a-1')).toEqual({ ...PLAIN_ADDRESS, session: 'k2', task: 'a-1' });
    expect(read('?view=worktrees&task=a-1').task).toBeNull();
    expect(read('?task=../a').task).toBeNull();
    expect(written('?task=a-1', { ...PLAIN_ADDRESS, session: 'k3', task: 'old' })).toBe('?task=a-1&session=k3');
    expect(written('?task=a-1', { ...PLAIN_ADDRESS, tab: 'worktrees' })).toBe('?view=worktrees');
  });

  it('has a place for what happened while Atlas was closed', () => {
    expect(read('?view=while-closed&task=a-1')).toEqual({ ...PLAIN_ADDRESS, tab: 'while-closed' });
    expect(written('?view=while-closed', PLAIN_ADDRESS)).toBe('');
  });

  it('takes the address of this computer for the tasks its panel stands over', () => {
    expect(read('?view=resources&task=a-1')).toEqual({ ...PLAIN_ADDRESS, task: 'a-1' });
  });

  it('leaves a key of another screen where it is', () => {
    expect(written('?guides=off&view=worktrees', { ...PLAIN_ADDRESS, session: 'k3' })).toBe('?guides=off&session=k3');
  });

  it('carries the session to the next tab, or the one that was asked for', () => {
    const worktrees = read('?view=worktrees&session=k2');
    expect(addressOnTab(worktrees, 'sessions')).toEqual({ ...PLAIN_ADDRESS, session: 'k2' });
    expect(addressOnTab(worktrees, 'sessions', { session: null })).toEqual(PLAIN_ADDRESS);
  });
});
