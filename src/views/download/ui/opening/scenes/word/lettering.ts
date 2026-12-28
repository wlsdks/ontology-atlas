import { FONT_WEIGHT } from '@/shared/ui/tokens/font-weight';
import { context, offscreen } from '../light';

export interface Lettering {
  canvas: HTMLCanvasElement;
  /** The width of the letters, and the empty margin left on each side of them. */
  advance: number;
  pad: number;
  /** Where the letters' ink begins and ends, from the canvas's top. */
  head: number;
  foot: number;
}

/** One line as it is to be set. `family` is the page's own, which differs by language. */
export interface Line {
  text: string;
  family: string;
  /** The space added between letters, as a share of their size. */
  tracking: number;
}

function setFont(paint: CanvasRenderingContext2D, { family, tracking }: Line, size: number) {
  paint.font = `${FONT_WEIGHT.strong} ${size}px ${family}`;
  paint.letterSpacing = `${tracking * size}px`;
}

/** The width a line takes at a size, with the tracking the browser counts after its last letter. */
export function lineWidth(line: Line, size: number): number {
  const paint = context(offscreen(1, 1));
  setFont(paint, line, size);
  return paint.measureText(line.text).width;
}

/** Draws one line of heavy letters as a picture, `dpr` device pixels to one of the page's. */
export function drawLine(line: Line, size: number, dpr: number, color: string, edge = 0): Lettering {
  // The tracking after the last letter is no ink.
  const advance = lineWidth(line, size) - line.tracking * size;
  const pad = size * 0.12;
  const canvas = offscreen((advance + 2 * pad) * dpr, size * 1.3 * dpr);
  const paint = context(canvas);
  paint.scale(dpr, dpr);
  setFont(paint, line, size);
  paint.textBaseline = 'alphabetic';
  paint.fillStyle = color;
  if (edge > 0) {
    paint.strokeStyle = color;
    paint.lineWidth = edge;
    paint.lineJoin = 'round';
    paint.strokeText(line.text, pad, size);
  }
  paint.fillText(line.text, pad, size);
  const { head, foot } = inkRows(canvas);
  return { canvas, advance, pad, head: head / dpr, foot: foot / dpr };
}

/** The first and last rows that hold ink, looked for in every fourth column. */
function inkRows(canvas: HTMLCanvasElement): { head: number; foot: number } {
  const { data, width, height } = context(canvas).getImageData(0, 0, canvas.width, canvas.height);
  const holdsInk = (row: number) => {
    for (let column = 0; column < width; column += 4) if (data[(row * width + column) * 4 + 3]! > 120) return true;
    return false;
  };
  let head = 0;
  while (head < height - 1 && !holdsInk(head)) head += 1;
  let foot = height - 1;
  while (foot > head && !holdsInk(foot)) foot -= 1;
  return { head, foot };
}

/** The same picture, softer and softer: each step halves it and lets it spread. */
export function soften(picture: HTMLCanvasElement, steps: number): HTMLCanvasElement[] {
  const softer = [picture];
  for (let step = 0; step < steps; step += 1) {
    const last = softer[step]!;
    const next = offscreen(Math.max(8, last.width / 2), Math.max(4, last.height / 2));
    const paint = context(next);
    paint.imageSmoothingQuality = 'high';
    paint.drawImage(last, 0, 0, next.width, next.height);
    softer.push(next);
  }
  return softer;
}
