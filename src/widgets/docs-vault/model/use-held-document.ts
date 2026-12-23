import { useState, useSyncExternalStore } from 'react';

import { isEditorHolding, subscribeEditorHolds, type VaultDoc } from '@/entities/docs-vault';

/**
 * The document a screen shows. One whose file leaves the folder stays, with `isGone`, while its editor
 * holds words that are in no file, until the folder lists the file they are saved in, or the person lets
 * them go or opens another address.
 */
export function useHeldDocument({ vaultScope, address, found, isRead }: {
  vaultScope: string;
  /** What the address asks for; another one lets the document go. */
  address: string | null;
  found: VaultDoc | null;
  /** The folder is read, so a document missing from it is gone rather than still to come. */
  isRead: boolean;
}): { doc: VaultDoc | null; isGone: boolean } {
  const [last, setLast] = useState<{ vaultScope: string; address: string | null; doc: VaultDoc } | null>(null);
  const isHeld = useSyncExternalStore(
    subscribeEditorHolds,
    () => last !== null && last.vaultScope === vaultScope && last.address === address && isEditorHolding(vaultScope, last.doc.slug),
    () => false,
  );
  // Adjusted during render, so no frame draws the screen without the words it held.
  if (last && isHeld && found?.slug !== last.doc.slug) return { doc: last.doc, isGone: isRead };
  if (found === null) {
    if (last) setLast(null);
  } else if (last?.doc !== found || last.address !== address || last.vaultScope !== vaultScope) setLast({ vaultScope, address, doc: found });
  return { doc: found, isGone: false };
}
