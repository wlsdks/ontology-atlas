import { describe, expect, it } from 'vitest';
import { composite, contrastRatio, parseColor } from '../../../scripts/lib/design/contrast.mjs';
import { readGlobalCss } from '../../../scripts/lib/design/global-css.mjs';

/** Status, source and paper inks against the grounds they are drawn on, from the `@theme` tokens. */

const THEME = readGlobalCss().match(/@theme(?:\s+static)?\s*\{([^}]*)\}/)?.[1] ?? '';

/** The colour a token paints, following `var()` aliases. */
function color(name: string): number[] {
  const value = THEME.match(new RegExp(`${name}\\s*:\\s*([^;]+);`))?.[1].trim();
  if (!value) throw new Error(`${name} is not in the @theme block of globals.css`);
  const alias = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  const parsed = alias ? color(alias) : parseColor(value);
  if (!parsed) throw new Error(`cannot read ${name}: ${value} as a colour`);
  return parsed as number[];
}

/** WCAG 1.4.3 for text at small sizes, 1.4.11 for a mark such as a bar segment or a dot. */
const TEXT = 4.5;
const MARK = 3;

const LICENSED: ReadonlyArray<{ inks: string[]; grounds: string[]; floor: number }> = [
  { inks: ['status-success', 'status-warning', 'status-paused', 'status-danger', 'danger-text', 'danger-text-strong'], grounds: ['canvas', 'elevated', 'frame'], floor: TEXT },
  {
    inks: ['source-page', 'source-partial', 'source-review', 'source-checking', 'source-unreadable', 'source-none', 'source-complete'],
    grounds: ['canvas', 'panel', 'elevated', 'frame'],
    floor: MARK,
  },
  // The words a `Sheet` writes: the format on the source paper, and a page's source tab on the canvas.
  { inks: ['text-tertiary'], grounds: ['paper-source', 'frame'], floor: TEXT },
  { inks: ['text-secondary'], grounds: ['canvas'], floor: TEXT },
];

const ROWS = LICENSED.flatMap(({ inks, grounds, floor }) =>
  inks.flatMap((ink) => grounds.map((ground) => ({ ink: `--color-${ink}`, ground: `--color-${ground}`, floor }))));

describe('signal and paper inks on the dark grounds', () => {
  it.each(ROWS)('$ink is >= $floor:1 on $ground', ({ ink, ground, floor }) => {
    const paper = color(ground);
    expect(contrastRatio(composite(color(ink), paper), paper)).toBeGreaterThanOrEqual(floor);
  });
});
