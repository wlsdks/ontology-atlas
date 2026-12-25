import { expect, it } from 'vitest';

import { shownName } from './shown-name';

it('shows a mark that turns or hides letters as a box, and leaves other text as it is', () => {
  expect(shownName('safe\u202Egpj.exe')).toBe('safe▯gpj.exe');
  expect(shownName('a\nb\u200Bc\u0007')).toBe('a▯b▯c▯');
  expect(shownName('<b>&amp; 가게 🛒')).toBe('<b>&amp; 가게 🛒');
  expect(shownName('가게'.normalize('NFD'))).toBe('가게');
});
