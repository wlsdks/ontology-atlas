import { afterEach, expect, it } from 'vitest';

import { bothStandFrom, FIRST_CHOICE, keepChoice, narrowed, openPanels, pressed, readChoice } from './panels';

afterEach(() => localStorage.clear());

it('gives both panels a window of 1288 at the usual letters, and a wider one to wider letters', () => {
  expect(bothStandFrom(7)).toBe(1288);
  expect(bothStandFrom(8)).toBe(1368);
});

it('folds each panel by itself in a wide window', () => {
  const folded = pressed(FIRST_CHOICE, true, 'list');
  expect(openPanels(folded, true)).toEqual({ list: false, result: true });
  expect(openPanels(pressed(folded, true, 'result'), true)).toEqual({ list: false, result: false });
});

it('stands one panel at a time in a narrow window, and leaves the wide choice as it was', () => {
  const result = pressed(FIRST_CHOICE, false, 'result');
  expect(openPanels(result, false)).toEqual({ list: false, result: true });
  expect(openPanels(pressed(result, false, 'result'), false)).toEqual({ list: false, result: false });
  expect(openPanels(result, true)).toEqual({ list: true, result: true });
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
