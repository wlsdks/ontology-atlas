import type { VaultDoc } from '@/entities/docs-vault';
import type { ConstellationCandidate } from '@/features/saved-constellations';
import {
  resolveCollectionMembers,
  type LibraryCollectionItem,
  type ResolvedCollectionMember,
} from '@/entities/library-collection';

export type MemberRow =
  | { kind: 'ontology'; resolution: ResolvedCollectionMember }
  | { kind: 'reference'; item: LibraryCollectionItem };

/** One row per saved member, in the saved order. A concept the folder no longer holds keeps its row, unresolved. */
export function memberRows(items: readonly LibraryCollectionItem[], documents: readonly VaultDoc[]): MemberRow[] {
  const ontology = new Map(
    resolveCollectionMembers(items, documents).map((resolution) => [resolution.item.id, resolution]),
  );
  return items.map((item) => item.target.kind === 'ontology'
    ? { kind: 'ontology', resolution: ontology.get(item.id) ?? { status: 'unresolved', reason: 'missing', item } }
    : { kind: 'reference', item });
}

/** Domains first, then capabilities, then elements: the order the map nests them in. */
const STARTING_KINDS: readonly ConstellationCandidate['kind'][] = ['domain', 'capability', 'element'];

export function documentKind(document: { frontmatter: Record<string, unknown> }): string {
  const value = document.frontmatter.kind;
  return typeof value === 'string' && value.trim() ? value.trim() : 'ontology';
}

/**
 * The first concepts a folder without a saved set offers to start one from. None means there is
 * nothing to pick, a folder of projects alone included, so the first concepts are written before a
 * set is offered.
 */
export function startingConcepts(candidates: readonly ConstellationCandidate[], rows: number): ConstellationCandidate[] {
  return STARTING_KINDS.flatMap((kind) => candidates.filter((candidate) => candidate.kind === kind)).slice(0, rows);
}
