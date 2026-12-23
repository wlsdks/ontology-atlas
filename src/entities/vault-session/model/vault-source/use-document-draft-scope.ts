import { useMemo } from 'react';

import { documentDraftScope } from '@/entities/docs-vault';
import { folderPathOnDisk } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { useLocalVaultState } from '../vault-provider/LocalVaultProvider';

/** Whose unsaved words a document's editor keeps, for every screen that writes one: the open folder's (`documentDraftScope`). */
export function useDocumentDraftScope(): string {
  const { handle } = useLocalVaultState('handle');
  return useMemo(() => documentDraftScope(handle ? folderPathOnDisk(handle) : null), [handle]);
}
