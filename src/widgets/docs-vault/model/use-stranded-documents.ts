import { useMemo, useSyncExternalStore } from 'react';

import { strandedDocuments, subscribeEditorDrafts, type StrandedDocument, type VaultDoc } from '@/entities/docs-vault';

const NONE = '[]';

/**
 * The documents that left the folder while unsaved words wait for them, for a list to lead to. None
 * while `documents` is null: a folder still being read may hold them yet.
 */
export function useStrandedDocuments(vaultScope: string, documents: readonly VaultDoc[] | null): readonly StrandedDocument[] {
  const held = useMemo(() => documents && new Set(documents.map((doc) => doc.slug.normalize('NFC'))), [documents]);
  // As text, so a draft written while the person types draws nothing again.
  const found = useSyncExternalStore(
    subscribeEditorDrafts,
    () => (held ? JSON.stringify(strandedDocuments(vaultScope, held)) : NONE),
    () => NONE,
  );
  return useMemo(() => JSON.parse(found) as StrandedDocument[], [found]);
}
