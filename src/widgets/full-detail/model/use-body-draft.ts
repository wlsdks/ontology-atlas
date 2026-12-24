import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import {
  bodyDraftOf,
  clearEditorDraft,
  holdEditorText,
  readEditorDraft,
  settleSavedDraft,
  storedDraftOf,
  subscribeEditorDrafts,
  writeEditorDraft,
  type BodyDraft,
} from "@/entities/docs-vault";
import { readNoteTexts } from "@/shared/lib/vault-folder/native-vault/tauri-note-texts";
import type { NodeExplanationDrafts } from "@/shared/ui/ontology-node/node-explanation-edit";

/** The document whose body is written here, as it was last read, its texts in line feeds. */
export interface BodyDocument {
  vaultScope: string;
  slug: string;
  title: string;
  raw: string;
  body: string;
  mtime: number | undefined;
  /** The file left the folder, so the words written over it cannot be saved. */
  isGone: boolean;
}

const bodiesOf = async (texts: readonly string[]) => (await readNoteTexts(texts)).map((note) => note.body.trim());

const stampOf = (vaultScope: string, slug: string) => {
  const draft = readEditorDraft(vaultScope, slug);
  return draft && `${slug} ${draft.updatedAt} ${draft.content.length}`;
};

interface Read {
  stamp: string;
  /** Null when the draft changes more than the body. */
  draft: BodyDraft | null;
}

/**
 * The words the person left in this document's body, kept where Documents keeps its drafts.
 * `reading` until a waiting draft is read; `isElsewhere` when it changes more than the body, so only
 * Documents can go on with it.
 */
export function useBodyDraft({ vaultScope, slug, title, raw, body, mtime, isGone }: BodyDocument): {
  reading: boolean;
  isElsewhere: boolean;
  drafts: NodeExplanationDrafts;
} {
  const stamp = useSyncExternalStore(subscribeEditorDrafts, () => stampOf(vaultScope, slug), () => null);
  const [read, setRead] = useState<Read | null>(null);
  const known = stamp !== null && read?.stamp === stamp ? read : null;
  const isRead = stamp === null || known !== null;
  useEffect(() => {
    if (stamp === null || isRead) return undefined;
    let current = true;
    const draft = readEditorDraft(vaultScope, slug);
    if (!draft) return undefined;
    bodyDraftOf(draft, bodiesOf).then(
      (found) => { if (current) setRead({ stamp, draft: found }); },
      // A text no reader can take apart is still a draft: Documents shows it as it is.
      () => { if (current) setRead({ stamp, draft: null }); },
    );
    return () => { current = false; };
  }, [isRead, slug, stamp, vaultScope]);

  const keep = useCallback((words: BodyDraft): boolean => {
    const stored = storedDraftOf({ raw, body }, words);
    if (!stored) return false;
    writeEditorDraft(vaultScope, { slug, title, ...stored, diskMtime: mtime, updatedAt: Date.now() });
    // A full storage refuses the draft without a word.
    if (readEditorDraft(vaultScope, slug)?.content !== stored.content) return false;
    setRead({ stamp: stampOf(vaultScope, slug)!, draft: words });
    return true;
  }, [body, mtime, raw, slug, title, vaultScope]);
  const forget = useCallback(() => clearEditorDraft(vaultScope, slug), [slug, vaultScope]);
  const settle = useCallback((saved: string) => {
    // The kept file text may end in blanks its body, as it was offered, does not.
    const isSaved = known?.draft?.text === saved && (known.draft.aside ?? saved) === saved;
    if (isSaved && known.stamp === stampOf(vaultScope, slug)) {
      clearEditorDraft(vaultScope, slug);
      return;
    }
    const file = storedDraftOf({ raw, body }, { text: saved, startedFrom: body, aside: null });
    if (file) settleSavedDraft(vaultScope, slug, file.content, file.content);
    else clearEditorDraft(vaultScope, slug);
  }, [body, known, raw, slug, vaultScope]);
  const hold = useCallback(() => holdEditorText(vaultScope, slug), [slug, vaultScope]);

  const draft = known?.draft ?? null;
  // The file may hold the very words by now, saved from Documents or by an agent.
  const waiting = draft && (draft.text !== body || draft.aside !== null) ? draft : null;
  return { reading: !isRead, isElsewhere: known !== null && draft === null, drafts: { waiting, isGone, keep, forget, settle, hold } };
}
