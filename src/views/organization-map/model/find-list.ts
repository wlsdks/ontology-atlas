/**
 * The keyboard of Find's list (`docs/specs/2026-12-05-organization-map-questions.md`, "Find"): the
 * arrows move through the rows and wrap, Enter chooses the active row (the first when none is
 * active), Escape closes the list. The field keeps the focus throughout; the active row is named to
 * assistive technology through `aria-activedescendant`.
 */

export interface FindListState {
  open: boolean;
  /** The active row, or -1 for none. */
  active: number;
}

export type FindListAction = 'none' | 'choose' | 'close';

export interface FindListStep {
  state: FindListState;
  /** `choose`: the row at `state.active`; `close`: the list closed, the focus returns to the map. */
  action: FindListAction;
  /** Whether the key was the list's, so the field's own handling (the caret) is stopped. */
  handled: boolean;
}

export const FIND_LIST_CLOSED: FindListState = { open: false, active: -1 };

/** What a key in the field asks of the list; the field names it, so the list knows no key. */
export type FindListMove = 'down' | 'up' | 'choose' | 'close';

/** One move in the field, with `rows` rows listed. */
export function findListMove(state: FindListState, move: FindListMove, rows: number): FindListStep {
  const unhandled = { state, action: 'none' as const, handled: false };
  if (move === 'down' || move === 'up') {
    if (rows === 0) return unhandled;
    const down = move === 'down';
    if (!state.open || state.active < 0) return { state: { open: true, active: down ? 0 : rows - 1 }, action: 'none', handled: true };
    const active = (state.active + (down ? 1 : rows - 1)) % rows;
    return { state: { open: true, active }, action: 'none', handled: true };
  }
  if (move === 'choose') {
    if (!state.open || rows === 0) return unhandled;
    const active = state.active >= 0 && state.active < rows ? state.active : 0;
    return { state: { open: true, active }, action: 'choose', handled: true };
  }
  return { state: FIND_LIST_CLOSED, action: 'close', handled: true };
}

/** The list after the query changed: open on the first row when there is one. */
export function findListAfterQuery(query: string, rows: number): FindListState {
  if (query.trim() === '') return FIND_LIST_CLOSED;
  return { open: true, active: rows > 0 ? 0 : -1 };
}
