import { describe, expect, it } from 'vitest';

import type { RunningAsk } from '@/shared/lib/work-status/signals/running-board';

import { sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import { askedAbout, nextSpeech, SILENT } from './speech';

const outside = (sinceMs: number | null, question: string | null = null): RunningAsk =>
  ({ kind: 'outside', tool: 'claudeCode', waitsFor: 'answer', terminal: null, folder: '/sample', question, push: null, step: null, sinceMs });
const waiting = (number: number, sinceMs: number | null) => sessionOf(number, { group: 'needsYou', ask: outside(sinceMs) });

describe('nextSpeech', () => {
  it('says a request once, and again only when the session asks anew', () => {
    const first = nextSpeech(SILENT, [waiting(1, 100)], 'read');
    expect(first.now).toMatchObject({ kind: 'waits', requests: [{ key: 'k1' }] });
    expect(nextSpeech(first, [waiting(1, 100)], 'read')).toBe(first);

    const second = nextSpeech(first, [waiting(1, 100), waiting(2, 200)], 'read');
    expect(second.now).toMatchObject({ kind: 'waits', requests: [{ key: 'k2' }] });
    const answered = nextSpeech(second, [waiting(2, 200)], 'read');
    expect(answered.now).toBe(second.now);
    expect(nextSpeech(answered, [waiting(1, 300), waiting(2, 200)], 'read').now).toMatchObject({ requests: [{ key: 'k1' }] });
  });

  it('leaves nothing of a request in the region once it is over or its words are no longer read, and says it once across a hide', () => {
    const asks = (question: string | null, sinceMs: number | null) => sessionOf(1, { group: 'needsYou', ask: outside(sinceMs, question) });
    const spoken = nextSpeech(SILENT, [asks('PLANTED', 100)], 'read');
    expect(JSON.stringify(spoken.now)).toContain('PLANTED');
    expect(nextSpeech(spoken, [], 'read').now).toBeNull();

    const hidden = nextSpeech(spoken, [asks(null, null)], 'read');
    expect(hidden.now).toBeNull();
    const shown = nextSpeech(hidden, [asks('PLANTED', 100)], 'read');
    expect(shown.now).toBeNull();
    expect(nextSpeech(shown, [asks('Another', 200)], 'read').now).toMatchObject({ requests: [{ key: 'k1', about: 'Another' }] });
  });

  it('says what a request asks about once that is read, if it came later than the request', () => {
    const asks = (question: string | null) => sessionOf(1, { group: 'needsYou', ask: outside(100, question) });
    const early = nextSpeech(SILENT, [asks(null)], 'read');
    expect(early.now).toMatchObject({ requests: [{ key: 'k1', about: null }] });
    const read = nextSpeech(early, [asks('git push')], 'read');
    expect(read.now).toMatchObject({ requests: [{ key: 'k1', about: 'git push' }] });
    expect(nextSpeech(read, [asks('git push')], 'read')).toBe(read);
    expect(nextSpeech(read, [], 'read').now).toBeNull();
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
