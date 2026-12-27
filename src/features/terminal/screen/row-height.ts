import type { LineSpacing } from '@/shared/lib/preferences/terminal-preferences';

/** A row's share of the letters' size: 14px D2Coding stands on 18px. A font taller than its row keeps its own height. */
const ROW_PER_SIZE: Readonly<Record<LineSpacing, number>> = { tight: 1.15, normal: 1.29, wide: 1.5 };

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

/** The next size Linux draws: it takes a font's size in 64ths of a pixel. */
const NEXT_SIZE = 1 / 64;

/**
 * The size to ask for so that a letter gets its whole pixels. Linux measures 14px D2Coding as 6.99997 wide,
 * and the library rounds that down: every cell would be a pixel too narrow.
 */
export function wholeLetterSize(letterWidth: number, fontSize: number, pixelRatio: number): number {
  const pixels = letterWidth * pixelRatio;
  const whole = Math.ceil(pixels);
  return whole > pixels && whole - pixels < 0.001 ? fontSize + NEXT_SIZE : fontSize;
}
