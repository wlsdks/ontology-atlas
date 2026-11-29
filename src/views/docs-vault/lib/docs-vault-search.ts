import {
  DEFAULT_DOCS_TREE_GROUP,
  DEFAULT_DOCS_TREE_SORT,
  type DocsTreeGroup,
  type DocsTreeSort,
} from '@/widgets/docs-vault';
import type { LibrarySearch } from '@/shared/lib/navigation/screen-searches';

/** What the document reader writes into its address: the open document and the list order. */
export interface DocsVaultAddressChange {
  slug?: string | null;
  sort?: DocsTreeSort;
  group?: DocsTreeGroup;
}

/**
 * The query after `change`: a key the change names is rewritten, a default order omitted so the plain
 * address is the one a person copies, and every other key kept as it was.
 */
export function nextDocsVaultSearch(previous: LibrarySearch, change: DocsVaultAddressChange): LibrarySearch {
  const next = { ...previous };
  if ('slug' in change) next.slug = change.slug || undefined;
  if (change.sort) next.sort = change.sort === DEFAULT_DOCS_TREE_SORT ? undefined : change.sort;
  if (change.group) next.group = change.group === DEFAULT_DOCS_TREE_GROUP ? undefined : change.group;
  return next;
}
