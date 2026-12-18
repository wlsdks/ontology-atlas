import { useCallback, useMemo } from 'react';

import type { VaultManifest } from '@/entities/docs-vault';
import { useFolderAnswerState } from '@/features/vault-ontology';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { slugsInSet } from '@/shared/lib/open-vault/position-set';
import { askValidation } from '@/shared/lib/open-vault/tauri-open-vault-validation';
import type { DocumentCollection } from '@/shared/lib/open-vault/validation-protocol';

type Documents = VaultManifest['docs'];

/** Which of the folder's documents each list of this reader shows, by the rules Rust keeps. */
export interface DocumentLists {
  /** The documents that state a kind a person may write. */
  concepts: ReadonlySet<string>;
  /** The documents of the ontology list; the guides are the others. */
  ontology: ReadonlySet<string>;
  /** The documents that never open unasked. */
  profiles: ReadonlySet<string>;
  opensOn: DocumentCollection;
  /** What the lists were made over: a document saved since is in none of them yet. */
  judged: ReadonlySet<string>;
}

/** A folder Rust does not hold has no lists: every document is shown rather than none. */
function everyDocument(docs: Documents, opensOn: DocumentCollection): DocumentLists {
  const all = new Set(docs.map((doc) => doc.slug));
  return { concepts: all, ontology: all, profiles: new Set(), opensOn, judged: all };
}

/**
 * The lists of the open folder's documents, and the document `address` names when none has it as
 * its slug. `settled` is false until the first answer about this folder and this address, so the
 * screen decides nothing from lists it does not have; a save keeps the last ones.
 */
export function useDocumentLists({
  docs,
  preferred,
  address,
}: {
  docs: Documents;
  preferred: DocumentCollection;
  address: string | null;
}): { lists: DocumentLists; settled: boolean; resolvedAddress: string | null; addressSettled: boolean } {
  const askLists = useCallback(
    async (at: OpenVaultIdentity) => {
      const { concepts, ontology, profiles, opensOn } = await askValidation(at, { type: 'lists', preferred, address: null });
      return {
        concepts: slugsInSet(concepts, docs),
        ontology: slugsInSet(ontology, docs),
        profiles: new Set(profiles),
        opensOn,
        judged: new Set(docs.map((doc) => doc.slug)),
      };
    },
    [docs, preferred],
  );
  const answered = useFolderAnswerState<DocumentLists>(`document lists ${preferred}`, askLists);

  const unknown = address !== null && docs.length > 0 && !docs.some((doc) => doc.slug === address) ? address : null;
  const askAddress = useCallback(
    async (at: OpenVaultIdentity) => (await askValidation(at, { type: 'lists', preferred, address: unknown })).address,
    [preferred, unknown],
  );
  const resolved = useFolderAnswerState(unknown === null ? null : `document address ${unknown}`, askAddress);

  const lists = useMemo(() => answered.value ?? everyDocument(docs, preferred), [answered.value, docs, preferred]);
  return {
    lists,
    settled: !answered.waiting,
    resolvedAddress: resolved.value ?? address,
    addressSettled: !resolved.waiting,
  };
}
