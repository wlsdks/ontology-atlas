import type { OrganizationMapBasis } from './organization-map-input';

/**
 * A lit line's stroke is its basis: seen solid, written dashed, said dotted; several bases take the
 * first in that order. At rest every line is one thin solid stroke (`paint-organization-map.ts`).
 */
export type LinkStroke = 'solid' | 'dashed' | 'dotted';

const STROKE_ORDER: ReadonlyArray<[OrganizationMapBasis, LinkStroke]> = [
  ['seen', 'solid'],
  ['written', 'dashed'],
  ['said', 'dotted'],
];

export function linkStroke(bases: readonly OrganizationMapBasis[]): LinkStroke {
  for (const [basis, stroke] of STROKE_ORDER) if (bases.includes(basis)) return stroke;
  return 'solid';
}

const DASHED: number[] = [5, 4];
const SOLID: number[] = [];
const dottedByWidth = new Map<number, number[]>();

/**
 * The dash pattern for a stroke at `lineWidthPx`, in screen pixels; dotted relies on a round cap.
 * The arrays are shared, so a frame that strokes many lines allocates none; never change one.
 */
export function strokeDash(stroke: LinkStroke, lineWidthPx: number): number[] {
  if (stroke === 'dashed') return DASHED;
  if (stroke !== 'dotted') return SOLID;
  let dotted = dottedByWidth.get(lineWidthPx);
  if (!dotted) {
    dotted = [0.01, Math.max(3, lineWidthPx * 3)];
    dottedByWidth.set(lineWidthPx, dotted);
  }
  return dotted;
}
