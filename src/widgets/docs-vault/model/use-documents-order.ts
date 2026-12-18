import { useCallback, useState } from 'react';
import { useLocale } from 'use-intl';

import type { VaultTreeNode } from '@/entities/docs-vault';
import { useFolderAnswerState } from '@/features/vault-ontology';
import type { DOCS_TREE_GROUPS, DOCS_TREE_SORTS } from '@/shared/lib/navigation/screen-searches';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { documentsOrderOfOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-tree-facts';

/**
 * The documents tree has two axes: `group` (folders or documents first) and `sort` (the order within
 * a group). Both are in the URL for a shareable handoff; defaults are omitted.
 */
export type DocsTreeSort = (typeof DOCS_TREE_SORTS)[number];
export type DocsTreeGroup = (typeof DOCS_TREE_GROUPS)[number];
export const DEFAULT_DOCS_TREE_SORT: DocsTreeSort = 'name';
export const DEFAULT_DOCS_TREE_GROUP: DocsTreeGroup = 'folders';

/** A tree and the order its rows are drawn in, always of one revision. */
export interface OrderedDocuments {
  tree: VaultTreeNode;
  childrenOf(folder: VaultTreeNode): readonly VaultTreeNode[];
}

const NO_ROWS: readonly VaultTreeNode[] = [];
const inOwnOrder = (tree: VaultTreeNode): OrderedDocuments => ({ tree, childrenOf: (folder) => folder.children ?? NO_ROWS });

/**
 * `tree` in the order asked for, as Rust puts it. A save or another order keeps the last one drawn
 * until the new answer, tree and order together; while the folder is still being read its rows come
 * in the order Rust lists them. `null` for the moment before a tree's first answer, so rows are never
 * drawn in one order and moved into another.
 */
export function useDocumentsOrder(tree: VaultTreeNode, sort: DocsTreeSort, group: DocsTreeGroup): OrderedDocuments | null {
  const locale = useLocale();
  const ask = useCallback(
    async (at: OpenVaultIdentity): Promise<OrderedDocuments> => {
      const folders = await documentsOrderOfOpenVault(at, locale, { sort, group });
      const orders = new Map(folders.map(({ path, order }) => [path, order]));
      return {
        tree,
        childrenOf: (folder) => {
          const rows = folder.children ?? NO_ROWS;
          return orders.get(folder.path)?.map((position) => rows[position]!) ?? rows;
        },
      };
    },
    [group, locale, sort, tree],
  );
  const { value, waiting } = useFolderAnswerState('documents-order', ask, `documents-order ${locale} ${group} ${sort}`);
  const [isFirstAnswer] = useState(waiting);
  if (value) return value;
  return isFirstAnswer && waiting ? null : inOwnOrder(tree);
}
