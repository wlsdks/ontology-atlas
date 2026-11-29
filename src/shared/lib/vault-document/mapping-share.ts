import type { NotMappedAreas } from './not-mapped-areas';

/** The two counts of a project note's line the share is read from. */
export type MappingShareFigures = Pick<NotMappedAreas, 'abilitiesUncovered' | 'abilitiesTotal'>;

/** A project note's summary line: the note's slug and its figures. */
export interface MappingProjectLine {
  project: string;
  figures: MappingShareFigures;
}

/**
 * Abilities on the map out of found in whole percent, rounded half-up in integers and capped at 99
 * while any is off the map, so it matches the MCP's `mapped_percent` and never reads as 100% early.
 */
export function mappedPercent(mapped: number, total: number): number {
  if (!(total > 0)) return 0;
  const uncovered = total - mapped;
  return uncovered > 0 ? Math.min(99, Math.floor((200 * mapped + total) / (2 * total))) : 100;
}

/** On the map out of found, with the percent `mappedPercent` states. */
export function mappingShare(figures: MappingShareFigures | null): { mapped: number; total: number; percent: number } | null {
  if (!figures) return null;
  const { abilitiesTotal: total, abilitiesUncovered: uncovered } = figures;
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(uncovered) || total <= 0) return null;
  const mapped = Math.min(total, Math.max(0, total - uncovered));
  return { mapped, total, percent: mappedPercent(mapped, total) };
}

/** The line with the most abilities off the map; the first on a tie. O(n). */
export function widestProjectLine(lines: ReadonlyArray<{ project: string; figures: MappingShareFigures | null }>): MappingProjectLine | null {
  let widest: MappingProjectLine | null = null;
  for (const { project, figures } of lines) {
    if (figures && (!widest || figures.abilitiesUncovered > widest.figures.abilitiesUncovered)) widest = { project, figures };
  }
  return widest;
}
