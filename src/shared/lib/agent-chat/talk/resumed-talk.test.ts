import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { TalkView } from '@/shared/contract/task-asks';

import { createResumedTalk, LOADS_WITHIN_MS, TOLD_WITHIN_MS } from './resumed-talk';
import type { TaskTalk, TaskTalkState } from './task-talk';
import { askedOf, lineOf, momentAt, ran, saidOf, talkOf, turnOf } from './talk.fixture';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const before = talkOf({ stands: 'ended', lines: [lineOf('p', askedOf('Round it down')), lineOf('w', saidOf('Done.'))] });
const more = { ...before, stands: 'works' as const, lines: [...before.lines, lineOf('p2', askedOf('And the tests'))] };

function reopened(stood: TalkView = before) {
  let state: TaskTalkState = { talk: null, isUnread: false, isEarlierLost: false };
  const heard = new Set<() => void>();
  const next: TaskTalk = {
    read: () => state,
    subscribe: (listener) => { heard.add(listener); return () => void heard.delete(listener); },
    hearTopMoves: () => () => {},
    loadEarlier: vi.fn(async () => {}),
  };
  const talk = createResumedTalk(next, stood);
  talk.subscribe(() => {});
  const tell = (view: TalkView | null, isUnread = false) => {
    state = { talk: view, isUnread, isEarlierLost: false };
    heard.forEach((listener) => listener());
  };
  return { talk, tell, next };
}
const words = ({ talk }: ReturnType<typeof reopened>) => talk.read().talk?.lines.map(({ id }) => id);

it('keeps what was said in sight until the agent that opened again tells the same and more', () => {
  const one = reopened();
  expect([one.talk.read().isStandIn === true, words(one)]).toEqual([true, ['p', 'w']]);
  one.tell(talkOf({ hears: 'not-yet' }));
  one.tell(talkOf({ hears: 'yes', stands: 'no-turn' }));
  expect([one.talk.read().isStandIn === true, words(one)]).toEqual([true, ['p', 'w']]);
  one.tell(more);
  expect([one.talk.read().isStandIn === true, words(one)]).toEqual([false, ['p', 'w', 'p2']]);
});

it('says ended only once the new agent is, so words on their way are not given back early', () => {
  const one = reopened();
  expect(one.talk.read().talk?.stands).toBe('no-turn');
  one.tell(talkOf({ hears: 'yes', stands: 'ended' }));
  expect([one.talk.read().isStandIn === true, one.talk.read().talk?.stands, words(one)]).toEqual([true, 'ended', ['p', 'w']]);
});

it('tells what only the terminal can answer', () => {
  const one = reopened();
  one.tell(talkOf({ hears: 'not-yet', asksFirst: 'trusts-the-folder' }));
  expect([one.talk.read().isStandIn === true, one.talk.read().talk?.asksFirst]).toEqual([true, 'trusts-the-folder']);
});

it.each(['nothing', 'unreadable', 'no-more'] as const)('steps aside where nothing will be heard: %s', (hears) => {
  const one = reopened();
  one.tell(talkOf({ hears }));
  expect(one.talk.read().isStandIn === true).toBe(false);
});

it('asks for no earlier part under names the new agent does not know', async () => {
  const one = reopened();
  await one.talk.loadEarlier();
  expect(one.next.loadEarlier).not.toHaveBeenCalled();
  one.tell(more);
  await one.talk.loadEarlier();
  expect(one.next.loadEarlier).toHaveBeenCalledOnce();
});

it('waits until all that stood is told again, not for its first line', () => {
  const one = reopened();
  one.tell({ ...before, stands: 'no-turn', lines: before.lines.slice(0, 1) });
  expect([one.talk.read().isStandIn, words(one)]).toEqual([true, ['p', 'w']]);
  one.tell({ ...before, stands: 'no-turn', lines: [before.lines[0]!, lineOf('s', ran('ls'))] });
  expect(one.talk.read().isStandIn, 'a step is no word').toBe(true);
  one.tell({ ...before, stands: 'no-turn', lines: [before.lines[0]!, lineOf('w', { kind: 'words', text: '', heard: { kind: 'growing' } })] });
  expect(one.talk.read().isStandIn, 'the last answer is still empty').toBe(true);
  one.tell({ ...before, stands: 'no-turn' });
  expect(one.talk.read().isStandIn).toBeUndefined();
});

it('goes over to a record that holds less than stood here once it had the time to tell it', () => {
  const one = reopened();
  one.tell({ ...before, stands: 'no-turn', lines: before.lines.slice(0, 1) });
  vi.advanceTimersByTime(TOLD_WITHIN_MS);
  expect([one.talk.read().isStandIn, words(one)]).toEqual([undefined, ['p']]);
});

it('says that the agent is slow to open, and no more once it is heard', () => {
  const one = reopened();
  vi.advanceTimersByTime(LOADS_WITHIN_MS - 1);
  expect(one.talk.read().isSlow).toBe(false);
  vi.advanceTimersByTime(1);
  expect(one.talk.read().isSlow).toBe(true);
  one.tell(more);
  expect(one.talk.read().isSlow).toBeUndefined();
});

const others: TalkView = { ...before, lines: [lineOf('later', askedOf('Only this')), before.lines[1]!] };
it.each<[string, TalkView, number]>([['the same lines', more, 0], ['others', others, 1]])('moves the page only where its first line becomes another one: %s', (_, told, times) => {
  const one = reopened();
  const moves = vi.fn();
  one.talk.hearTopMoves(moves);
  one.tell(told);
  expect(one.talk.read().isStandIn).toBeUndefined();
  expect(moves).toHaveBeenCalledTimes(times);
});

it('waits for the end of the turn whose last words stood here, which is told after them', () => {
  const turn = before.lines.at(-1)!.turn!;
  const stood = { ...before, turns: [turnOf(turn, { endedAt: momentAt(9), ended: { kind: 'whole' } })] };
  const one = reopened(stood);
  one.tell({ ...stood, stands: 'works', turns: [turnOf(turn)] });
  expect(one.talk.read().isStandIn).toBe(true);
  one.tell({ ...stood, stands: 'answered' });
  expect(one.talk.read().isStandIn).toBeUndefined();
});
