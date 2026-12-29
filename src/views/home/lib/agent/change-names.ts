import type { AgentTurn } from '@/features/agent-activity';
import type { VaultShapeNode } from '@/shared/lib/agent-activity/vault-shape-events';
import type { WorkaroundLensMark } from '../workarounds/lens-marks';

type ConceptOf = (slug: string) => VaultShapeNode | null;

/** A concept that is gone, or was renamed since, goes by the end of its document's name. */
export const changedName = (conceptOf: ConceptOf, slug: string): string => conceptOf(slug)?.name ?? slug.split('/').at(-1) ?? slug;

/**
 * The concept a turn goes by: the one it changed most, and among equals an ability before the code
 * roles under it. Null for a batch, which names none.
 */
export function leadConcept(concepts: AgentTurn['concepts'], conceptOf: ConceptOf): string | null {
  const most = concepts[0]?.count;
  const equals = concepts.filter(({ count }) => count === most);
  return (equals.find(({ slug }) => conceptOf(slug)?.kind !== 'element') ?? equals[0])?.slug ?? null;
}

const LAST_RANK = 5;

/**
 * The light a turn lays on the map: each concept it changed with its number of changes. Every one
 * holds a rank, so the camera frames them all; `level` keeps the ranks off the map, since no one of
 * them leads. Null when the map holds none, so nothing dims.
 */
export function marksOfTurn(concepts: AgentTurn['concepts'], idOf: (slug: string) => string | undefined): WorkaroundLensMark[] | null {
  const held = concepts.flatMap(({ slug, count }) => {
    const conceptId = idOf(slug);
    return conceptId === undefined ? [] : [{ conceptId, count }];
  });
  if (held.length === 0) return null;
  return held.map((mark, index) => ({ ...mark, rank: Math.min(index + 1, LAST_RANK) as 1 | 2 | 3 | 4 | 5, level: true }));
}
