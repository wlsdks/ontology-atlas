import { WIKI_DIR } from '@/shared/lib/library/wiki-page-schema';

/**
 * Where a drawn wikilink goes. Slugs inside the nested `docs/ontology/` vault get an `ontology/`
 * prefix to match the merged tree; a bare slug inside `wiki/` names a page in `wiki/`. The checks
 * fold a link the same way (`src-tauri/crates/wiki-pages/src/page_links.rs`).
 */
export function resolveWikilinkTargetSlug(targetSlug: string, fromSlug: string): string {
  if (fromSlug.startsWith('ontology/') && !targetSlug.startsWith('ontology/')) {
    return `ontology/${targetSlug}`;
  }
  if (fromSlug.startsWith(`${WIKI_DIR}/`) && !targetSlug.includes('/')) {
    return `${WIKI_DIR}/${targetSlug}`;
  }
  return targetSlug;
}
