import { describe, expect, it } from 'vitest';

import { doingNow, NAMED_AFTER_MS, STILL_AFTER_MS } from './doing-now';
import type { StepOfTicket } from './steps-of-ticket';
import { rowOf } from './ticket.fixture';

const step = (key: string, startedAtMs: number, endedAtMs: number | null = null): StepOfTicket => ({
  key, isOfSubagent: false, command: null, place: 'in-front', step: { tool: 'Bash', line: { words: [key], description: null, scriptLines: null, kind: null }, startedAtMs, endedAtMs, failed: false, behind: null, endIsProof: false },
});
const works = rowOf('T-1');

describe('doingNow', () => {
  it('names a step only once it has run for a while, and says when that will be', () => {
    expect(doingNow(works, [step('test', 1_000)], 1_500)).toEqual({ now: null, nextAtMs: 1_000 + NAMED_AFTER_MS });
    expect(doingNow(works, [step('test', 1_000)], 1_000 + NAMED_AFTER_MS).now).toMatchObject({ kind: 'runs', step: { line: { words: ['test'] } } });
  });

  it('names the one that has run longest, and none that ended', () => {
    const { now } = doingNow(works, [step('look', 9_000), step('build', 2_000), step('read', 1_000, 1_200)], 20_000);
    expect(now).toMatchObject({ step: { line: { words: ['build'] } } });
  });

  it('says since when nothing happened, once that is longer than an agent thinks between two steps', () => {
    const ended = [step('test', 1_000, 5_000), step('look', 2_000, 2_100)];
    expect(doingNow(works, ended, 6_000)).toEqual({ now: null, nextAtMs: 5_000 + STILL_AFTER_MS });
    expect(doingNow(works, ended, 5_000 + STILL_AFTER_MS).now).toEqual({ kind: 'still', sinceMs: 5_000 });
  });

  it('claims nothing of an agent whose steps cannot be read, or that nobody sees', () => {
    expect(doingNow(works, [], 60_000)).toEqual({ now: null, nextAtMs: null });
    expect(doingNow(rowOf('T-1', { agentNow: 'nobody-seen' }), [step('test', 0)], 60_000).now).toBeNull();
    expect(doingNow(rowOf('T-1', { state: 'waits-for-you', agentNow: 'waits-for-you' }), [step('test', 0)], 60_000).now).toBeNull();
  });
});
