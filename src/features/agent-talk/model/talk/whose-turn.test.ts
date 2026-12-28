import { expect, it } from 'vitest';

import type { TalkView } from '@/shared/contract/task-asks';
import { askOf, askedOf, lineOf, saidOf, talkOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';

import { heardInTalk, heldFor, isOfHeldTurn, NO_TURNS, unsentAtTheEnd, waitingIn, withSent, type TurnBook, type TurnStep } from './whose-turn';

const over = (id: string) => turnOf(id, { ended: { kind: 'whole' } });
const one = lineOf('p1', askedOf('First'), 't1');
const two = (turn: string | null) => lineOf('p2', askedOf('Second'), turn);
const sent = { id: 'm1', text: 'First', row: 'row-1' };

/** Each view after the other, as the terminal tells them; the steps that say something. */
function through(book: TurnBook, views: Partial<TalkView>[]): { book: TurnBook; view: TalkView; steps: TurnStep[] } {
  const steps: TurnStep[] = [];
  let view = talkOf();
  for (const patch of views) {
    view = talkOf({ stands: 'works', ...patch });
    const heard = heardInTalk(book, view, null, false);
    ({ book } = heard);
    if (heard.step.is !== 'nothing') steps.push(heard.step);
  }
  return { book, view, steps };
}
const saying = (text: string) => expect.objectContaining({ text }) as unknown;

it.each<[string, TurnBook, Partial<TalkView>[], unknown[]]>([
  ['begins with the message that is of it', NO_TURNS, [{ turns: [turnOf('t1')] }, { turns: [turnOf('t1')], lines: [one] }], [{ is: 'begins', said: saying('First') }]],
  ['begins with nobody’s message where Claude Code goes on by itself', NO_TURNS, [{ turns: [turnOf('t1')], lines: [lineOf('w1', saidOf('Done'), 't1')] }], [{ is: 'begins', said: null }]],
  ['is not begun by a message that waits', NO_TURNS, [{ turns: [over('t1')], lines: [two(null)] }], []],
  ['goes on where it takes up a message that waited', heldFor(withSent(NO_TURNS, sent), sent, null), [{ turns: [turnOf('t1')], lines: [one] }, { turns: [turnOf('t1')], lines: [one, two(null)] }, { turns: [turnOf('t1')], lines: [one, two('t1')] }], []],
  ['is over though the next one runs already', heldFor(withSent(NO_TURNS, sent), sent, null), [{ turns: [turnOf('t1')], lines: [one] }, { turns: [over('t1'), turnOf('t2')], lines: [one, two('t2')] }], [{ is: 'over', became: { kind: 'over', stopReason: 'end_turn' } }]],
  ['is not over by the end of one before it', heldFor(withSent(NO_TURNS, sent), sent, 't0'), [{ turns: [turnOf('t0b')], lines: [lineOf('p1', askedOf('First'), null)] }, { turns: [over('t0b')], lines: [lineOf('p1', askedOf('First'), null)] }], []],
])('a turn %s', (_, book, views, steps) => {
  expect(through(book, views).steps).toEqual(steps);
});

it('knows whose question it is only where the talk says it', () => {
  const book = heldFor(withSent(NO_TURNS, sent), sent, null);
  const ask = askOf('a1', { kind: 'plan', plan: '' });
  const step = lineOf('step-a1', saidOf(''), 't0');
  const isRuled = (views: Partial<TalkView>[], asked = ask) => { const heard = through(book, views); return isOfHeldTurn(heard.book, heard.view, asked); };
  expect(isRuled([{ turns: [turnOf('t1')], lines: [one] }])).toBe(true);
  expect(isRuled([{ turns: [turnOf('t1')] }]), 'its message was not heard').toBe(false);
  expect(isRuled([{ turns: [turnOf('t1')], lines: [step, one] }]), 'its step is of another').toBe(false);
  expect(isRuled([{ turns: [turnOf('t1')], lines: [one] }], { ...ask, helper: { id: 'h', kind: null } as never }), 'a helper may be of another').toBe(false);
  expect(isRuled([{ turns: [over('t1')], stands: 'answered', lines: [one] }]), 'it is over').toBe(false);
});

it('keeps two messages that wait, first first', () => {
  const { book, view } = through(withSent(withSent(NO_TURNS, { id: 'm2', text: 'Second', row: null }), { id: 'm3', text: 'Third', row: null }), [{ turns: [turnOf('t1')], lines: [two(null)] }]);
  expect(waitingIn(book, view)).toEqual([{ id: 'm2', text: 'Second' }, { id: 'm3', text: 'Third' }]);
});

it('leaves unsent, as the terminal ends, what no turn took up and no row will show', () => {
  const typed = { id: 'm4', text: 'Typed there', row: null, isInTerminal: 'typed' as const };
  const entered = { id: 'm5', text: '/compact', row: null, isInTerminal: 'entered' as const };
  const asked = [sent, { id: 'm2', text: 'Second', row: null }, { id: 'm3', text: 'Third', row: null }, typed, entered].reduce(withSent, NO_TURNS);
  const { book, view } = through(asked, [{ turns: [turnOf('t1')], lines: [one, two(null)] }]);
  expect(unsentAtTheEnd(book, view)).toEqual(['Second', 'Third', 'Typed there']);
  expect(unsentAtTheEnd(book, { ...view, stands: 'ended' }), 'a row shows the line of one that ended by itself').toEqual(['Third', 'Typed there']);
  expect(unsentAtTheEnd(book, null), 'nothing was heard of it').toEqual(['Third', 'Typed there']);
});
