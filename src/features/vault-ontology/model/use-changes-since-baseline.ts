import { useCallback } from 'react';

import { useChangeBaseline } from '@/entities/knowledge-graph';
import type { GraphChanges } from '@/shared/lib/open-vault/graph-protocol';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { changesInOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-graph';
import { useFolderAnswer } from './use-folder-answer';

const NO_CHANGES: GraphChanges = {
  total: 0,
  addedConcepts: 0,
  changedConcepts: 0,
  removedConcepts: 0,
  addedRelations: 0,
  removedRelations: 0,
  touched: [],
};

/** What changed since the folder's baseline, none without one; `null` until Rust answers. */
export function useChangesSinceBaseline(): GraphChanges | null {
  const baseline = useChangeBaseline();
  const ask = useCallback(
    (at: OpenVaultIdentity) => (baseline ? changesInOpenVault(at, baseline) : Promise.resolve(NO_CHANGES)),
    [baseline],
  );
  const answered = useFolderAnswer(baseline ? `changes since ${baseline.takenAt}` : null, ask);
  return baseline ? answered : NO_CHANGES;
}
