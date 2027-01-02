import { expect, it, vi } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask, Told } from '@/shared/lib/started-work/started-work-link';

import { cardOf, createGoOnWithAll } from './go-on-with-all';
import { cutOffTasksOf, mayOpenAgain } from './offer';
import type { Untold } from './tell-each';

const cutOff = (id: string, patch: Partial<StartedTask> = {}): StartedTask => ({ ...startedTask, id, terminals: [], fromEarlierRun: 'agentOpened', canContinue: true, cutOff: 'atRest', ...patch });
const account = { id: 'a', name: 'Work', folder: '/a', folderIsThere: true, conversation: 'there' as const, check: null };
const SAYS = 'go on';

/** Presses over a list in which each opened task is cut off no more, as Rust tells it. */
function pressesOver(listed: StartedTask[], answers: Record<string, Told<string> | 'throws' | (() => void)> = {}) {
  const now = { tasks: listed };
  const settle = (id: string) => void (now.tasks = now.tasks.map((task) => (task.id === id ? { ...task, cutOff: null } : task)));
  const open = vi.fn(async (id: string, _says: string): Promise<Told<string> | null> => {
    const answer = answers[id];
    if (answer === 'throws') throw new Error('the app failed');
    if (typeof answer === 'object') return answer;
    answer?.();
    settle(id);
    return { is: 'done', value: `t-${id}` };
  });
  const letBe = vi.fn(async (ids: readonly string[]): Promise<unknown> => {
    ids.forEach(settle);
    return null;
  });
  const onUntold = vi.fn();
  const all = createGoOnWithAll({ tasks: () => now.tasks, open, letBe, onUntold });
  const tasks = () => cutOffTasksOf(now.tasks, { runsElsewhere: ({ id }) => id === 'elsewhere', failed: all.read().failed });
  const card = (untold: readonly Untold[] = []) => cardOf(tasks(), all.read(), untold);
  const press = () => {
    const { atWork, atRest, left } = tasks();
    return all.start({ atWork, atRest }, SAYS, { isAll: left.length === 0, tellsIt: atWork.length + atRest.length + left.length === 1 });
  };
  return { all, open, letBe, onUntold, now, settle, card, press };
}

it('offers what Atlas cut off, apart from what cannot go on and why', () => {
  const { card } = pressesOver([
    cutOff('rest'), cutOff('work', { cutOff: 'atWork' }), { ...cutOff('ended long ago'), cutOff: null },
    cutOff('gone', { place: { is: 'gone', branchIsThere: true }, canContinue: false }),
    cutOff('elsewhere'),
    cutOff('no account', { account: { ...account, folderIsThere: false }, canContinue: false }),
    cutOff('removed', { account: { ...account, conversation: 'removed' } }),
  ]);
  expect(card()).toEqual({
    is: 'offers', atWork: ['work'], atRest: ['rest'],
    left: [
      { task: 'gone', why: { is: 'place', place: { is: 'gone', branchIsThere: true } } },
      { task: 'elsewhere', why: { is: 'elsewhere' } },
      { task: 'no account', why: { is: 'accountGone' } },
      { task: 'removed', why: { is: 'noConversation' } },
    ],
  });
});

it('says nothing where nothing was cut off, or none of it can go on', () => {
  expect(pressesOver([{ ...cutOff('a'), cutOff: null }]).card()).toBeNull();
  expect(pressesOver([cutOff('elsewhere')]).card()).toBeNull();
});

it('opens one after another, those at work first, and tells none of them anything', async () => {
  const seen: unknown[] = [];
  const { all, open, onUntold, card, press } = pressesOver([cutOff('rest'), cutOff('work', { cutOff: 'atWork' })]);
  all.subscribe(() => seen.push(all.read().opens));
  await press();
  expect(open.mock.calls).toEqual([['work', ''], ['rest', '']]);
  expect(onUntold.mock.calls).toEqual([['work', SAYS]]);
  const untold = [{ task: 'work', is: 'ready' as const, notice: null }];
  expect(card(untold)).toEqual({ is: 'tells', untold, left: [] });
  expect(seen).toContainEqual({ now: 'rest', done: 1, total: 2 });
  expect(card()).toEqual({ is: 'opened', count: 2, left: [] });
  all.forgetEnd();
  expect(card()).toBeNull();
});

