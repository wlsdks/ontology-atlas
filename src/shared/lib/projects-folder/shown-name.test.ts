import { expect, it } from 'vitest';

import { shownName, shownPath } from './shown-name';

it('shows a mark that turns or hides letters as a box, and leaves other text as it is', () => {
  expect(shownName('safe\u202Egpj.exe')).toBe('safe▯gpj.exe');
  expect(shownName('a\nb\u200Bc\u0007')).toBe('a▯b▯c▯');
  expect(shownName('<b>&amp; 가게 🛒')).toBe('<b>&amp; 가게 🛒');
  expect(shownName('가게'.normalize('NFD'))).toBe('가게');
});

it.each([0x3164, 0x115f, 0x1160, 0xffa0, 0x034f, 0x180e, 0x2028, 0x2029, 0x2800, 0xe0041])('shows U+%s, which draws nothing, as a box, so two names never look the same', (mark) => {
  expect(shownName(`shop${String.fromCodePoint(mark)}`)).toBe('shop▯');
});

it('keeps the joiners that scripts and emoji are written with', () => {
  expect(shownName('👩‍💻 نامه\u200Cای')).toContain('👩‍💻 نامه\u200Cای');
});

it('keeps a name that is read from the right from turning what stands beside it', () => {
  expect(shownName('חנות')).toBe('\u2068חנות\u2069');
});

it('shortens a long path in its middle, and leaves a short one whole', () => {
  expect(shownPath('~/work/clients/2026/bistro')).toBe('~/…/2026/bistro');
  expect(shownPath('/private/tmp/a/b/walkdev')).toBe('/private/…/b/walkdev');
  for (const whole of ['~/dev', '~/dev/a/b', '/Volumes/T7/dev', 'old-laptop']) expect(shownPath(whole)).toBe(whole);
});
