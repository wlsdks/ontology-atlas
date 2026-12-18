import { IMPACT_RELATION_TYPES } from '@/shared/lib/open-vault/tauri-open-vault-graph';
import { CONTAINMENT_LISTS } from '@/shared/lib/open-vault/validation-protocol';

import type { MeaningEditRelation } from './ontology-node-address';

/**
 * The relations the meaning editor offers and the concepts each may point at. Rust writes the
 * relation (`vault_edit::editor_relation_change`); these only say what a person may choose.
 */

export const RELATION_EDGE_TYPE: Record<MeaningEditRelation, string> = {
  isA: 'is_a',
  dependsOn: 'depends_on',
  contains: 'contains',
  relates: 'related_to',
};

export const IMPACT_EDIT_RELATIONS: readonly MeaningEditRelation[] = (
  Object.keys(RELATION_EDGE_TYPE) as MeaningEditRelation[]
).filter((relation) => IMPACT_RELATION_TYPES.includes(RELATION_EDGE_TYPE[relation]));

export interface RelationTargetCandidate {
  id: string;
  slug: string;
  kind: string;
  /** The display name first, then the other spellings a person may type (`title`, `display_*`). */
  names: readonly string[];
}

/** Which kinds a relation of this type may join, per spec §2/§5. */
export function relationTargetAllowed(
  relation: MeaningEditRelation,
  sourceKind: string,
  targetKind: string,
): boolean {
  if (relation === 'isA') {
    return targetKind === sourceKind && ['domain', 'capability', 'element'].includes(sourceKind);
  }
  if (relation === 'contains') {
    return CONTAINMENT_LISTS.some(({ kind, holders }) => kind === targetKind && (holders as readonly string[]).includes(sourceKind));
  }
  return true;
}

/** The relation types a concept of this kind may start; `contains` and `isA` need a kind that holds or narrows. */
export function relationsAllowedFor(sourceKind: string): MeaningEditRelation[] {
  const relations: MeaningEditRelation[] = ['dependsOn', 'relates'];
  if (['project', 'domain', 'capability'].includes(sourceKind)) relations.push('contains');
  if (['domain', 'capability', 'element'].includes(sourceKind)) relations.push('isA');
  return relations;
}

/**
 * The concepts a relation may point at, narrowed by a query against every name each one carries,
 * case-insensitively. O(candidates × names).
 */
export function eligibleRelationTargets<T extends RelationTargetCandidate>(
  source: { id: string; kind: string },
  candidates: readonly T[],
  relation: MeaningEditRelation,
  query: string,
): T[] {
  const needle = query.trim().toLocaleLowerCase();
  return candidates.filter(
    (candidate) =>
      candidate.id !== source.id &&
      relationTargetAllowed(relation, source.kind, candidate.kind) &&
      (!needle || candidate.names.some((name) => name.toLocaleLowerCase().includes(needle))),
  );
}
