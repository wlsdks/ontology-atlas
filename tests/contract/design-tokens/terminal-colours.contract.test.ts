import { describe, expect, it } from 'vitest';

import { composite, contrastRatio, parseColor } from '../../../scripts/lib/design/contrast.mjs';
import { readGlobalCss } from '../../../scripts/lib/design/global-css.mjs';

const css = readGlobalCss();

function valueOf(name: string): string {
  const value = new RegExp(`${name}:\\s*([^;]+);`).exec(css)?.[1]?.trim();
  if (!value) throw new Error(`${name} is not declared`);
  const alias = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  return alias ? valueOf(alias) : value;
}

const colour = (name: string) => parseColor(valueOf(`--terminal-${name}`));
const ground = colour('background');
const ratio = (ink: string, under = ground) => contrastRatio(composite(colour(ink), under), under);

const HUES = ['red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
/** Black is left out: programs use it as a ground, and the library lifts text drawn in it to 4.5. */
const INKS = [...HUES, ...HUES.map((hue) => `bright-${hue}`), 'bright-black'];

describe('terminal colours', () => {
  it("stand on the app's raised surface, with text readable for hours", () => {
    expect(valueOf('--terminal-background')).toBe(valueOf('--color-elevated'));
    expect(ratio('foreground')).toBeGreaterThanOrEqual(11);
    expect(ratio('foreground')).toBeLessThanOrEqual(14);
  });

  it.each(INKS)('%s is readable as text on the ground', (ink) => {
    expect(ratio(ink)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps text readable on a selection and on every match', () => {
    for (const under of ['selection-background', 'selection-inactive-background', 'find']) {
      expect(ratio('foreground', colour(under)), under).toBeGreaterThanOrEqual(4.5);
    }
    expect(ratio('find-current-ink', colour('find-current'))).toBeGreaterThanOrEqual(4.5);
  });

  it('draws the current match brighter than the others', () => {
    expect(ratio('find-current')).toBeGreaterThan(ratio('find') * 1.5);
  });
});
