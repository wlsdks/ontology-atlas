import { useSyncExternalStore } from 'react';

import { inLineFeeds, readEditorDraft, subscribeEditorDrafts } from '@/entities/docs-vault';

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
      // Untouched content is the file's own: the words not saved are the ones put aside.
      return inLineFeeds(draft.content) === inLineFeeds(draft.diskContent) ? draft.aside?.[0] ?? draft.content : draft.content;
    },
    none,
  );
}
