import { describe, expect, it } from 'vitest';

import { msToNextQuietMinute, quietMinutes, shownState, type TalkFacts } from './shown-state';

const everything: TalkFacts = { waiting: true, failedUnread: true, doneUnread: true, working: { startedAt: 0, newestStepAt: 0 } };

describe('shownState', () => {
  it('shows what needs the person first, then the unread, then the work', () => {
    const seen = [];
    const facts = { ...everything };
    seen.push(shownState(facts, 60_000));
    facts.waiting = false;
    seen.push(shownState(facts, 60_000));
    facts.failedUnread = false;
    seen.push(shownState(facts, 60_000));
    facts.doneUnread = false;
    seen.push(shownState(facts, 60_000));
    seen.push(shownState(facts, 59_999));
    facts.working = null;
    seen.push(shownState(facts, 60_000));
    expect(seen).toEqual(['waiting', 'failed', 'done', 'quiet', 'working', 'resting']);
  });

  it('counts the quiet from the newest step, not from the start of the turn', () => {
    const facts = { waiting: false, failedUnread: false, doneUnread: false, working: { startedAt: 0, newestStepAt: 100_000 } };
    expect(shownState(facts, 130_000)).toBe('working');
    expect(shownState(facts, 160_000)).toBe('quiet');
  });
});

describe('the quiet minutes', () => {
  it('change once a minute', () => {
    expect(quietMinutes(0, 179_000)).toBe(2);
    expect(msToNextQuietMinute(0, 179_000)).toBe(1_000);
    expect(msToNextQuietMinute(0, 180_000)).toBe(60_000);
  });
});
