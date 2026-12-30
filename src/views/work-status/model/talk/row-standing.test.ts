import { expect, it } from 'vitest';

import type { AgentStanding, OpenAsk, TalkStanding, TaskAsk } from '@/shared/contract/task-asks';

import { momentAt, START, talkOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { isSaidMeanwhile, rowStandingApart, rowStandingOf, withThoseAtWork } from './row-standing';

const ask: OpenAsk = { id: 'a', askedAt: momentAt(3), answerable: 'here', step: null, helper: null, elsewhere: null, tool: 'Bash', isAtlas: false, what: { kind: 'tool', name: 'x', fields: [] }, offers: [] };
const turns = [turnOf('one', { endedAt: momentAt(1) }), turnOf('two', { endedAt: momentAt(5) })];

it.each<[TalkStanding, ReturnType<typeof rowStandingOf>]>([
  ['asks', { is: 'waits', ask }],
  ['asks-elsewhere', { is: 'waits', ask }],
  ['answered', { is: 'done', atMs: START + 5000 }],
  ['failed', { is: 'failed', atMs: START + 5000 }],
  ['stopped', { is: 'stopped', atMs: START + 5000 }],
  ['works', { is: 'works' }],
  ['no-turn', null],
  ['unknown', null],
  ['ended', null],
])('of a conversation that stands at %s its row says the same', (stands, row) => {
  expect(rowStandingOf(talkOf({ stands, turns, asks: [ask] }))).toEqual(row);
});

it.each<TalkStanding>(['works', 'asks', 'asks-elsewhere', 'answered', 'failed', 'stopped', 'no-turn', 'unknown', 'ended'])('of a task that is not open and stands at %s its row says what the open one would', (stands) => {
  const told: AgentStanding = { task: 't', terminal: '1', hears: 'yes', stands, turnEndedAt: momentAt(5) };
  const { what, askedAt } = ask;
  const asks: TaskAsk[] = [{ id: 'other', task: 'u', terminal: '2', askedAt: null, elsewhere: null, what }, { id: 'a', task: 't', terminal: '1', askedAt, elsewhere: null, what }];
  const open = rowStandingOf(talkOf({ stands, turns, asks: [ask] }));
  expect(rowStandingApart(told, asks)).toEqual(open?.is === 'waits' ? { is: 'waits', ask: asks[1] } : open);
});

it('leaves a task that was never heard to the list of sessions', () => {
  expect(rowStandingApart({ task: 't', terminal: '1', hears: 'not-yet', stands: 'answered', turnEndedAt: momentAt(5) }, [])).toBeNull();
  expect(rowStandingApart(undefined, [])).toBeNull();
});

it('tells no time nobody heard', () => {
  expect(rowStandingOf(talkOf({ stands: 'asks-elsewhere' }))).toEqual({ is: 'waits', ask: null });
  expect(rowStandingOf(talkOf({ stands: 'failed', turns: [turnOf('one')] }))).toEqual({ is: 'failed', atMs: null });
  expect(rowStandingOf(talkOf({ stands: 'answered', turns: [turnOf('one')] }))).toBeNull();
});

it('says of an agent that answered that it works while its subagents go on, by a list read since', () => {
  const [done, active, quiet] = [{ is: 'done', atMs: 10 } as const, { activity: 'active' } as const, { activity: 'quiet' } as const];
  expect(withThoseAtWork(done, [quiet, active], 11)).toEqual({ is: 'works' });
  expect(withThoseAtWork(done, [active], 9), 'a list from before the answer').toBe(done);
  expect(withThoseAtWork(done, [quiet], 11)).toBe(done);
  expect(withThoseAtWork({ is: 'stopped', atMs: 10 }, [active], 11)).toEqual({ is: 'stopped', atMs: 10 });
  expect(withThoseAtWork(null, [active], 11)).toBeNull();
});

it('takes what was said for no end only while a subagent goes on that ran then', () => {
  const since = (startedAtMs: number, activity: 'active' | 'quiet' = 'active') => [{ activity, startedAtMs }];
  expect(isSaidMeanwhile(10, since(5))).toBe(true);
  expect(isSaidMeanwhile(10, since(11)), 'one of the turn after it').toBe(false);
  expect(isSaidMeanwhile(10, since(5, 'quiet'))).toBe(false);
});
