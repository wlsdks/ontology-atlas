import { describe, expect, it } from 'vitest';

import type { FailedBy, TalkView } from '@/shared/contract/task-asks';
import { talkOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';

import { AGENT_EXITED, readTalkTrouble } from '../trouble/talk-trouble';
import { needsTerminalOf, turnBecame, wordsOfFailure } from './standing-of-talk';

describe('how a turn stands', () => {
  it.each<[string, Partial<TalkView>, object]>([
    ['runs', { stands: 'works', turns: [turnOf('two')] }, { kind: 'goes-on' }],
    ['has not begun', { stands: 'no-turn', turns: [turnOf('one', { ended: { kind: 'whole' } })] }, { kind: 'goes-on' }],
    ['ended', { turns: [turnOf('two', { ended: { kind: 'whole' } })] }, { kind: 'over', stopReason: 'end_turn' }],
    ['was stopped', { turns: [turnOf('two', { ended: { kind: 'stopped' } })] }, { kind: 'over', stopReason: 'cancelled' }],
    ['ended untold', { turns: [turnOf('two', { ended: { kind: 'not-told' } })] }, { kind: 'over', stopReason: 'not_told' }],
    ['ended untold, and nothing says yet what became of the agent', { stands: 'works', turns: [turnOf('two', { ended: { kind: 'not-told' } })] }, { kind: 'goes-on' }],
    ['ended untold before another', { stands: 'works', turns: [turnOf('two', { ended: { kind: 'not-told' } }), turnOf('three')] }, { kind: 'over', stopReason: 'not_told' }],
    ['ended untold with its program', { stands: 'ended', turns: [turnOf('two', { ended: { kind: 'not-told' } })] }, { kind: 'failed', error: AGENT_EXITED }],
    ['failed', { turns: [turnOf('two', { ended: { kind: 'failed', by: 'server' } })] }, { kind: 'failed' }],
    ['lost its program', { stands: 'ended', turns: [turnOf('two')] }, { kind: 'failed', error: AGENT_EXITED }],
  ])('one that %s', (_, patch, expected) => {
    const view = talkOf(patch);
    expect(turnBecame(view, view.turns.find(({ id }) => id === 'two') ?? null)).toMatchObject(expected);
  });
});

it.each<[FailedBy, string]>([
  ['rate-limit', 'limit'], ['sign-in', 'auth'], ['server', 'unknown'], ['too-long', 'unknown'], ['billing', 'unknown'],
])('words a failure by %s as the panel knows it', (by, kind) => {
  expect(readTalkTrouble(wordsOfFailure(by))).toMatchObject({ kind });
});

it('shows the terminal for what only it can ask', () => {
  expect(needsTerminalOf(talkOf({ hears: 'not-yet' }), false)).toBeNull();
  expect(needsTerminalOf(talkOf({ hears: 'not-yet' }), true)).toBe('unheard');
  expect(needsTerminalOf(talkOf({ hears: 'not-yet', asksFirst: 'trusts-the-folder' }), false), 'known at once').toBe('trusts-the-folder');
  expect(needsTerminalOf(talkOf({ hears: 'unreadable' }), false)).toBe('unread');
  expect(needsTerminalOf(talkOf({ stands: 'asks-elsewhere' }), false)).toBe('asks');
  expect(needsTerminalOf(talkOf({ stands: 'works' }), true)).toBeNull();
  expect(needsTerminalOf(talkOf({ stands: 'ended', hears: 'unreadable' }), true)).toBeNull();
});
