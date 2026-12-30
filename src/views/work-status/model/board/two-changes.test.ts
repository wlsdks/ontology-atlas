import { describe, expect, it } from 'vitest';

import type { FileText, Row } from '@/shared/contract/work-changes';

import { canBeAlike, placesOf, verdictOf } from './two-changes';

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

  it('calls nothing alike that the page does not have to the letter', () => {
    const kinds = (here: Row[], there: Row[]) => placesOf(here, there).map(({ is }) => is);
    const long = (cut: number) => rowsOf('-a', '+A').map((row): Row => (row.kind === 'line' ? { ...row, line: { ...row.line, cut } } : row));
    const unended = rowsOf('-a', '+A').map((row): Row => (row.kind === 'line' ? { ...row, line: { ...row.line, end: 'no-newline' } } : row));
    expect(kinds(rowsOf('-a', '+PASSWORD=••••'), rowsOf('-a', '+PASSWORD=••••')), 'two secrets').toEqual(['both']);
    expect(kinds(long(9), long(9)), 'two lines that were cut').toEqual(['both']);
    expect(kinds(rowsOf('-a', '+A'), unended), 'another line end').toEqual(['both']);
    expect(placesOf(rowsOf('-a'), rowsOf('-a'), false).map(({ is }) => is), 'one emptied, one deleted').toEqual(['both']);
  });

  it('takes the rows for the text only where both are text, and both files are there or both gone', () => {
    const file = (kind: 'edited' | 'deleted', encoding: 'utf8' | 'not-utf8' = 'utf8') => ({ how: { kind }, shows: { kind: 'rows', encoding, rows: [] } }) as unknown as FileText;
    expect(canBeAlike(file('edited'), file('edited'))).toBe(true);
    expect(canBeAlike(file('deleted'), file('deleted'))).toBe(true);
    expect(canBeAlike(file('edited'), file('deleted'))).toBe(false);
    expect(canBeAlike(file('edited'), file('edited', 'not-utf8'))).toBe(false);
  });

  it('says in one word how the two stand', () => {
    const says = (here: string[], there: string[]) => verdictOf(placesOf(rowsOf(...here), rowsOf(...there)));
    const both = ['-a', '+A', ' b', ' c'];
    expect(says(both, ['-a', '+other', ' b', ' c'])).toBe('same');
    expect(says(both, both)).toBe('alike');
    expect(says(both, [' a', ' b', '-c'])).toBe('apart');
    expect(says(both, ['-a', '+A', ' b', '-c'])).toBe('apartAndAlike');
  });

  it('takes two files both made new as one place', () => {
    expect(drawn(rowsOf('+a', '+b'), rowsOf('+a', '+c')).map(([is]) => is)).toEqual(['both']);
  });
});
