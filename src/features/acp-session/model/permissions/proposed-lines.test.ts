import { expect, it } from 'vitest';

import { lastBreakOf, proposedLines } from './proposed-lines';

const drawn = (before: string | null, after: string) =>
  proposedLines({ before, after }).map(({ kind, pieces }) => `${kind} ${pieces.map(({ text }) => text).join('')}`.trim());

it('puts what goes before what comes, with three unchanged lines around and a gap between two places', () => {
  const lines = Array.from({ length: 20 }, (_, index) => `line ${index}`);
  const next = lines.with(1, 'first change').with(18, 'second change');
  expect(drawn(lines.join('\n'), next.join('\n'))).toEqual([
    'same line 0', 'removed line 1', 'added first change', 'same line 2', 'same line 3', 'same line 4',
    'gap',
    'same line 15', 'same line 16', 'same line 17', 'removed line 18', 'added second change', 'same line 19',
  ]);
});

it('draws every line of a file whose present text the agent did not tell, and of one too long to align', () => {
  expect(drawn(null, 'a\nb\n')).toEqual(['added a', 'added b']);
  const long = (word: string) => Array.from({ length: 3500 }, (_, index) => `${word} ${index}`).join('\n');
  expect(drawn(long('old'), long('new'))).toHaveLength(7000);
});

it('spells out a letter that would hide or reorder what is read', () => {
  expect(drawn('', 'ok\u202Eko')).toEqual([String.raw`added ok\u{202e}ko`]);
});

it('never draws nothing for a change of line ends alone', () => {
  expect(drawn('x #\n', 'x #')).toEqual(['same x #', 'removed']);
  expect(drawn('a\r\nb', 'a\nb')).toEqual([String.raw`removed a\u{d}`, 'added a', 'same b']);
  expect(drawn('a\r\nb\r\n', 'a\r\nc\r\n')).toEqual(['same a', 'removed b', 'added c']);
  expect([lastBreakOf({ before: 'x\n', after: 'x' }), lastBreakOf({ before: 'x', after: 'y\n' }), lastBreakOf({ before: 'x\n', after: '' })]).toEqual(['goes', 'comes', null]);
});
