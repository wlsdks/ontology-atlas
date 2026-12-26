import { describe, expect, it } from 'vitest';

import type { TalkChange, TalkView } from '@/shared/contract/task-asks';

import { askedOf, lineOf, momentAt, ran, saidOf, talkOf, turnOf } from './talk.fixture';
import { hasSaidMore, taken, withEarlier } from './talk-view';

const after = (view: TalkView, ...changes: TalkChange[]) => changes.reduce(taken, view);
const ids = ({ lines }: TalkView) => lines.map(({ id }) => id);
const three = talkOf({ earlier: 2, lines: [lineOf('a', saidOf('A')), lineOf('b', saidOf('B')), lineOf('c', saidOf('C'))] });

describe('a conversation after a change', () => {
  it('puts a line at the end, before the line it is told of, or among the earlier ones that are not here', () => {
    const line = lineOf('new', saidOf('N'));
    expect(ids(taken(three, { kind: 'added', before: null, line }))).toEqual(['a', 'b', 'c', 'new']);
    expect(ids(taken(three, { kind: 'added', before: 'b', line }))).toEqual(['a', 'new', 'b', 'c']);
    const among = taken(three, { kind: 'added', before: 'long-gone', line });
    expect([ids(among), among.earlier]).toEqual([['a', 'b', 'c'], 3]);
  });

  it('grows one message and leaves every other line the same object', () => {
    const next = taken(three, { kind: 'grew', id: 'b', text: ' and more' });
    expect(next.lines[1]!.body).toMatchObject({ text: 'B and more' });
    expect([next.lines[0], next.lines[2]]).toEqual([three.lines[0], three.lines[2]]);
    expect(next.lines[0]).toBe(three.lines[0]);
    expect(taken(three, { kind: 'grew', id: 'nobody', text: 'x' })).toBe(three);
  });

  it('ends a step with the start that was heard only then', () => {
    const view = talkOf({ lines: [lineOf('s', ran('pnpm test', 'runs', null))] });
    const next = taken(view, { kind: 'step-became', id: 's', state: 'failed', startedAt: momentAt(3), endedAt: momentAt(9), returned: 'kept' });
    expect(next.lines[0]!.body).toMatchObject({ state: 'failed', startedAt: momentAt(3), endedAt: momentAt(9), returned: 'kept', step: { command: 'pnpm test' } });
  });

  it('says on a step what Atlas held back or found in it', () => {
    const heldBack = { kind: 'reads-only' } as const;
    const notes = [{ place: 'team/a.md', code: 'no-owner', detail: '' }];
    const next = taken(talkOf({ lines: [lineOf('s', ran('ls', 'runs'))] }), { kind: 'step-judged', id: 's', heldBack, notes });
    expect(next.lines[0]!.body).toMatchObject({ state: 'runs', heldBack, notes });
  });

  it('lets go of the earlier lines first and then of the first ones here', () => {
    const next = taken(three, { kind: 'let-go', many: 3 });
    expect([next.letGo, next.earlier, ids(next)]).toEqual([3, 0, ['b', 'c']]);
  });

  it('keeps turns in the order they began and one of each', () => {
    const next = after(talkOf(), { kind: 'turned', turn: turnOf('late', { startedAt: momentAt(9) }) }, { kind: 'turned', turn: turnOf('early', { startedAt: momentAt(1) }) }, { kind: 'turned', turn: turnOf('late', { startedAt: momentAt(9), files: 2 }) });
    expect(next.turns.map(({ id, files }) => [id, files])).toEqual([['early', 0], ['late', 2]]);
  });

  it('puts earlier lines before the first and each turn once', () => {
    const next = withEarlier({ ...three, turns: [turnOf('one')] }, { lines: [lineOf('z', saidOf('Z'), 'zero')], turns: [turnOf('zero'), turnOf('one')], earlier: 1 });
    expect([ids(next), next.turns.map(({ id }) => id), next.earlier]).toEqual([['z', 'a', 'b', 'c'], ['zero', 'one'], 1]);
  });
});

describe('whether the person said more', () => {
  const held = { lines: [lineOf('p1', askedOf('One')), lineOf('w1', saidOf('Yes'))] };

  it('is so for a message at the end, also the first of all', () => {
    expect(hasSaidMore(held, { lines: [...held.lines, lineOf('p2', askedOf('Two'))] })).toBe(true);
    expect(hasSaidMore({ lines: [] }, held)).toBe(true);
  });

  it('is not for the words of the agent, nor for an earlier part that came', () => {
    expect(hasSaidMore(held, { lines: [...held.lines, lineOf('w2', saidOf('More'))] })).toBe(false);
    expect(hasSaidMore(held, { lines: [lineOf('p0', askedOf('Zero')), ...held.lines] })).toBe(false);
    expect(hasSaidMore({ lines: [lineOf('w1', saidOf('Yes'))] }, held)).toBe(false);
  });
});

it('keeps the conversation while a message is on its way and a turn is stopped', () => {
  const before = talkOf({ lines: [lineOf('a', saidOf('hello'))] });
  const after = (...changes: TalkChange[]) => changes.reduce(taken, before);
  const typed: TalkChange = { kind: 'sending', message: { id: 'm', text: 'go on', state: { kind: 'typing' } } };
  const entered: TalkChange = { kind: 'sending-became', state: { kind: 'entered' } };

  expect(after(typed, entered)).toEqual({ ...before, sending: { id: 'm', text: 'go on', state: { kind: 'entered' } } });
  expect(after(typed, { kind: 'sending-became', state: { kind: 'sent' } }).sending).toEqual({ id: 'm', text: '', state: { kind: 'sent' } });
  expect(after(typed, { kind: 'sending', message: null })).toEqual(before);
  expect(after(entered)).toEqual(before);
  expect(after({ kind: 'stopping', stopping: 'asked' }).stopping).toBe('asked');
});
