import { expect, it, vi } from 'vitest';

import type { TalkSessionTold } from '@/widgets/agent-talk-panel';

import { newTalk, TALK, underName, withTold, type Talk } from './job-talk';
import { newCase, newWork, openedCase, withOneOpen, withOpened } from './job-work';

const stopped = vi.hoisted(() => vi.fn(() => false));
vi.mock('@/features/agent-talk', () => ({ lastTurnEndedEarly: stopped }));

const told = (over: Partial<TalkSessionTold>): TalkSessionTold => ({ status: 'ready', events: [], pending: null, sessionId: 's1', error: null, ...over });
const user = { kind: 'user', id: 'u', text: 'x' } as const;
const agent = { kind: 'agent', id: 'a', text: 'y' } as const;
const tool = { kind: 'tool', id: 't', title: 'Read', toolKind: 'read', status: 'completed' } as const;
// No line made in a test has this number, whichever test runs first.
const sent = (over: Partial<Talk> = {}): Talk => ({ nonce: 0, sessionId: 's1', state: 'answered', ...over });

it('says what the conversation does, from what its panel tells', () => {
  const state = (over: Partial<TalkSessionTold>) => withTold(newTalk(), told({ events: [user], ...over })).state;
  expect(state({ status: 'thinking' })).toBe('writing');
  expect(state({ status: 'thinking', pending: {} as never })).toBe('asks');
  expect(state({ events: [user, agent] })).toBe('answered');
  expect(state({ events: [user, agent, tool] })).toBe('ended');
  stopped.mockReturnValueOnce(true);
  expect(state({ events: [user, agent] })).toBe('ended');
  expect(state({ status: 'error' })).toBe('failed');
  expect(withTold(newTalk(), told({ events: [user] })).sessionId).toBe('s1');
});

it('is the same object while nothing moved, so a streamed word draws nothing again', () => {
  const [blank, talk] = [newTalk(), sent()];
  expect(withTold(blank, told({}))).toBe(blank);
  expect(withTold(talk, told({ events: [user, agent] }))).toBe(talk);
  expect(withTold(talk, null)).toBe(talk);
  expect(withTold(sent({ state: 'writing' }), null).state).toBe('ended');
});

it('keeps the conversation while it loads again, and takes a blank one for a new one with its own line', () => {
  const talk = sent();
  expect(withTold(talk, told({ status: 'starting', sessionId: null }))).toBe(talk);
  expect(withTold(talk, told({ status: 'starting', events: [user] }))).toBe(talk);
  const anew = withTold(talk, told({ sessionId: 's2' }));
  expect(anew).toMatchObject({ sessionId: null, state: 'unsent' });
  expect(anew.nonce).not.toBe(talk.nonce);
  // A new one asked for in the middle of a turn, which did not start.
  expect(withTold(sent({ state: 'writing' }), told({ status: 'error', sessionId: null })).state).toBe('ended');
});

it('writes a waiting line again under another name, and leaves a sent one', () => {
  const waits = newTalk();
  expect(underName(waits)!.nonce).not.toBe(waits.nonce);
  const talk = sent();
  expect(underName(talk)).toBe(talk);
  expect(underName(null)).toBeNull();
});

it('is open in place of a case, stays so while results arrive, and gives way to a press on a case', () => {
  const work = { ...newWork('a', 'Quotes', 'q.md'), cases: [newCase(1, 'x')], opened: TALK, talk: sent() } as const;
  expect(openedCase(work)).toBeNull();
  expect(withOneOpen(work).opened).toBe(TALK);
  const back = withOpened(work, 1);
  expect(back.opened).toBe(1);
  expect(back.talk).toBe(work.talk);
  expect(withOneOpen({ ...work, talk: null }).opened).toBe(1);
});
