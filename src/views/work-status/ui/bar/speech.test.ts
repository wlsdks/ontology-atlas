import { describe, expect, it } from 'vitest';

import type { RunningAsk } from '@/shared/lib/work-status/signals/running-board';

import { sessionOf } from '../../model/monitor.fixture';
import { askedAbout, nextSpeech, SILENT } from './speech';

const outside = (sinceMs: number | null, question: string | null = null): RunningAsk =>
  ({ kind: 'outside', tool: 'claudeCode', waitsFor: 'answer', terminal: null, folder: '/sample', question, push: null, step: null, sinceMs });
const waiting = (number: number, sinceMs: number | null) => sessionOf(number, { group: 'needsYou', ask: outside(sinceMs) });

describe('nextSpeech', () => {
  it('says a request once, and again only when the session asks anew', () => {
    const first = nextSpeech(SILENT, [waiting(1, 100)], 'read');
    expect(first.now).toMatchObject({ kind: 'waits', sessions: [{ key: 'k1' }] });
    expect(nextSpeech(first, [waiting(1, 100)], 'read')).toBe(first);

    const second = nextSpeech(first, [waiting(1, 100), waiting(2, 200)], 'read');
    expect(second.now).toMatchObject({ kind: 'waits', sessions: [{ key: 'k2' }] });
    const answered = nextSpeech(second, [waiting(2, 200)], 'read');
    expect(answered.now).toBe(second.now);
    expect(nextSpeech(answered, [waiting(1, 300), waiting(2, 200)], 'read').now).toMatchObject({ sessions: [{ key: 'k1' }] });
  });

  it('says a failed load read once, and once that it is read again', () => {
    const failed = nextSpeech(SILENT, [], 'failed');
    expect(failed.now).toEqual({ kind: 'loadFailed' });
    expect(nextSpeech(failed, [], 'failed')).toBe(failed);
    const back = nextSpeech(nextSpeech(failed, [], 'pending'), [], 'read');
    expect(back.now).toEqual({ kind: 'loadBack' });
    expect(nextSpeech(back, [], 'read')).toBe(back);
    expect(nextSpeech(back, [], 'failed').now).toEqual({ kind: 'loadFailed' });
    expect(nextSpeech(failed, [], 'off').now).toBeNull();
  });
});

describe('askedAbout', () => {
  it("prefers the agent's own question and says nothing it did not read", () => {
    expect(askedAbout(outside(1, 'Which format?'))).toBe('Which format?');
    expect(askedAbout(outside(1))).toBeNull();
    expect(askedAbout(null)).toBeNull();
  });
});
