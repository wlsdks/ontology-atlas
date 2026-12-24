import { describe, expect, it } from 'vitest';

import { isBehindLabel, blankKey, copiedText, countCases, resultLines } from './result-text';

const changed = (now: string, was: string) => resultLines(now, was).flat().filter((piece) => piece.changed).map((piece) => piece.text.trim());

describe('the words of a result that an earlier one did not have', () => {
  it('are the new ones only, not a blank and not what moved along', () => {
    expect(changed('Cards: 15,000\nTax: included\n[[shop name]]', 'Cards: 15,000\nTax: [[tax]]\n[[shop]]')).toEqual(['included']);
    expect(changed('a b c', 'a b c')).toEqual([]);
    expect(changed('one two three four five six', 'three one four five six')).toEqual(['two three']);
  });

  it('stand in one mark while they are side by side, which ends at its last letter', () => {
    const pieces = (now: string, was: string) => resultLines(now, was).flat().map((piece) => `${piece.changed ? '*' : ''}${piece.text}`);
    expect(pieces('over three orders get ten percent off the cards', '[[who]] get ten percent off the cards')).toEqual(['*over three orders', ' get ten percent off the cards']);
    expect(pieces('pay new [[fee]] now to us all', 'pay [[fee]] to us all')).toEqual(['pay ', '*new', ' ', '[[fee]]', ' ', '*now', ' to us all']);
  });

  it('are only the new figures once more than a third is written anew', () => {
    expect(changed('Thanks for coming back. Total: 28,000', 'Hello. The sum is 31,500')).toEqual(['28,000']);
    expect(changed('We ask 31,500 for it', 'Hello. The sum is 31,500.')).toEqual([]);
  });

  it('are words in a language written without spaces too', () => {
    const marks = changed('\u5408\u8a08\u306f500\u5186\u3067\u3059', '\u5408\u8a08\u306f300\u5186\u3067\u3059');
    expect(marks.join('')).toBe('500');
  });
});

it('cuts a text into its lines and keeps an empty one', () => {
  expect(resultLines('a [[b c]]\n\nd', null).map((line) => line.map((piece) => piece.blank ?? piece.text))).toEqual([['a ', 'b c'], [], ['d']]);
});

it('knows one blank by its name however it is written', () => {
  expect(blankKey(' \uB2E8\uACE8_\uD560\uC778 '.normalize('NFD'))).toBe(blankKey('\uB2E8\uACE8  \uD560\uC778'));
});

it('copies what stands in a blank, and its name where nothing does', () => {
  expect(copiedText('[[Name]]: [[due_day]]', (key) => (key === 'name' ? 'Kim' : null))).toBe('Kim: [due day]');
});

it.each([
  ['Delivery: ', '', true],
  ['\uD560\uC778:', '', true],
  ['Regulars (', ') get 10%', true],
  ['Price:', ', tax included', true],
  ['Hello ', '', false],
  ['Fee: ', ' won', false],
])('a blank behind "%s" and before "%s" is named by its label: %s', (before, after, is) => {
  expect(isBehindLabel(before, after)).toBe(is);
});

it('counts cases by the empty lines between them', () => {
  expect(countCases('a\nb\n\n \n\nc\r\n\r\nd\n')).toBe(3);
  expect(countCases(' \n\n')).toBe(0);
});
