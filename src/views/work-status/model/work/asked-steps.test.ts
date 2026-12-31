import { expect, it } from 'vitest';

import { createAskedSteps, isUnderWay, type AskedStep, type NotAsked } from './asked-steps';

const sent: AskedStep = { step: 'commit', left: 'commit 1', atMs: 1_000, is: 'sent', why: null, turnEndedAtMs: null };
const ended = { ...sent, turnEndedAtMs: 5_000 };
const after = { isAtRest: false, readAtMs: 500, nowMs: 2_000 };

it('stands until the turn it began has ended and Git was asked after that', () => {
  expect(isUnderWay(sent, after)).toBe(true);
  expect(isUnderWay(ended, { ...after, nowMs: 5_100 }), 'Git is asked in a moment').toBe(true);
  expect(isUnderWay(ended, { ...after, readAtMs: 5_050, nowMs: 5_100 })).toBe(false);
  expect(isUnderWay(ended, { ...after, nowMs: 60_000 }), 'a step that changed nothing').toBe(false);
});

it('does not wait for ever for an agent that never began', () => {
  expect(isUnderWay(sent, { ...after, isAtRest: true, nowMs: 6_000 })).toBe(true);
  expect(isUnderWay(sent, { ...after, isAtRest: true, nowMs: 60_000 })).toBe(false);
  expect(isUnderWay(sent, { ...after, isAtRest: false, nowMs: 60_000 }), 'it still works').toBe(true);
});

it('sends once for two presses, and tells why nothing was asked', async () => {
  const steps = createAskedSteps(() => 7);
  let answer: (why: NotAsked | null) => void = () => {};
  let times = 0;
  const send = () => { times += 1; return new Promise<NotAsked | null>((resolve) => { answer = resolve; }); };
  const first = steps.ask('task', 'push', 'push 1', send);
  void steps.ask('task', 'push', 'push 1', send);
  expect(times).toBe(1);
  answer('not-opened');
  await first;
  expect(steps.read().task).toEqual({ step: 'push', left: 'push 1', atMs: 7, is: 'not-asked', why: 'not-opened', turnEndedAtMs: null });
  expect(isUnderWay(steps.read().task!, after)).toBe(false);
});

it('ends with the first turn after it, and is forgotten once done', async () => {
  const steps = createAskedSteps(() => 1_000);
  await steps.ask('task', 'push', 'push 1', async () => null);
  steps.sawTurnEnd('task', 900);
  expect(steps.read().task?.turnEndedAtMs, 'the turn before').toBeNull();
  steps.sawTurnEnd('task', 5_000);
  steps.sawTurnEnd('task', 9_000);
  expect(steps.read().task?.turnEndedAtMs, 'a later turn is another matter').toBe(5_000);
  steps.settle('task', 'push 1');
  expect(steps.read().task?.is, 'nothing was pushed').toBe('came-back');
  steps.settle('task', 'push 2');
  expect(steps.read().task).toBeUndefined();
});

it('forgets a failure once something else is left', async () => {
  const steps = createAskedSteps(() => 1_000);
  await steps.ask('task', 'commit', 'commit 1', async () => 'in-terminal');
  steps.settle('task', 'commit 9');
  expect(steps.read().task).toBeUndefined();
});
