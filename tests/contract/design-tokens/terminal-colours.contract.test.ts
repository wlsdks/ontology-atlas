import { describe, expect, it } from 'vitest';

import { contrastRatio, parseColor } from '../../../scripts/lib/design/contrast.mjs';
import { readGlobalCss } from '../../../scripts/lib/design/global-css.mjs';
import { THEME_COLOURS, type TerminalTheme } from '@/widgets/terminal/screen/look';
import { DARK, LIGHT } from '@/widgets/terminal/screen/test-themes.fixture';

const css = readGlobalCss();

function valueOf(token: string): string {
  const value = new RegExp(`${token}:\\s*([^;]+);`).exec(css)?.[1]?.trim();
  if (!value) throw new Error(`${token} is not declared`);
  const alias = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  return alias ? valueOf(alias) : value;
}

const tokenOf = (name: string) => `--terminal-${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
const ATLAS = { name: 'atlas', colours: Object.fromEntries(THEME_COLOURS.map((name) => [name, valueOf(tokenOf(name))])) } as TerminalTheme;

const ratio = (ink: string, ground: string) => contrastRatio(parseColor(ink), parseColor(ground));

/** What is hard to read in a theme. The library lifts a program's own colours to 4.5, so these are the theme's to get right. */
function faults({ colours }: TerminalTheme): string[] {
  const { background, foreground, find, findCurrent, findCurrentInk, selectionBackground, selectionInactiveBackground } = colours;
  const isDark = ratio('#ffffff', background) > ratio('#000000', background);
  // Programs use the colours nearest the ground as a ground of their own, never as ink.
  const grounds = new Set(isDark ? ['black'] : ['white', 'brightWhite']);
  const notInk = new Set(['background', 'cursorAccent', 'find', 'findCurrent', 'findCurrentInk', 'selectionBackground', 'selectionInactiveBackground', ...grounds]);
  const pairs = [
    ...THEME_COLOURS.filter((name) => !notInk.has(name)).map((name) => [`${name} on the ground`, colours[name], background, 4.5] as const),
    ['text on the ground', foreground, background, 11],
    ['text on a selection', foreground, selectionBackground, 4.5],
    ['text on an inactive selection', foreground, selectionInactiveBackground, 4.5],
    ['text on a match', foreground, find, 4.5],
    ['text on the current match', findCurrentInk, findCurrent, 4.5],
    ['the current match among the others', findCurrent, find, 1.8],
  ] as const;
  const found = pairs.filter(([, ink, ground, least]) => ratio(ink, ground) < least).map(([what, ink, ground]) => `${what}: ${ratio(ink, ground).toFixed(2)}`);
  return [...found, ...THEME_COLOURS.filter((name) => !/^#[\da-f]{6}$/.test(colours[name])).map((name) => `${name} is not #rrggbb`)];
}

describe('terminal colours', () => {
  it.each([ATLAS, DARK, LIGHT])('can be read for hours in the $name theme', (theme) => {
    expect(faults(theme)).toEqual([]);
  });

  it('names a colour too faint to read', () => {
    expect(faults({ ...DARK, colours: { ...DARK.colours, blue: '#2a4a6a' } })).toEqual(['blue on the ground: 1.95']);
  });

  it("stands on the app's raised surface, softer than white", () => {
    expect(ATLAS.colours.background).toBe(valueOf('--color-elevated'));
    expect(ratio(ATLAS.colours.foreground, ATLAS.colours.background)).toBeLessThanOrEqual(14);
  });
});
