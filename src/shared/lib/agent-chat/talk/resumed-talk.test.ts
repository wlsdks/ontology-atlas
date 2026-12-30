import { expect, it, vi } from 'vitest';

import type { TalkView } from '@/shared/contract/task-asks';

import { createResumedTalk } from './resumed-talk';
import type { TaskTalk, TaskTalkState } from './task-talk';
import { askedOf, lineOf, saidOf, talkOf } from './talk.fixture';

const before = talkOf({ stands: 'ended', lines: [lineOf('p', askedOf('Round it down')), lineOf('w', saidOf('Done.'))] });
const more = { ...before, stands: 'works' as const, lines: [...before.lines, lineOf('p2', askedOf('And the tests'))] };

function reopened() {
  let state: TaskTalkState = { talk: null, isUnread: false, isEarlierLost: false };
  const heard = new Set<() => void>();
  const next: TaskTalk = {
    read: () => state,
    subscribe: (listener) => { heard.add(listener); return () => void heard.delete(listener); },
    hearTopMoves: () => () => {},
    loadEarlier: vi.fn(async () => {}),
  };
  const talk = createResumedTalk(next, before);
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
