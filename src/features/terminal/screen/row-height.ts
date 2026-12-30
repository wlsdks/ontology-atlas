import type { LineSpacing } from '@/shared/lib/preferences/terminal-preferences';

/** A row's share of the letters' size: 14px D2Coding stands on 20px. A font taller than its row keeps its own height. */
const ROW_PER_SIZE: Readonly<Record<LineSpacing, number>> = { tight: 1.15, normal: 1.43, wide: 1.64 };

/**
 * The library's `lineHeight` that gives a row of whole device pixels. It rounds a letter's height up and the
 * row down, so half a pixel is added for the second rounding to take away.
 */
export function lineHeightOf(letterHeight: number, fontSize: number, pixelRatio: number, spacing: LineSpacing): number {
  const row = Math.round(fontSize * ROW_PER_SIZE[spacing] * pixelRatio);
  return Math.max(1, (row + 0.5) / Math.ceil(letterHeight * pixelRatio));
}

/** The row the library makes of it, in device pixels. */
export const rowHeightOf = (letterHeight: number, fontSize: number, pixelRatio: number, spacing: LineSpacing): number =>
  Math.floor(Math.ceil(letterHeight * pixelRatio) * lineHeightOf(letterHeight, fontSize, pixelRatio, spacing));

let paper: CanvasRenderingContext2D | null = null;

/** What the library measures for a letter in a CSS font. */
export function letterOf(font: string): { readonly width: number; readonly height: number } {
  paper ??= document.createElement('canvas').getContext('2d')!;
  paper.font = font;
  const { width, fontBoundingBoxAscent, fontBoundingBoxDescent } = paper.measureText('W');
  return { width, height: fontBoundingBoxAscent + fontBoundingBoxDescent };
}

/** Linux draws only some sizes; 14.015625px came out as 14px does, 14.03125px larger. */
const STEP = 1 / 64;
const MOST_STEPS = 8;

/**
 * The size to ask for so that a letter gets its whole pixels. Linux measures 14px D2Coding as 6.99997 wide,
 * and the library rounds that down: every cell would be a pixel too narrow.
 */
export function wholeLetterSize(fontSize: number, pixelRatio: number, widthAt: (size: number) => number): number {
  const pixels = widthAt(fontSize) * pixelRatio;
  const whole = Math.ceil(pixels);
  if (whole === pixels || whole - pixels > 0.001) return fontSize;
  for (let step = 1; step <= MOST_STEPS; step += 1) {
    const size = fontSize + step * STEP;
    if (widthAt(size) * pixelRatio >= whole) return size;
  }
  return fontSize;
}
