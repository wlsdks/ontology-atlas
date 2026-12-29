/** The form of one line of code: the letters before its first and before its end. */
export type LineForm = readonly [indent: number, end: number];

/** `shapes` holds two numbers for each line. */
export function lineForms(shapes: readonly number[]): LineForm[] {
  const forms: LineForm[] = [];
  for (let at = 0; at + 1 < shapes.length; at += 2) forms.push([shapes[at]!, shapes[at + 1]!]);
  return forms;
}

const DEEPEST_INDENT = 48;
const LONGEST_LINE = 100;

export interface StrokeFrame {
  left: number;
  width: number;
  height: number;
  /** From one stroke to the next, at least. */
  step: number;
  thickest: number;
}

/** One stroke for each line, every n-th where more lines stand than fit; an empty line stays empty. An SVG path of filled bars. */
export function strokesPath(forms: readonly LineForm[], { left, width, height, step, thickest }: StrokeFrame): string {
  const fit = Math.floor(height / step + 1e-6);
  const count = Math.max(1, Math.min(forms.length, fit));
  const pace = height / count;
  const thick = Math.min(thickest, pace / 2);
  const letter = width / LONGEST_LINE;
  let path = '';
  for (let at = 0; at < count; at += 1) {
    const [indent, end] = forms[Math.floor((at * forms.length) / count)] ?? [0, 0];
    if (end <= indent) continue;
    const from = Math.min(indent, DEEPEST_INDENT);
    const long = Math.max(1, (Math.min(end, LONGEST_LINE) - from) * letter);
    path += `M${(left + from * letter).toFixed(1)} ${(at * pace + (pace - thick) / 2).toFixed(1)}h${long.toFixed(1)}v${thick.toFixed(2)}h${(-long).toFixed(1)}z`;
  }
  return path;
}

const LEAST_PIECE = 6;
export const PIECE_GAP = 3;
/** A small part has a short column, not a few thick lines. */
const MOST_PER_LINE = 5;

/** How tall each piece of the code column stands: by its lines, and what the smallest take comes off the tallest. None is taller than its `most`, so that one large change leaves the others in sight. */
export function pieceHeights(lines: readonly number[], columnHeight: number, most: readonly number[] = []): number[] {
  const all = lines.reduce((sum, one) => sum + one, 0);
  if (all === 0) return [];
  const gaps = PIECE_GAP * (lines.length - 1);
  const room = Math.max(LEAST_PIECE * lines.length, Math.min(columnHeight - gaps, all * MOST_PER_LINE));
  const heights = lines.map((one) => Math.max(LEAST_PIECE, (one / all) * room));
  const over = heights.reduce((sum, one) => sum + one, 0) - room;
  const tallest = heights.indexOf(Math.max(...heights));
  heights[tallest] = Math.max(LEAST_PIECE, heights[tallest]! - over);
  return heights.map((height, at) => Math.min(height, most[at] ?? height));
}
