import { useCallback, useEffect, useState } from 'react';

import { endAskToWrite, isAskedToWrite, keepEditorMode, wasLeftWriting } from '../lib/editor/editor-place';
import type { EditorOpening } from '../lib/editor/editor-text-edit';

/**
 * Whether the document on screen is being read or written, for every screen that opens one. Opening
 * another document, or losing write access, ends the edit; adjusted during render, so the editor never
 * paints over the next document. One left in the editor with words not saved opens in it again, unless
 * the address asks for a heading of the page. A document that is gone has nothing left to read but those
 * words, so it is always open in its editor.
 */
export function useDocumentEditing({ vaultScope, slug, isGone = false, canEdit }: {
  vaultScope: string;
  slug: string | null;
  /** Its file left the folder, and it is shown for the words it never saved. */
  isGone?: boolean;
  /** The folder is read and takes a write. */
  canEdit: boolean;
}) {
  const [editing, setEditingNow] = useState(false);
  /** The place in the file the editor opens on, when a fault sent the person there. */
  const [openAtLine, setOpenAtLine] = useState<EditorOpening | null>(null);
  /** A document made by hand a moment ago: it opens in the editor, since the person came to write it. */
  const [writeOnOpen, setWriteOnOpen] = useState<string | null>(null);
  const [scope, setScope] = useState<{ slug: string | null; isGone: boolean; canEdit: boolean; vaultScope: string } | null>(null);
  if (scope?.slug !== slug || scope.canEdit !== canEdit || scope.vaultScope !== vaultScope) {
    setScope({ slug, isGone, canEdit, vaultScope });
    const opensToWrite = slug !== null && canEdit &&
      (isGone || writeOnOpen === slug || isAskedToWrite(slug) || (window.location.hash === '' && wasLeftWriting(vaultScope, slug)));
    setEditingNow(opensToWrite);
    setOpenAtLine(null);
    if (writeOnOpen === slug) {
      if (opensToWrite && slug !== null) keepEditorMode(vaultScope, slug, true);
      setWriteOnOpen(null);
    }
  } else if (scope.isGone !== isGone) {
    // Its file coming back, as a save makes it, leaves the person writing.
    setScope({ ...scope, isGone });
    if (isGone && canEdit) setEditingNow(true);
  }
  useEffect(() => {
    if (slug === null || (isAskedToWrite(slug) && !editing)) return;
    if (isAskedToWrite(slug)) keepEditorMode(vaultScope, slug, true);
    endAskToWrite();
  }, [editing, slug, vaultScope]);
  const setEditing = useCallback((next: boolean, line: EditorOpening | null = null) => {
    if (slug !== null) keepEditorMode(vaultScope, slug, next);
    setOpenAtLine(next ? line : null);
    setEditingNow(next);
  }, [slug, vaultScope]);
  return { canEdit, editing, setEditing, openAtLine, setWriteOnOpen };
}
