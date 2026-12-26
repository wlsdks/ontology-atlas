import { expect, it, vi } from 'vitest';

import type { AgentStanding, GivenAnswer, TaskAsk } from '@/shared/contract/task-asks';
import { answeredIn, NO_DRAFT, picking, writingOwn } from '@/shared/lib/agent-chat/choice-draft';

import { choiceOf, createTaskAsks, isAnsweredUnseen, isFoldedNow, type Sending, type TaskAsksParts } from './task-asks';

const ask = (id: string, task = 'task'): TaskAsk => ({ id, task, terminal: 't', askedAt: '1970-01-01T00:00:01.000Z', elsewhere: null, tool: 'Bash', isAtlas: false, arguments: { json: '{}', isCut: false }, what: { kind: 'tool', name: 'a', fields: [] } });
const ALLOW: GivenAnswer = { kind: 'allow-once' };

function begun() {
  let reader!: Parameters<TaskAsksParts['read']>[0];
  let settle!: (became: Sending) => void;
  const close = vi.fn();
  const send = vi.fn((_ask: string, _answer: GivenAnswer) => new Promise<Sending>((resolve) => (settle = resolve)));
  const read = vi.fn((given: typeof reader) => ((reader = given), close));
  const asks = createTaskAsks({ read, send });
  const stop = asks.subscribe(() => {});
  return { asks, stop, close, read, send, reader: () => reader, settle: async (became: Sending) => (settle(became), await Promise.resolve(), await Promise.resolve()) };
}
const ids = ({ asks }: ReturnType<typeof begun>) => asks.read().asks.map(({ id }) => id);

it('says what was given only once Rust says that it was sent', async () => {
  const at = begun();
  at.reader().onSnapshot({ asks: [ask('one'), ask('two', 'other')], standings: [] });
  void at.asks.answer('one', ALLOW);
  void at.asks.answer('one', { kind: 'refuse', reason: '' });
  expect(at.send).toHaveBeenCalledTimes(1);
  // Rust's list tells of it first.
  at.reader().onItem({ kind: 'went', id: 'one' });
  expect([ids(at), at.asks.read().presses, at.asks.read().outcomes]).toEqual([['one', 'two'], { one: 'allow-once' }, {}]);
  await at.settle('done');
  expect([ids(at), at.asks.read().presses]).toEqual([['two'], {}]);
  expect(at.asks.read().outcomes.task).toMatchObject({ is: 'allowed' });
});

it.each([['gone', { is: 'elsewhere' }], ['unknown', undefined], ['failed', undefined]] as const)('never claims an answer that left while its press ended as %s', async (became, outcome) => {
  const at = begun();
  at.reader().onSnapshot({ asks: [ask('one')], standings: [] });
  at.asks.draft('one', { reason: 'why' });
  void at.asks.answer('one', ALLOW);
  at.reader().onItem({ kind: 'went', id: 'one' });
  await at.settle(became);
  expect(ids(at)).toEqual([]);
  if (outcome) expect([at.asks.read().outcomes.task, at.asks.read().unsent.task]).toMatchObject([outcome, { words: 'why' }]);
  else expect(at.asks.read().outcomes.task).toBeUndefined();
});

it('says neither that an answer arrived nor that it did not, where nobody can tell', async () => {
  const at = begun();
  at.reader().onSnapshot({ asks: [ask('one')], standings: [] });
  void at.asks.answer('one', ALLOW);
  await at.settle('unknown');
  expect(at.asks.read().presses).toEqual({ one: 'unknown' });
  void at.asks.answer('one', ALLOW);
  expect(at.send).toHaveBeenCalledTimes(2);
  await at.settle('unknown');
  at.reader().onItem({ kind: 'went', id: 'one' });
  expect([ids(at), at.asks.read().outcomes]).toEqual([[], {}]);
});

it('keeps the request and the words of a press that did not go through, which can be pressed again', async () => {
  const at = begun();
  at.reader().onSnapshot({ asks: [ask('one')], standings: [] });
  at.asks.draft('one', { reason: 'why' });
  void at.asks.answer('one', { kind: 'refuse', reason: 'why' });
  await at.settle('failed');
  expect([ids(at), at.asks.read().presses, at.asks.read().drafts.one?.reason]).toEqual([['one'], { one: 'failed' }, 'why']);
  void at.asks.answer('one', { kind: 'refuse', reason: 'why' });
  expect(at.send).toHaveBeenCalledTimes(2);
});

