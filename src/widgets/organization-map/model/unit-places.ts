import type { OrganizationMapDocument, OrganizationMapDocumentType, OrganizationMapLink, OrganizationMapUnit } from './organization-map-input';

/**
 * Units as places: each top-level unit's family stands in a pool of its own light, and its hub
 * carries one caption line. What a family holds and what the caption counts come from the map's
 * answer (`family`, `unit`); here they are only sorted into what is drawn.
 */

const TYPE_ORDER: readonly OrganizationMapDocumentType[] = ['unit', 'role', 'system', 'work', 'decision', 'commitment', 'goal'];

export type CaptionSignal = 'differs' | 'notKnown' | 'pastDue';

export interface CaptionParts {
  /** The subtree's counts by type that are not zero, in the list's type order. */
  counts: Array<{ type: OrganizationMapDocumentType; count: number }>;
  /** Every document of the subtree. */
  total: number;
  /** The signals that are not zero: accounts differ, not known, past due. */
  signals: Array<{ kind: CaptionSignal; count: number }>;
}

export function captionParts(unit: OrganizationMapUnit): CaptionParts {
  const counts: CaptionParts['counts'] = [];
  let total = 0;
  for (const type of TYPE_ORDER) {
    const count = unit.subtree[type] ?? 0;
    total += count;
    if (count > 0) counts.push({ type, count });
  }
  const signals: CaptionParts['signals'] = [];
  if (unit.differs > 0) signals.push({ kind: 'differs', count: unit.differs });
  if (unit.notKnown > 0) signals.push({ kind: 'notKnown', count: unit.notKnown });
  if (unit.pastDue > 0) signals.push({ kind: 'pastDue', count: unit.pastDue });
  return { counts, total, signals };
}

/**
 * Whether a line is drawn faint at rest: its two ends stand in different families, or one of them in
 * none. A line whose accounts differ is never faint.
 */
export function isFaintLine(link: OrganizationMapLink, familyOf: (slug: string) => string | null | undefined): boolean {
  if (link.differs) return false;
  const from = familyOf(link.from);
  return !from || from !== familyOf(link.to);
}

/** The families in a stable order (by their top unit's slug), each with the index of its pool's hue. */
export function familyHues(documents: readonly OrganizationMapDocument[], hues: number): Map<string, number> {
  const tops = documents.filter((document) => document.type === 'unit' && document.family === document.slug).map((document) => document.slug).sort();
  return new Map(tops.map((slug, index) => [slug, index % Math.max(1, hues)]));
}
