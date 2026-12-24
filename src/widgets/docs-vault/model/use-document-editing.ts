import { useCallback, useEffect, useState } from 'react';

import { endAskToWrite, isAskedToWrite, keepEditorMode, wasLeftWriting } from '../lib/editor/editor-place';

/**
 * Whether the document on screen is being read or written, for every screen that opens one. Opening
 * another document, or losing write access, ends the edit; adjusted during render, so the editor never
 * paints over the next document. One left in the editor with words not saved opens in it again, unless
 * the address asks for a heading of the page.
 */
export function useDocumentEditing({ vaultScope, slug, canEdit }: {
  vaultScope: string;
  slug: string | null;
  /** The folder is read and takes a write. */
  canEdit: boolean;
}) {
  const [editing, setEditingNow] = useState(false);
  /** The line of the file the editor opens on, when a fault sent the person there. */
  const [openAtLine, setOpenAtLine] = useState<number | null>(null);
  /** A document made by hand a moment ago: it opens in the editor, since the person came to write it. */
  const [writeOnOpen, setWriteOnOpen] = useState<string | null>(null);
  const [scope, setScope] = useState<{ slug: string | null; canEdit: boolean; vaultScope: string } | null>(null);
  if (scope?.slug !== slug || scope.canEdit !== canEdit || scope.vaultScope !== vaultScope) {
    setScope({ slug, canEdit, vaultScope });
    const opensToWrite = slug !== null && canEdit &&
      (writeOnOpen === slug || isAskedToWrite(slug) || (window.location.hash === '' && wasLeftWriting(vaultScope, slug)));
    setEditingNow(opensToWrite);
    setOpenAtLine(null);
    if (writeOnOpen === slug) {
      if (opensToWrite && slug !== null) keepEditorMode(vaultScope, slug, true);
      setWriteOnOpen(null);
    }
  }
  useEffect(() => {
    if (slug === null || (isAskedToWrite(slug) && !editing)) return;
    if (isAskedToWrite(slug)) keepEditorMode(vaultScope, slug, true);
    endAskToWrite();
  }, [editing, slug, vaultScope]);
  const setEditing = useCallback((next: boolean, line: number | null = null) => {
    if (slug !== null) keepEditorMode(vaultScope, slug, next);
    setOpenAtLine(next ? line : null);
    setEditingNow(next);
  }, [slug, vaultScope]);
  return { canEdit, editing, setEditing, openAtLine, setWriteOnOpen };
}
