import { describe, expect, it } from 'vitest';

import { firstBranchOf, ticketHistory } from './ticket-history';
import { openedOf, rowOf } from './ticket.fixture';

const at = (minute: number) => new Date(Date.UTC(2026, 11, 28, 5, minute)).toISOString();
const commit = (name: string, minute: number) => ({ commit: name, madeAt: at(minute), subject: name });

describe('ticketHistory', () => {
  const ticket = openedOf({
    row: rowOf('T-1', { branch: 'feat/b', beganAt: at(0), report: { kind: 'closed', closedAt: at(9), left: 0 }, landedAt: at(12) }),
    wentOn: [{ wentOnAt: at(3), branch: 'feat/b', from: 'feat/a' }],
    found: [{ foundAt: at(6), by: 'codex', text: 'a cause' }, { foundAt: null, by: null, text: 'without a time' }],
    commits: { base: 'x', newest: 'c3', newestAt: at(8), landed: 'm', made: [commit('c3', 8), commit('c2', 5), commit('c1', 4)] },
  });

  it('tells what happened in the order of time, with neighbouring commits together', () => {
    const told = ticketHistory(ticket).map((event) => (event.kind === 'committed' ? event.commits.map((each) => each.commit).join(' ') : event.kind));
    expect(told).toEqual(['began', 'went-on', 'c2 c1', 'found', 'c3', 'closed', 'merged']);
  });

  it('keeps the newest of two commits of one second first', () => {
    const commits = { base: 'x', newest: 'c2', newestAt: at(1), landed: null, made: [commit('c2', 1), commit('c1', 1)] };
    const told = ticketHistory(openedOf({ row: rowOf('T-1', { beganAt: at(0) }), commits }));
    expect(told.flatMap((event) => (event.kind === 'committed' ? event.commits.map((each) => each.commit) : []))).toEqual(['c2', 'c1']);
  });

  it('tells what one agent found within a minute as one thing, in the order it was written', () => {
    const found = [{ foundAt: at(2), by: null, text: 'one' }, { foundAt: at(2), by: null, text: 'two' }, { foundAt: at(2), by: 'codex', text: 'three' }, { foundAt: at(3), by: 'codex', text: 'four' }];
    const told = ticketHistory(openedOf({ row: rowOf('T-1', { beganAt: at(0) }), found }));
    expect(told.flatMap((event) => (event.kind === 'found' ? [event.texts] : []))).toEqual([['one', 'two'], ['three'], ['four']]);
  });

  it('tells each look at a condition where it happened, and leaves the words of the close to the close', () => {
    const look = (minute: number, how: string) => ({ lookedAt: at(minute), how, by: null });
    const row = rowOf('T-1', { beganAt: at(0), report: { kind: 'closed', closedAt: at(9), left: 0 } });
    const doneWhen = [
      { text: 'one', met: 'met' as const, how: 'again', by: null, checkedAt: at(9), changedSince: 0, earlier: [look(2, 'seen'), look(5, 'broken')] },
      { text: 'two', met: 'met' as const, how: 'read', by: null, checkedAt: at(2), changedSince: 0, earlier: [] },
    ];
    const told = ticketHistory(openedOf({ row, doneWhen }));
    expect(told.map((event) => (event.kind === 'checked' ? event.looks.map(({ text, how }) => `${text}: ${how}`) : event.kind))).toEqual(['began', ['one: seen', 'two: read'], ['one: broken'], 'closed']);
  });

  it('keeps the branch the work began on after it went on in another', () => {
    expect(firstBranchOf(ticket)).toBe('feat/a');
    expect(firstBranchOf(openedOf({ row: rowOf('T-1', { branch: 'feat/only' }) }))).toBe('feat/only');
  });

  it('tells apart when a person wrote it and when an agent took it', () => {
    const taken = openedOf({ writtenBy: 'person', row: rowOf('T-1', { writtenAt: at(0), beganAt: at(5) }) });
    expect(ticketHistory(taken).map(({ kind, at: when }) => [kind, when])).toEqual([['written', at(0)], ['began', at(5)]]);
  });
});
