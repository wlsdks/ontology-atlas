import { expect, it, vi } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import { createTellEach, type TellBecame } from './tell-each';

const SAYS = 'go on';
const isOpen = (id: string) => ({ ...startedTask, id, cutOff: null });

function boxes(written: Record<string, string> = {}, answers: (TellBecame | string)[] = []) {
  const drafts: Record<string, string> = { ...written };
  let notice: string | null = null;
  let atMs = 0;
  const send = vi.fn(async (task: string): Promise<TellBecame> => {
    const answer = answers.shift() ?? 'told';
    const isRefusal = answer !== 'told' && answer !== 'unsure';
    notice = isRefusal ? answer : null;
    if (!isRefusal) drafts[task] = '';
    return isRefusal ? 'refused' : answer;
  });
  const each = createTellEach({
    draftOf: (task) => drafts[task] ?? '',
    write: (task, words) => void (drafts[task] = words),
    noticeOf: () => (notice === null ? null : { is: 'refused', what: 'send', code: notice }),
    send,
    now: () => atMs,
    wait: async (ms) => void (atMs += ms),
  });
  return { each, drafts, send, untold: (...ids: string[]) => each.untoldAmong(ids.map(isOpen), SAYS).map(({ task, is }) => [task, is]) };
}

it('puts the words in each box and sends one on its own press', async () => {
  const { each, drafts, send, untold } = boxes();
  each.wasOpened('a', SAYS);
  each.wasOpened('b', SAYS);
  expect(send).not.toHaveBeenCalled();
  expect(untold('a', 'b', 'never opened')).toEqual([['a', 'ready'], ['b', 'ready']]);
  await each.tell('a');
  expect(send.mock.calls).toEqual([['a']]);
  expect(untold('a', 'b')).toEqual([['b', 'ready']]);
  expect(drafts).toEqual({ a: '', b: SAYS });
});

it('leaves what the person had begun to write there, and sends none of it', () => {
  const { each, drafts, untold } = boxes({ a: 'look at the' });
  each.wasOpened('a', SAYS);
  expect(drafts.a).toBe('look at the');
  expect(untold('a')).toEqual([['a', 'ownWords']]);
  each.letBe(['a'], SAYS);
  expect(drafts.a).toBe('look at the');
  expect(untold('a')).toEqual([]);
});

it('still knows after a restart whom nobody told, by the box alone', () => {
  const { each, untold } = boxes({ a: SAYS, b: 'something else' });
  expect(untold('a', 'b')).toEqual([['a', 'ready']]);
  expect(each.untoldAmong([{ ...isOpen('a'), cutOff: 'atRest' }], SAYS), 'it is offered to be opened first').toEqual([]);
  expect(each.untoldAmong([{ ...isOpen('a'), terminals: [] }], SAYS), 'no agent hears it').toEqual([]);
});

it('waits for an agent that was only just opened, and sends the words once', async () => {
  const { each, send, untold } = boxes({ a: SAYS }, ['talk-send-not-heard', 'talk-send-line-not-found', 'told']);
  const told = each.tell('a');
  expect(untold('a')).toEqual([['a', 'sending']]);
  expect(await each.tell('a'), 'a second press').toBe('refused');
  expect(await told).toBe('told');
  expect(send).toHaveBeenCalledTimes(3);
  expect(untold('a')).toEqual([]);
});

it('gives up where the agent asks something, and after a while where it hears nothing', async () => {
  const asks = boxes({ a: SAYS }, ['talk-send-agent-asks']);
  expect(await asks.each.tell('a')).toBe('refused');
  expect(asks.untold('a')).toEqual([['a', 'ready']]);
  const deaf = boxes({ a: SAYS }, Array.from({ length: 99 }, () => 'talk-send-not-heard'));
  expect(await deaf.each.tell('a')).toBe('refused');
  expect(deaf.send.mock.calls.length).toBeLessThan(30);
});
