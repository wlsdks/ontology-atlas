import { expect, it } from 'vitest';

import { coveredRows, rowsKept, takesWholePlace, textHeight } from './cover';

const sizes = { head: 40, foot: 14, rowHeight: 18, rows: 46 };

it('covers what the file needs in whole rows and leaves ten, or twenty-two where a question may stand or come', () => {
  expect(coveredRows({ ...sizes, body: 198, keep: rowsKept(false) })).toBe(14);
  expect(coveredRows({ ...sizes, body: 9000, keep: rowsKept(false) })).toBe(36);
  expect(coveredRows({ ...sizes, body: 9000, keep: rowsKept(true) })).toBe(24);
  expect(coveredRows({ ...sizes, body: 9000, rows: 12, keep: rowsKept(true) }), 'the head and a line stay').toBe(4);
});

it('shows whole lines of a long file: 33 and 21 at 1440 x 900, 23 and 11 at 1040 x 720', () => {
  const lines = (rows: number, mayBeAsked: boolean) => textHeight(coveredRows({ ...sizes, rows, body: 9000, keep: rowsKept(mayBeAsked) }) * 18, 40, 14, 18) / 18;
  expect([lines(46, false), lines(46, true), lines(36, false), lines(36, true)]).toEqual([33, 21, 23, 11]);
});

it('takes the whole place of a low terminal, unless what is asked leaves ten rows of it in sight', () => {
  const question = { head: 50, body: 150, foot: 62, rowHeight: 20, keep: rowsKept(false) };
  expect(takesWholePlace({ ...question, rows: 11 })).toBe(true);
  expect(takesWholePlace({ ...question, body: 20, head: 20, foot: 20, rows: 14 })).toBe(false);
  expect(takesWholePlace({ ...question, body: 9000, rows: 33 })).toBe(false);
});
