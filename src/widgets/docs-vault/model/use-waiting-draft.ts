import { useSyncExternalStore } from 'react';

import { readEditorDraft, subscribeEditorDrafts } from '../lib/editor/editor-draft';

const none = () => null;

/**
 * The text a document's editor holds that its file does not, or `null` when there is none. With
 * `reads` false the answer is only whether one waits (an empty text), so an editor that writes its
 * draft while the person types does not draw its surroundings again.
 */
export function useWaitingDraft(vaultScope: string, slug: string, reads: boolean): string | null {
  return useSyncExternalStore(
    subscribeEditorDrafts,
    () => {
      const draft = readEditorDraft(vaultScope, slug);
      if (draft === null) return null;
      if (!reads) return '';
      // Beside a held text, untouched content is the file's own: the words not saved are the held ones.
      return draft.held !== undefined && draft.content === draft.diskContent ? draft.held : draft.content;
    },
    none,
  );
}
