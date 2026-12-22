import type { VaultDoc } from '@/entities/docs-vault';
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
export const PICKABLE_KINDS: readonly string[] = ['domain', 'capability', 'element'];

export function documentKind(document: { frontmatter: Record<string, unknown> }): string {
  const value = document.frontmatter.kind;
  return typeof value === 'string' && value.trim() ? value.trim() : 'ontology';
}

/**
 * Where a folder with no saved scope starts one. With no concept to pick the map sends the person
 * straight back here, so the first concepts are written before it is offered.
 */
export function firstScopeDoor(documents: readonly { frontmatter: Record<string, unknown> }[]): 'map' | 'add-concepts' {
  return documents.some((document) => PICKABLE_KINDS.includes(documentKind(document))) ? 'map' : 'add-concepts';
}
