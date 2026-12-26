import { expect, it } from 'vitest';

import type { AgentStanding, OpenAsk, TalkStanding, TaskAsk } from '@/shared/contract/task-asks';

import { momentAt, START, talkOf, turnOf } from './talk.fixture';
import { rowStandingApart, rowStandingOf } from './row-standing';

const ask: OpenAsk = { id: 'a', askedAt: momentAt(3), answerable: 'here', step: null, helper: null, elsewhere: null, tool: 'Bash', isAtlas: false, arguments: { json: '{}', isCut: false }, what: { kind: 'tool', name: 'x', fields: [] } };
const turns = [turnOf('one', { endedAt: momentAt(1) }), turnOf('two', { endedAt: momentAt(5) })];

it.each<[TalkStanding, ReturnType<typeof rowStandingOf>]>([
  ['asks', { is: 'waits', ask }],
  ['asks-elsewhere', { is: 'waits', ask }],
  ['answered', { is: 'done', atMs: START + 5000 }],
  ['failed', { is: 'failed', atMs: START + 5000 }],
  ['stopped', { is: 'stopped' }],
  ['works', { is: 'works' }],
  ['no-turn', null],
  ['unknown', null],
  ['ended', null],
])('of a conversation that stands at %s its row says the same', (stands, row) => {
  expect(rowStandingOf(talkOf({ stands, turns, asks: [ask] }))).toEqual(row);
});

it.each<TalkStanding>(['works', 'asks', 'asks-elsewhere', 'answered', 'failed', 'stopped', 'no-turn', 'unknown', 'ended'])('of a task that is not open and stands at %s its row says what the open one would', (stands) => {
  const told: AgentStanding = { task: 't', terminal: '1', hears: 'yes', stands, turnEndedAt: momentAt(5) };
  const { what, askedAt, tool, isAtlas, arguments: given } = ask;
  const named = { tool, isAtlas, arguments: given };
  const asks: TaskAsk[] = [{ id: 'other', task: 'u', terminal: '2', askedAt: null, elsewhere: null, ...named, what }, { id: 'a', task: 't', terminal: '1', askedAt, elsewhere: null, ...named, what }];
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
