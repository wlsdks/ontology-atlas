import { expect, it } from 'vitest';

import { createAskedSteps, isUnderWay, type AskedStep, type NotAsked } from './asked-steps';

const sent: AskedStep = { step: 'commit', atMs: 1_000, is: 'sent', why: null };
const after = { turnEndedAtMs: null, isAtRest: false, readAtMs: 500, nowMs: 2_000 };

it('stands until the turn it began has ended and Git was asked after that', () => {
  expect(isUnderWay(sent, after)).toBe(true);
  expect(isUnderWay(sent, { ...after, turnEndedAtMs: 900 }), 'the turn before').toBe(true);
  expect(isUnderWay(sent, { ...after, turnEndedAtMs: 5_000, nowMs: 5_100 }), 'Git is asked in a moment').toBe(true);
  expect(isUnderWay(sent, { ...after, turnEndedAtMs: 5_000, readAtMs: 5_050, nowMs: 5_100 })).toBe(false);
  expect(isUnderWay(sent, { ...after, turnEndedAtMs: 5_000, nowMs: 60_000 }), 'a step that changed nothing').toBe(false);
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
  const first = steps.ask('task', 'push', send);
  void steps.ask('task', 'push', send);
  expect(times).toBe(1);
  answer('not-opened');
  await first;
  expect(steps.read().task).toEqual({ step: 'push', atMs: 7, is: 'not-asked', why: 'not-opened' });
  expect(isUnderWay(steps.read().task!, after)).toBe(false);
});
