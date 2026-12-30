import { describe, expect, it } from 'vitest';

import type { Row } from '@/shared/contract/work-changes';

import { placesOf } from './two-changes';

/** Drawn as ` same`, `+added`, `-removed`; `~3` leaves three unchanged rows out. */
function rowsOf(...drawing: string[]): Row[] {
  let [before, after] = [0, 0];
  return drawing.map((each): Row => {
    const text = each.slice(1);
    if (each[0] === '~') {
      before += Number(text);
      after += Number(text);
      return { kind: 'gap', rows: Number(text) };
    }
    const change = each[0] === '+' ? 'added' : each[0] === '-' ? 'removed' : 'same';
    return { kind: 'line', line: { text, cut: null, end: 'lf', change, before: change === 'added' ? null : (before += 1), after: change === 'removed' ? null : (after += 1) } };
  });
}

const drawn = (here: Row[], there: Row[]) => placesOf(here, there).map((place) => [place.is, place.here.map(({ text }) => text).join(' '), place.there.map(({ text }) => text).join(' ')]);

describe('the places two changes of one file stand in', () => {
  it('lays two changes of one line beside each other, each with the lines around it', () => {
    expect(drawn(rowsOf(' a', ' b', ' c', '-d', '+D', ' e'), rowsOf(' a', ' b', ' c', '-d', '+dd', ' e'))).toEqual([['both', 'b c d D e', 'b c d dd e']]);
  });

  it('keeps changes apart that an unchanged line stands between, and joins those that touch', () => {
    expect(drawn(rowsOf('-a', '+A', ' b', ' c'), rowsOf(' a', ' b', '-c', '+C')).map(([is]) => is)).toEqual(['here', 'there']);
    expect(drawn(rowsOf('-a', '+A', ' b', ' c'), rowsOf(' a', '-b', '+B', ' c')).map(([is]) => is)).toEqual(['both']);
    expect(drawn(rowsOf(' a', '+new', ' b'), rowsOf(' a', '+other', ' b')).map(([is]) => is)).toEqual(['both']);
  });

  it('says when both made the same of it, and not when only the new lines are alike', () => {
    expect(drawn(rowsOf(' a', '-b', '+B'), rowsOf(' a', '-b', '+B')).map(([is]) => is)).toEqual(['alike']);
    expect(drawn(rowsOf(' a', '-b', '+B', ' c'), rowsOf(' a', '-b', '-c', '+B')).map(([is]) => is)).toEqual(['both']);
  });

  it('counts the rows that were left out', () => {
    expect(drawn(rowsOf(' a', '~40', ' x', '-y', '+Y'), rowsOf('~41', ' x', '-y', '+why'))).toEqual([['both', 'x y Y', 'x y why']]);
  });

  it('joins one long change with every one it reaches', () => {
    expect(drawn(rowsOf('-a', '-b', '-c', '-d'), rowsOf('-a', '+A', ' b', ' c', '-d', '+D')).map(([is]) => is)).toEqual(['both']);
  });

  it('takes two files both made new as one place', () => {
    expect(drawn(rowsOf('+a', '+b'), rowsOf('+a', '+c')).map(([is]) => is)).toEqual(['both']);
  });
});
