import { isWikiFurnitureSlug } from '@/shared/lib/library/wiki-page-schema';

import type { VaultDoc } from '../../model/vault-manifest';

/**
 * Whether a listed document is a wiki page, for a screen that has only the document. Rust says the
 * rest about a page (`src-tauri/crates/folder-answers/src/library/pages.rs`).
 */
export function isWikiPage(doc: VaultDoc): boolean {
  if (!doc.slug.startsWith('wiki/')) return false;
  const kind = doc.frontmatter.kind;
  // A `kind:` under `wiki/` is a misfiled ontology node, which must stay visible as a concept.
  return typeof kind !== 'string' || kind.trim() === '';
}

/** A wiki page a person reads: not `_template.md` or `_log.md`. */
export function isListedWikiPage(doc: VaultDoc): boolean {
  return isWikiPage(doc) && !isWikiFurnitureSlug(doc.slug);
}

export function countWikiPages(docs: readonly VaultDoc[]): number {
  let count = 0;
  for (const doc of docs) if (isListedWikiPage(doc)) count += 1;
  return count;
}
