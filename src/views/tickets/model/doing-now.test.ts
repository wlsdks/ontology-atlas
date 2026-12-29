import { describe, expect, it } from 'vitest';

import { doingNow, NAMED_AFTER_MS } from './doing-now';
import type { StepOfTicket } from './steps-of-ticket';
import { rowOf } from './ticket.fixture';

const step = (key: string, startedAtMs: number, endedAtMs: number | null = null): StepOfTicket => ({
  key, isOfSubagent: false, step: { tool: 'Bash', line: { words: [key], description: null, scriptLines: null, kind: null }, startedAtMs, endedAtMs, failed: false },
});
const works = rowOf('T-1');

describe('doingNow', () => {
  it('names a step only once it has run for a while, and says when that will be', () => {
    expect(doingNow(works, [step('test', 1_000)], 1_500)).toEqual({ now: { kind: 'works' }, nextAtMs: 1_000 + NAMED_AFTER_MS });
    expect(doingNow(works, [step('test', 1_000)], 1_000 + NAMED_AFTER_MS).now).toMatchObject({ kind: 'runs', step: { line: { words: ['test'] } } });
  });

  it('names the one that has run longest, and none that ended', () => {
    const { now } = doingNow(works, [step('look', 9_000), step('build', 2_000), step('read', 1_000, 1_200)], 20_000);
    expect(now).toMatchObject({ step: { line: { words: ['build'] } } });
  });

  it('says that an agent works whose steps cannot be read, and nothing of one nobody sees', () => {
    expect(doingNow(works, [], 0).now).toEqual({ kind: 'works' });
    expect(doingNow(rowOf('T-1', { agentNow: 'nobody-seen' }), [step('test', 0)], 60_000).now).toBeNull();
    expect(doingNow(rowOf('T-1', { state: 'waits-for-you', agentNow: 'waits-for-you' }), [], 0).now).toBeNull();
  });
});
