import type { OrganizationMapBasis } from './organization-map-input';

/** A line's stroke is its basis: seen solid, written dashed, said dotted; several bases take the first in that order. */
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

/** The dash pattern for a stroke at `lineWidthPx`, in screen pixels; dotted relies on a round cap. */
export function strokeDash(stroke: LinkStroke, lineWidthPx: number): number[] {
  if (stroke === 'dashed') return [5, 4];
  if (stroke === 'dotted') return [0.01, Math.max(3, lineWidthPx * 3)];
  return [];
}
