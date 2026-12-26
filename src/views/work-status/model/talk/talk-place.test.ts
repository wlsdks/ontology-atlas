import { describe, expect, it } from 'vitest';

import { lineOf, saidOf, talkOf } from '@/shared/lib/agent-chat/talk/talk.fixture';

import { hearingOf, talkOffer } from './talk-place';

describe('what the middle can show', () => {
  it.each([
    [null, true, false, 'none'], [null, true, true, 'waits'], ['yes', false, false, 'both'], ['unread', true, true, 'none'],
    ['not-yet', true, false, 'first'], ['not-yet', true, true, 'off'], ['not-yet', false, true, 'none'], ['unreadable', true, true, 'off'],
  ] as const)('hears %s, running %s, listed %s: %s', (hears, isRunning, isListed, offer) => {
    expect(talkOffer(hears, { isRunning, isListed })).toBe(offer);
  });
});

describe('a program that is over', () => {
  const over = talkOf({ hears: 'yes', stands: 'ended' });

  it('leaves its terminal in front where it said nothing, for its end alone counts as heard', () => {
    expect(hearingOf({ talk: over, isUnread: false })).toBe('wordless');
    expect(talkOffer('wordless', { isRunning: false, isListed: false })).toBe('none');
  });

  it('keeps its conversation where there is a word of it, or it still runs', () => {
    expect(hearingOf({ talk: { ...over, lines: [lineOf('a', saidOf('Hi'))] }, isUnread: false })).toBe('yes');
    expect(hearingOf({ talk: { ...over, earlier: 3 }, isUnread: false })).toBe('yes');
    expect(hearingOf({ talk: { ...over, stands: 'works' }, isUnread: false })).toBe('yes');
  });
});
