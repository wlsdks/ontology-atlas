import { describe, expect, it } from 'vitest';

import { FIND_LIST_CLOSED, findListAfterQuery, findListKey } from './find-list';

describe("Find's list keyboard", () => {
  const open = (active: number) => ({ open: true, active });

  it('moves down and up through the rows and wraps at either end', () => {
    expect(findListKey(open(0), 'ArrowDown', 3).state).toEqual(open(1));
    expect(findListKey(open(2), 'ArrowDown', 3).state).toEqual(open(0));
    expect(findListKey(open(0), 'ArrowUp', 3).state).toEqual(open(2));
    // From a closed list, down opens on the first row and up on the last.
    expect(findListKey(FIND_LIST_CLOSED, 'ArrowDown', 3).state).toEqual(open(0));
    expect(findListKey(FIND_LIST_CLOSED, 'ArrowUp', 3).state).toEqual(open(2));
    // No rows: the arrows are the field's own.
    expect(findListKey(open(-1), 'ArrowDown', 0).handled).toBe(false);
  });

  it('chooses the active row on Enter, the first when none is active, and nothing from a closed list', () => {
    expect(findListKey(open(2), 'Enter', 3)).toMatchObject({ action: 'choose', state: open(2), handled: true });
    expect(findListKey(open(-1), 'Enter', 3)).toMatchObject({ action: 'choose', state: open(0) });
    expect(findListKey(FIND_LIST_CLOSED, 'Enter', 3)).toMatchObject({ action: 'none', handled: false });
    expect(findListKey(open(-1), 'Enter', 0)).toMatchObject({ action: 'none', handled: false });
  });

  it('closes on Escape and hands the focus back, open or not', () => {
    expect(findListKey(open(1), 'Escape', 3)).toEqual({ state: FIND_LIST_CLOSED, action: 'close', handled: true });
    expect(findListKey(FIND_LIST_CLOSED, 'Escape', 0).action).toBe('close');
    expect(findListKey(open(1), 'a', 3)).toMatchObject({ action: 'none', handled: false, state: open(1) });
  });

  it('opens on the first row after a query with rows, and closes for an empty one', () => {
    expect(findListAfterQuery('cla', 4)).toEqual(open(0));
    expect(findListAfterQuery('zzz', 0)).toEqual(open(-1));
    expect(findListAfterQuery('  ', 4)).toEqual(FIND_LIST_CLOSED);
  });
});
