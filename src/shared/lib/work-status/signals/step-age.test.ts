import { describe, expect, it } from 'vitest';
import { roundAgeOf, stepAgeOf } from './step-age';

const START = 1_795_300_000_000;
const S = 1000;
const MIN = 60 * S;

describe('stepAgeOf', () => {
  it('counts seconds only in an active first minute, then whole minutes, then hours', () => {
    expect(stepAgeOf(START, START + 19 * S, 'active').text).toEqual({ key: 'age.seconds', values: { seconds: 19 } });
    expect(stepAgeOf(START, START + 77 * S, 'active').text).toEqual({ key: 'age.minutes', values: { minutes: 1 } });
    expect(stepAgeOf(START, START + 26 * MIN + 59 * S, 'active').text).toEqual({ key: 'age.minutes', values: { minutes: 26 } });
    expect(stepAgeOf(START, START + 2 * 60 * MIN + 5 * MIN + 30 * S, 'active').text).toEqual({ key: 'age.hours', values: { hours: 2, minutes: 5 } });
    expect(stepAgeOf(START, START + 12_500, 'active').nextChangeAtMs).toBe(START + 13 * S);
    expect(stepAgeOf(START, START + 77 * S, 'active').nextChangeAtMs).toBe(START + 2 * MIN);
    expect(stepAgeOf(START, START + 20 * S, 'noSign').text).toEqual({ key: 'age.minutes', values: { minutes: 1 } });
  });

  it('changes at most once a minute from 66 s with no new sign, on a counted fake clock', () => {
    const changes: number[] = [];
    let shown = '';
    // Every second from 66 s to 30 min, as a page that redraws each second would.
    for (let at = START + 66 * S; at <= START + 30 * MIN; at += S) {
      const age = stepAgeOf(START, at, at - START >= 10 * MIN ? 'quiet' : 'noSign');
      const text = JSON.stringify(age.text);
      if (text !== shown) {
        changes.push(at);
        shown = text;
      }
      expect(age.text.key).toBe('age.minutes');
      expect(age.nextChangeAtMs - at).toBeLessThanOrEqual(MIN);
    }
    // The first entry is the time first shown at 66 s; every change after it is a minute apart.
    for (let index = 2; index < changes.length; index += 1) expect(changes[index] - changes[index - 1]).toBe(MIN);
    expect(changes).toHaveLength(30);
    expect(stepAgeOf(START, START + 66 * S, 'noSign').text).toEqual({ key: 'age.minutes', values: { minutes: 1 } });
  });

  it('shows hours and minutes past an hour whatever the activity', () => {
    expect(stepAgeOf(START, START + 26 * 60 * MIN, 'quiet').text).toEqual({ key: 'age.hours', values: { hours: 26, minutes: 0 } });
  });

  it('reads a start after now as zero', () => {
    expect(stepAgeOf(START + S, START, 'active').text).toEqual({ key: 'age.seconds', values: { seconds: 0 } });
  });
});

it('says about how long ago in one unit, up to days', () => {
  const at = (minutes: number) => roundAgeOf(START, START + minutes * MIN);
  expect(at(0.9)).toBeNull();
  expect([at(59), at(119), at(24 * 60 - 1), at(49 * 60)]).toEqual([
    { key: 'age.minutes', values: { minutes: 59 } },
    { key: 'age.hours', values: { hours: 1, minutes: 0 } },
    { key: 'age.hours', values: { hours: 23, minutes: 0 } },
    { key: 'age.days', values: { days: 2 } },
  ]);
});
