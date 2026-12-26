import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import type { UndoConversationChanges } from '@/shared/lib/agent-undo';

import { useKeptRequestStart, useRequestStart } from './request-starts';

const changesOf = (count: number): UndoConversationChanges => ({
  conversationId: 'c', unrecorded: false, cutShort: null, changedByOthers: [], cannotTell: [],
  groups: Array.from({ length: count }, (_, at) => ({ id: `g${at}`, turn: at + 1, undone: false, undoUnfinished: false, mayHoldOthers: false, files: [] })),
});
const [NONE, ONE] = [changesOf(0), changesOf(1)];
function List({ of, running, changes = NONE }: { of: string; running: boolean; changes?: UndoConversationChanges }) {
  useRequestStart('/a', of, changes, running);
  return null;
}
const startOf = (conversation: string) => renderHook(() => useKeptRequestStart('/a', conversation)).result.current;

afterEach(cleanup);

it('lets one panel run a conversation that another one of the same tree only shows', () => {
  const both = (running: boolean, changes: UndoConversationChanges) => <><List of="twice" running={false} /><List of="twice" running={running} changes={changes} /></>;
  const { rerender } = render(both(false, NONE));
  act(() => rerender(both(true, NONE)));
  const first = startOf('twice');
  expect(first).not.toBeNull();
  act(() => rerender(both(false, ONE)));
  act(() => rerender(both(true, ONE)));
  expect(startOf('twice'), 'the next request begins anew').not.toEqual(first);
});

it('keeps where a request began while its panel is drawn again, and ends it there', () => {
  render(<List of="again" running />).unmount();
  const first = startOf('again');
  const { rerender } = render(<List of="again" running changes={ONE} />);
  expect(startOf('again')).toEqual(first);
  act(() => rerender(<List of="again" running={false} changes={ONE} />));
  act(() => rerender(<List of="again" running changes={ONE} />));
  expect(startOf('again')).not.toEqual(first);
});
