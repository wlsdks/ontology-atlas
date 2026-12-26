import { expect, it } from 'vitest';

import type { OpenAsk, TalkStanding } from '@/shared/contract/task-asks';

import { momentAt, START, talkOf, turnOf } from './talk.fixture';
import { rowStandingOf } from './row-standing';

const ask: OpenAsk = { id: 'a', askedAt: momentAt(3), answerable: 'here', step: null, helper: null, elsewhere: null, tool: 'Bash', isAtlas: false, arguments: { json: '{}', isCut: false }, what: { kind: 'tool', name: 'x', fields: [] } };
const turns = [turnOf('one', { endedAt: momentAt(1) }), turnOf('two', { endedAt: momentAt(5) })];

it.each<[TalkStanding, ReturnType<typeof rowStandingOf>]>([
  ['asks', { is: 'waits', ask }],
  ['asks-elsewhere', { is: 'waits', ask }],
  ['answered', { is: 'done', atMs: START + 5000 }],
  ['failed', { is: 'failed', atMs: START + 5000 }],
  ['stopped', { is: 'stopped' }],
  ['works', null],
  ['no-turn', null],
  ['unknown', null],
  ['ended', null],
])('of a conversation that stands at %s its row says the same', (stands, row) => {
  expect(rowStandingOf(talkOf({ stands, turns, asks: [ask] }))).toEqual(row);
});

it('tells no time nobody heard', () => {
  expect(rowStandingOf(talkOf({ stands: 'asks-elsewhere' }))).toEqual({ is: 'waits', ask: null });
  expect(rowStandingOf(talkOf({ stands: 'failed', turns: [turnOf('one')] }))).toEqual({ is: 'failed', atMs: null });
  expect(rowStandingOf(talkOf({ stands: 'answered', turns: [turnOf('one')] }))).toBeNull();
});
