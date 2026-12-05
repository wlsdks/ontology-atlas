import { describe, expect, it } from 'vitest';

import { FIND_LIST_CLOSED, findListAfterQuery, findListMove } from './find-list';

describe("Find's list keyboard", () => {
  const open = (active: number) => ({ open: true, active });

  it('moves down and up through the rows and wraps at either end', () => {
    expect(findListMove(open(0), 'down', 3).state).toEqual(open(1));
    expect(findListMove(open(2), 'down', 3).state).toEqual(open(0));
    expect(findListMove(open(0), 'up', 3).state).toEqual(open(2));
    // From a closed list, down opens on the first row and up on the last.
    expect(findListMove(FIND_LIST_CLOSED, 'down', 3).state).toEqual(open(0));
    expect(findListMove(FIND_LIST_CLOSED, 'up', 3).state).toEqual(open(2));
    // No rows: the arrows are the field's own.
    expect(findListMove(open(-1), 'down', 0).handled).toBe(false);
  });

  it('chooses the active row, the first when none is active, and nothing from a closed list', () => {
    expect(findListMove(open(2), 'choose', 3)).toMatchObject({ action: 'choose', state: open(2), handled: true });
    expect(findListMove(open(-1), 'choose', 3)).toMatchObject({ action: 'choose', state: open(0) });
    expect(findListMove(FIND_LIST_CLOSED, 'choose', 3)).toMatchObject({ action: 'none', handled: false });
    expect(findListMove(open(-1), 'choose', 0)).toMatchObject({ action: 'none', handled: false });
  });

  it('closes and hands the focus back, open or not', () => {
    expect(findListMove(open(1), 'close', 3)).toEqual({ state: FIND_LIST_CLOSED, action: 'close', handled: true });
    expect(findListMove(FIND_LIST_CLOSED, 'close', 0).action).toBe('close');
  });

  it('opens on the first row after a query with rows, and closes for an empty one', () => {
    expect(findListAfterQuery('cla', 4)).toEqual(open(0));
    expect(findListAfterQuery('zzz', 0)).toEqual(open(-1));
    expect(findListAfterQuery('  ', 4)).toEqual(FIND_LIST_CLOSED);
  });
});