it('tells the one it was pressed for alone, which showed the words', async () => {
  const { open, onUntold, press } = pressesOver([cutOff('work', { cutOff: 'atWork' })]);
  await press();
  expect(open.mock.calls).toEqual([['work', SAYS]]);
  expect(onUntold).not.toHaveBeenCalled();
});

it('leaves without a word once the only one went on', async () => {
  const { card, press } = pressesOver([cutOff('a')]);
  await press();
  expect(card()).toBeNull();
});

it('stops at the limit it was told, and gives every task behind it that reason', async () => {
  const full: Told<string> = { is: 'refused', why: { is: 'tooManyTerminals', most: 7 } };
  const { open, card, press } = pressesOver([cutOff('a'), cutOff('b'), cutOff('c')], { b: full });
  await press();
  expect(open).toHaveBeenCalledTimes(2);
  const left = ['b', 'c'].map((task) => ({ task, why: { is: 'limit', most: 7 } }));
  expect(card()).toEqual({ is: 'opened', count: 1, left });
});

it('goes on behind one that did not open, and tells which a press may open again', async () => {
  const { card, press } = pressesOver([cutOff('a'), cutOff('b'), cutOff('c'), cutOff('d')], {
    a: { is: 'refused', why: { is: 'account', why: { is: 'notSignedIn' } } },
    b: 'throws',
    c: { is: 'refused', why: { is: 'account', why: { is: 'noConversation' } } },
  });
  await press();
  const now = card();
  expect(now).toMatchObject({ is: 'opened', count: 1, left: [{ task: 'a', why: { is: 'signIn' } }, { task: 'b', why: { is: 'refused', why: { is: 'callFailed' } } }, { task: 'c', why: { is: 'noConversation' } }] });
  expect(now?.is === 'opened' && now.left.filter(mayOpenAgain).map(({ task }) => task)).toEqual(['a']);
});

it('finishes the one that opens at Stop, and offers the rest again', async () => {
  const { all, open, card, press } = pressesOver([cutOff('a'), cutOff('b'), cutOff('c')], { a: () => all.stop() });
  await press();
  expect(open).toHaveBeenCalledTimes(1);
  expect(card()).toEqual({ is: 'offers', atWork: [], atRest: ['b', 'c'], left: [] });
});

it('passes over one that went on by its own press meanwhile', async () => {
  const { open, settle, press } = pressesOver([cutOff('a'), cutOff('b')], { a: () => settle('b') });
  await press();
  expect(open).toHaveBeenCalledTimes(1);
});

it('opens none whose conversation another app has by then', async () => {
  const { all, open, press } = pressesOver([cutOff('a'), cutOff('b')], { a: () => all.seesElsewhere(new Set(['b'])) });
  await press();
  expect(open).toHaveBeenCalledTimes(1);
});

it('offers them no more once they are let be, and says why where that failed', async () => {
  const { all, letBe, card } = pressesOver([cutOff('a'), cutOff('b')]);
  const why = { code: 'cut-off-tasks-let-be-not-saved' };
  letBe.mockResolvedValueOnce(why);
  await all.letBe(['a', 'b']);
  expect(all.read().notLetBe).toBe(why);
  expect(card()).not.toBeNull();
  await all.letBe(['a', 'b']);
  expect(all.read().notLetBe).toBeNull();
  expect(card()).toBeNull();
});

it('keeps offering one that another app opened meanwhile, and keeps no reason of its own for it', async () => {
  const { all, card, press } = pressesOver([cutOff('a'), cutOff('b')], { a: { is: 'refused', why: { is: 'runsElsewhere' } } });
  await press();
  expect(all.read().failed.size).toBe(0);
  expect(card()).toMatchObject({ is: 'offers', atRest: ['a'], left: [] });
});
