import { describe, expect, it } from 'vitest';

import { MOMENTS, type Moment } from './moments';
import { comesAfter, isVisitorsTurn, nextOf, OPENS_AT, picturesAhead, play, START, STEPS, stepOf, toldOf, type Played } from './story';

const press = (played: Played) => play(played, { kind: 'press' });

describe('the story played by hand', () => {
  it('reaches its end by presses alone, and never goes back a step', () => {
    const seen: Moment[] = [START.at];
    for (let played = START; played.at !== 'end'; ) {
      played = press(played);
      seen.push(played.at);
      expect(seen.length).toBeLessThan(MOMENTS.length + 1);
    }
    expect(seen).toEqual(['start', 'begins', 'asks', 'allowed', 'report', 'goesOn', 'map', 'payments', 'branches', 'conflict', 'cancelled', 'next', 'accounts', 'workAccount', 'end']);
    expect(seen.map(stepOf)).toEqual(seen.map(stepOf).toSorted((one, other) => one - other));
  });

  it('shows every moment, by a press or by itself', () => {
    const reached = MOMENTS.flatMap((moment) => [nextOf(moment), ...comesAfter(moment).map((each) => each.moment)]);
    expect(new Set(['start', ...reached].filter((moment) => moment !== null))).toEqual(new Set(MOMENTS));
  });

  it('takes an early press past what would have come by itself', () => {
    const begun = press(START);
    for (const { moment } of comesAfter(begun.at)) expect(press(play(begun, { kind: 'by-itself', moment })).at).toBe('asks');
    expect(press(begun).at).toBe('asks');
  });

  it('keeps the large words while the app goes on by itself', () => {
    const begun = press(START);
    expect(play(begun, { kind: 'by-itself', moment: 'waits' })).toEqual({ at: 'waits', by: 'by-itself', headline: { of: 'begins', isJump: false } });
  });

  it('opens each step where the visitor asked, with words that fit whoever did not play up to it', () => {
    for (const [index, step] of STEPS.entries()) {
      const jumped = play({ at: 'conflict', by: 'press', headline: { of: 'conflict', isJump: false } }, { kind: 'jump', step });
      expect(jumped.at).toBe(OPENS_AT[step]);
      expect(stepOf(jumped.at)).toBe(index);
      expect(jumped.headline.of).toBe(toldOf(jumped.at));
    }
    expect(play(START, { kind: 'jump', step: 'answer' }).headline.isJump).toBe(true);
    expect(play(START, { kind: 'jump', step: 'handOff' })).toEqual(START);
  });

  it('asks for a press only when the app has come to rest', () => {
    expect(MOMENTS.filter((moment) => !isVisitorsTurn(moment))).toEqual(['begins', 'searches', 'edits', 'allowed', 'end']);
  });

  it('stays at the end', () => {
    const end: Played = { at: 'end', by: 'press', headline: { of: 'end', isJump: false } };
    expect(press(end)).toBe(end);
  });
});

describe('the pictures ahead', () => {
  it('fetches what the next three presses show, soonest first, and nothing past the end', () => {
    expect(picturesAhead('wide', 'start')).toEqual(['wide-begins', 'wide-searches', 'wide-edits', 'wide-waits', 'wide-asks', 'wide-allowed', 'wide-finished']);
    expect(picturesAhead('phone', 'payments')).toEqual(['phone-branches', 'phone-lifted', 'phone-over', 'plate', 'phone-conflict', 'phone-cancelled']);
    expect(picturesAhead('wide', 'end')).toEqual([]);
  });
});
