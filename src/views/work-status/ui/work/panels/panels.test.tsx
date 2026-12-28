import { afterEach, expect, it } from 'vitest';

import { bothStandFrom, FIRST_CHOICE, keepChoice, narrowed, openPanels, pressed, readChoice, roomIn } from './panels';

afterEach(() => localStorage.clear());

it('gives both panels a window of 1316 at the usual letters, and a wider one to wider letters or a wider rail', () => {
  expect(bothStandFrom(7, 52)).toBe(1316);
  expect(bothStandFrom(8, 52)).toBe(1396);
  expect(bothStandFrom(7, 64)).toBe(1328);
});

it('keeps 36 root letters for the middle: large text folds one panel, larger text both', () => {
  const at = (width: number, rem: number) => roomIn(width, { cell: 7, rem, rail: 52 });
  expect([at(1315, 16), at(1316, 16), at(1040, 16)]).toEqual(['one', 'both', 'one']);
  expect([at(1512, 24), at(1512, 32)]).toEqual(['one', 'none']);
  expect(openPanels(FIRST_CHOICE, 'none')).toEqual({ list: false, result: false });
  expect(openPanels(FIRST_CHOICE, 'none', 'result')).toEqual({ list: false, result: true });
});

it('folds each panel by itself in a wide window', () => {
  const folded = pressed(FIRST_CHOICE, true, 'list');
  expect(openPanels(folded, 'both')).toEqual({ list: false, result: true });
  expect(openPanels(pressed(folded, true, 'result'), 'both')).toEqual({ list: false, result: false });
});

it('stands one panel at a time in a narrow window, and leaves the wide choice as it was', () => {
  const result = pressed(FIRST_CHOICE, false, 'result');
  expect(openPanels(result, 'one')).toEqual({ list: false, result: true });
  expect(openPanels(pressed(result, false, 'result'), 'one')).toEqual({ list: false, result: false });
  expect(openPanels(result, 'both')).toEqual({ list: true, result: true });
});

it('keeps the list before the result as a window becomes narrow', () => {
  expect(narrowed(FIRST_CHOICE).narrow).toBe('list');
  expect(narrowed({ wide: { list: false, result: true }, narrow: 'list' }).narrow).toBe('result');
  expect(narrowed({ wide: { list: false, result: false }, narrow: 'list' }).narrow).toBe('none');
});

it('comes back as it was left, and opens both where what was kept cannot be read', () => {
  const left = pressed(FIRST_CHOICE, true, 'result');
  keepChoice(left);
  expect(readChoice()).toEqual(left);
  localStorage.setItem('work-panels', '{"wide":{"list":"yes"}}');
  expect(readChoice()).toEqual(FIRST_CHOICE);
});
