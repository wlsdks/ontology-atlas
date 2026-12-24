import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';

import { isEditorHolding, movedDocument, subscribeEditorDrafts, subscribeEditorHolds, type VaultDoc } from '@/entities/docs-vault';
import { wasLeftWriting } from '../lib/editor/editor-place';

function subscribeHeldWords(listener: () => void): () => void {
  const [endHolds, endDrafts] = [subscribeEditorHolds(listener), subscribeEditorDrafts(listener)];
  return () => {
    endHolds();
    endDrafts();
  };
}

/**
 * The document a screen shows. One whose file another program renamed stays until the screen follows it to
 * `movedTo` (`useFollowMovedDocument`). One whose file leaves the folder stays, with `isGone`, while its
 * editor holds words that are in no file, until the folder lists the file they are saved in, or the person
 * lets them go or opens another address.
 */
export function useHeldDocument({ vaultScope, address, found, documents, isRead }: {
  vaultScope: string;
  /** What the address asks for; another one lets the document go. */
  address: string | null;
  found: VaultDoc | null;
  /** All the folder holds, for finding a renamed file again. */
  documents: readonly VaultDoc[];
  /** The folder is read, so a document missing from it is gone rather than still to come. */
  isRead: boolean;
}): { doc: VaultDoc | null; isGone: boolean; movedTo: string | null; stayBehind: () => void } {
  const [last, setLast] = useState<{ vaultScope: string; address: string | null; doc: VaultDoc; beside: readonly VaultDoc[] } | null>(null);
  /** The document whose words could not go to its new name, so it is shown as gone. */
  const [behind, setBehind] = useState<VaultDoc | null>(null);
  const isHeld = useSyncExternalStore(
    subscribeHeldWords,
    // An editor that has not read its file yet holds nothing, though a draft waits for it.
    () => last !== null && last.vaultScope === vaultScope && last.address === address && (isEditorHolding(vaultScope, last.doc.slug) || wasLeftWriting(vaultScope, last.doc.slug)),
    () => false,
  );
  /** What stood in the folder when the document that left was opened. */
  const beside = last?.beside;
  const left = last && isRead && last.vaultScope === vaultScope && last.address === address && found?.slug !== last.doc.slug ? last.doc : null;
  const movedTo = useMemo(
    () => (left && left !== behind && !documents.some((doc) => doc.slug === left.slug) ? movedDocument(left, documents, beside ?? [])?.slug ?? null : null),
    [behind, beside, documents, left],
  );
  const stayBehind = useCallback(() => setBehind(left), [left]);
  if (left && movedTo !== null) return { doc: left, isGone: false, movedTo, stayBehind };
  // Adjusted during render, so no frame draws the screen without the words it held.
  if (last && isHeld && found?.slug !== last.doc.slug) return { doc: last.doc, isGone: isRead, movedTo: null, stayBehind };
  if (found === null) {
    if (last) setLast(null);
  } else if (last?.doc !== found || last.address !== address || last.vaultScope !== vaultScope) {
    const isSameFile = last?.doc.slug === found.slug && last.vaultScope === vaultScope;
    setLast({ vaultScope, address, doc: found, beside: isSameFile ? last.beside : documents });
  }
  return { doc: found, isGone: false, movedTo: null, stayBehind };
}
