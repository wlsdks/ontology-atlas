import { useCallback, useMemo } from 'react';

import type { ConceptGaps } from '@/entities/knowledge-graph';
import { useOpenFolderManifest } from '@/entities/vault-session';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { slugsInSet } from '@/shared/lib/open-vault/position-set';
import { askValidation } from '@/shared/lib/open-vault/tauri-open-vault-validation';
import { useFolderAnswer } from './use-folder-answer';

const NONE: ReadonlySet<string> = new Set();

/**
 * What a person can fill in across the open folder. The documents are known at once; what each
 * leaves unsaid is empty until Rust answers, which says "nothing reported", never "checked and clean".
 * Nothing is asked while `isShown` is false.
 */
export function useVaultConceptGaps(isShown = true): ConceptGaps {
  const { docs } = useOpenFolderManifest();
  const ask = useCallback(
    async (at: OpenVaultIdentity) => {
      const gaps = await askValidation(at, { type: 'gaps' });
      return { definition: slugsInSet(gaps.definition, docs), domain: slugsInSet(gaps.domain, docs) };
    },
    [docs],
  );
  const gaps = useFolderAnswer('concept gaps', ask, isShown);
  const documents = useMemo(() => new Set(docs.map((doc) => doc.slug)), [docs]);
  return useMemo(
    () => ({ documents, definition: gaps?.definition ?? NONE, domain: gaps?.domain ?? NONE }),
    [documents, gaps],
  );
}
