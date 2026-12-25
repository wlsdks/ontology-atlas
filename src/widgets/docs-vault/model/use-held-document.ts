import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';

import { documentOfStranded, isEditorHolding, movedDocument, readEditorDraft, subscribeEditorDrafts, subscribeEditorHolds, type VaultDoc } from '@/entities/docs-vault';
import { wasLeftWriting } from '../lib/editor/editor-place';
import { useStrandedDocuments } from './use-stranded-documents';

function subscribeHeldWords(listener: () => void): () => void {
  const [endHolds, endDrafts] = [subscribeEditorHolds(listener), subscribeEditorDrafts(listener)];
  return () => {
    endHolds();
    endDrafts();
  };
}

/**
 * The document a screen shows. One whose file another program renamed stays until the screen follows it to
 * `movedTo` (`useFollowMovedDocument`). One whose file left the folder is shown with `isGone`, whenever its
 * address is opened, while words the person never saved wait for it: until the folder lists the file they
 * are saved in, or the person lets them go or opens another address.
 */
export function useHeldDocument({ vaultScope, address, found, documents, isRead, takenBy = null }: {
  vaultScope: string;
  /** What the address asks for; another one lets the document go. */
  address: string | null;
  found: VaultDoc | null;
  /** All the folder holds, for finding a renamed file again. */
  documents: readonly VaultDoc[];
  /** The folder is read, so a document missing from it is gone rather than still to come. */
  isRead: boolean;
  /**
   * What the person is doing to its file here: a move keeps the page until its new address opens, and a
   * delete takes the page along; unsaved words then wait as those of any gone document.
   */
  takenBy?: 'move' | 'delete' | null;
}): { doc: VaultDoc | null; isGone: boolean; movedTo: string | null; stayBehind: () => void } {
  const [last, setLast] = useState<{ vaultScope: string; address: string | null; doc: VaultDoc; beside: readonly VaultDoc[] } | null>(null);
  /** The document whose words could not go to its new name, so it is shown as gone. */
  const [behind, setBehind] = useState<VaultDoc | null>(null);
  const isHeld = useSyncExternalStore(
    subscribeHeldWords,
    // An editor that has not read its file yet holds nothing, though a draft waits for it.
    () => takenBy !== 'delete' && last !== null && last.vaultScope === vaultScope && last.address === address &&
      (isEditorHolding(vaultScope, last.doc.slug) || (isRead ? readEditorDraft(vaultScope, last.doc.slug) !== null : wasLeftWriting(vaultScope, last.doc.slug))),
    () => false,
  );
  const stranded = useStrandedDocuments(vaultScope, isRead && takenBy === null ? documents : null).find((one) => one.slug === address);
  /** What stood in the folder beside the document that left. */
  const beside = last?.beside;
  const left = last && isRead && last.vaultScope === vaultScope && last.address === address && found?.slug !== last.doc.slug ? last.doc : null;
  const movedTo = useMemo(
    () => (left && left !== behind && !documents.some((doc) => doc.slug === left.slug) ? movedDocument(left, documents, beside ?? [])?.slug ?? null : null),
    [behind, beside, documents, left],
  );
  const stayBehind = useCallback(() => setBehind(left), [left]);
  if (left && movedTo !== null) return { doc: left, isGone: false, movedTo, stayBehind };
  // Adjusted during render, so no frame draws the screen without the words it held.
  if (last && isHeld && found?.slug !== last.doc.slug) return { doc: last.doc, isGone: isRead && takenBy === null, movedTo: null, stayBehind };
  if (stranded) {
    const doc = documentOfStranded(stranded);
    setLast({ vaultScope, address, doc, beside: documents });
    return { doc, isGone: true, movedTo: null, stayBehind };
  }
  if (found === null) {
    if (last) setLast(null);
  } else if (last?.doc !== found || last.address !== address || last.vaultScope !== vaultScope || last.beside !== documents) {
    setLast({ vaultScope, address, doc: found, beside: documents });
  }
  return { doc: found, isGone: false, movedTo: null, stayBehind };
}