it('holds unsent words of a request that left for the terminal, until the person has them', () => {
  const at = begun();
  at.reader().onSnapshot({ asks: [ask('one')], standings: [] });
  at.asks.draft('one', { reason: 'use the other file' });
  at.stop();
  expect(at.close).toHaveBeenCalled();
  // Another screen, and the request left meanwhile.
  at.asks.subscribe(() => {});
  at.reader().onSnapshot({ asks: [ask('two')], standings: [] });
  expect(at.asks.read().unsent.task).toMatchObject({ ask: { id: 'one' }, words: 'use the other file' });
  expect(ids(at)).toEqual(['two']);
  at.reader().onItem({ kind: 'went', id: 'two' });
  expect(at.asks.read().unsent.task?.ask.id).toBe('one');
  at.asks.close('task', 'one');
  expect([at.asks.read().unsent, at.asks.read().outcomes]).toEqual([{}, {}]);
  at.reader().onItem({ kind: 'came', ask: ask('three') });
  expect(at.asks.read().outcomes.task).toBeUndefined();
});

it('sends to each question what was picked or written, and nothing before each has one', () => {
  const option = (label: string) => ({ label, description: '' });
  const choice: TaskAsk = { ...ask('one'), what: { kind: 'choice', questions: [
    { text: 'Which?', takesSeveral: false, options: [option('Red'), option('Blue')] },
    { text: 'Sizes?', takesSeveral: true, options: [option('S'), option('L')] },
  ] } };
  let draft = { ...NO_DRAFT, ...picking(NO_DRAFT, 0, 1, false) };
  expect([choiceOf(choice, draft), answeredIn(draft, 2)]).toEqual([null, 1]);
  draft = { ...draft, ...picking(draft, 1, 1, true) };
  draft = { ...draft, ...picking(draft, 1, 0, true) };
  draft = { ...draft, ...writingOwn(draft, 1, ' 한 치수 ', true) };
  expect(choiceOf(choice, draft)).toEqual({ kind: 'choose', picked: [['Blue'], ['S', 'L', '한 치수']] });
  draft = { ...draft, ...writingOwn(draft, 0, 'Green', false) };
  expect(choiceOf(choice, draft)).toMatchObject({ picked: [['Green'], ['S', 'L', '한 치수']] });
  draft = { ...draft, ...picking(draft, 0, 0, false) };
  expect(choiceOf(choice, draft)).toMatchObject({ picked: [['Red'], ['S', 'L', '한 치수']] });
  // A slip on an option loses no word.
  expect(draft.own[0]).toBe('Green');
  expect(choiceOf(choice, { ...draft, ...writingOwn({ ...draft, picks: {} }, 0, '  ', false) })).toBeNull();
});

it('believes the list of Claude Code only some time after it asked', () => {
  expect([isAnsweredUnseen(ask('one'), true, 5_000), isAnsweredUnseen(ask('one'), true, 30_000), isAnsweredUnseen(ask('one'), false, 30_000)]).toEqual([false, true, false]);
});

it('stands over an open file only for the requests the person had shown', () => {
  const at = begun();
  const isFolded = (isFileOpen: boolean) => isFoldedNow(at.asks.read(), 'task', at.asks.read().asks, isFileOpen);
  at.reader().onSnapshot({ asks: [ask('one')], standings: [] });
  expect([isFolded(false), isFolded(true)]).toEqual([false, true]);
  at.asks.show('task');
  expect(isFolded(true)).toBe(false);
  at.asks.makeRoom('task');
  expect(isFolded(true)).toBe(true);
  at.asks.show('task');
  at.reader().onItem({ kind: 'went', id: 'one' });
  at.reader().onItem({ kind: 'came', ask: ask('two') });
  expect([isFolded(false), isFolded(true)]).toEqual([false, true]);
  at.asks.fold('task');
  expect(isFolded(false)).toBe(true);
});

it('holds how each agent that can be heard stands, until it is heard no more', () => {
  const at = begun();
  const standing = (terminal: string, stands: AgentStanding['stands']): AgentStanding => ({ task: 'task', terminal, hears: 'yes', stands, turnEndedAt: null });
  at.reader().onSnapshot({ asks: [], standings: [standing('a', 'works'), standing('b', 'works')] });
  at.reader().onItem({ kind: 'stands', standing: standing('a', 'asks') });
  at.reader().onItem({ kind: 'left', terminal: 'b' });
  expect(at.asks.read().standings).toEqual({ a: standing('a', 'asks') });
  at.reader().onSnapshot({ asks: [], standings: [standing('c', 'works')] });
  expect(Object.keys(at.asks.read().standings)).toEqual(['c']);
  at.reader().onFailed();
  expect(at.asks.read().standings).toEqual({});
});
