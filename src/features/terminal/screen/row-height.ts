/** A row's share of the letters' size: 14px D2Coding stands on 18px. A font taller than its row keeps its own height. */
const ROW_PER_SIZE = 1.29;

/**
 * The library's `lineHeight` that gives a row of whole device pixels. It rounds a letter's height up and the
 * row down, so half a pixel is added for the second rounding to take away.
 */
export function lineHeightOf(letterHeight: number, fontSize: number, pixelRatio: number): number {
  const row = Math.round(fontSize * ROW_PER_SIZE * pixelRatio);
  return Math.max(1, (row + 0.5) / Math.ceil(letterHeight * pixelRatio));
}

let paper: CanvasRenderingContext2D | null = null;

/** The height the library measures for a letter in a CSS font. */
export function letterHeightOf(font: string): number {
  paper ??= document.createElement('canvas').getContext('2d')!;
  paper.font = font;
  const { fontBoundingBoxAscent, fontBoundingBoxDescent } = paper.measureText('W');
  return fontBoundingBoxAscent + fontBoundingBoxDescent;
}
