import { useCallback, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { VaultDoc } from '@/entities/docs-vault';
import { VaultConflictError, useAskOpenFolder, useLocalVaultActions, useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { askValidation } from '@/shared/lib/open-vault/tauri-open-vault-validation';
import { editText } from '@/shared/lib/vault-folder/native-vault/tauri-vault-edit';
import { readStrictUtf8Text } from '@/shared/lib/vault-folder/strict-utf8-text';
import { useToast } from '@/shared/ui';
import { keepReviewTime, localDay } from './reviewed-evidence';

const REVIEW_KEYS = ['review_state', 'review_note', 'reviewed_by', 'reviewed_at', 'reviewed_digest'] as const;
type ReviewPatch = Record<(typeof REVIEW_KEYS)[number], string | null>;

/** Clearing only the state would leave `reviewed_by` reading as an approval nobody holds. */
const RELEASED: ReviewPatch = { review_state: null, review_note: null, reviewed_by: null, reviewed_at: null, reviewed_digest: null };

/** A review written here, kept for the app's run so its Undo stays where it was pressed. */
export interface ReviewMark {
  /** The whole file before the press, which its Undo writes back over `after` alone. */
  before: string;
  after: string;
  /** The review keys the press wrote. */
  keys: ReviewPatch;
  /** The document waited for this review, so the press took it off the list. */
  settled: boolean;
}

export type ReviewMarks = Readonly<Record<string, ReviewMark>>;
type ReviewedDocument = Pick<VaultDoc, 'slug' | 'title' | 'mtime' | 'frontmatter'>;

const NO_MARKS: ReviewMarks = {};

function reviewKeysOf(doc: ReviewedDocument): ReviewPatch {
  const read = (key: keyof ReviewPatch) => (typeof doc.frontmatter[key] === 'string' ? (doc.frontmatter[key] as string) : null);
  return { review_state: read('review_state'), review_note: read('review_note'), reviewed_by: read('reviewed_by'), reviewed_at: read('reviewed_at'), reviewed_digest: read('reviewed_digest') };
}

const standsAsWritten = (doc: ReviewedDocument, mark: ReviewMark) => {
  const now = reviewKeysOf(doc);
  return REVIEW_KEYS.every((key) => now[key] === mark.keys[key]);
};

/**
 * A person's own review, written over the exact file they saw; the MCP server refuses it, so the mark
 * says that no Atlas tool wrote it. The digest is of the file as it is now, so any later edit reads as
 * changed. Every press says what it did and can be undone, from its message or while `undoable` holds
 * it; Undo puts the file back byte for byte, or leaves one that changed since.
 */
export function useReviewMark() {
  const t = useTranslations('docsVault.review');
  const toast = useToast();
  const { saveDoc } = useLocalVaultActions();
  const askOpenFolder = useAskOpenFolder();
  const identity = useVaultSessionIdentityScope();
  const { fileHandles } = useLocalVaultState('fileHandles');
  const [marks, setMarks] = useArrivalMemory<ReviewMarks>(`${identity}:review-marks`, NO_MARKS);
  const written = useRef(marks);
  const keep = useCallback((next: ReviewMarks) => {
    written.current = next;
    setMarks(next);
  }, [setMarks]);
  const [busy, setBusy] = useState(false);

  /** Runs one write and says why it failed; `null` when it did. */
  const saving = useCallback(async <Result,>(write: () => Promise<Result>): Promise<Result | null> => {
    setBusy(true);
    try {
      return await write();
    } catch (error) {
      toast.show(t(error instanceof VaultConflictError ? 'conflict' : 'writeFailed'), 'error');
      console.error('[review-mark] write failed', error);
      return null;
    } finally {
      setBusy(false);
    }
  }, [toast, t]);

  const undo = useCallback(async (slug: string) => {
    const mark = written.current[slug];
    if (!mark) return;
    const isBack = await saving(async () => {
      await saveDoc(slug, mark.before, { expectedText: mark.after });
      return true;
    });
    if (!isBack) return;
    keepReviewTime(identity, slug, null);
    const { [slug]: _undone, ...rest } = written.current;
    keep(rest);
  }, [identity, keep, saveDoc, saving]);

  const press = useCallback(async (doc: ReviewedDocument, keys: ReviewPatch, settled: boolean, message: string, name = doc.title) => {
    const texts = await saving(async () => {
      const file = await fileHandles.get(doc.slug)?.getFile();
      if (!file) throw new Error(`no file handle for "${doc.slug}"`);
      const before = await readStrictUtf8Text(file, `${doc.slug}.md`);
      const after = await editText(before, keys);
      keepReviewTime(identity, doc.slug, keys.review_state === 'confirmed' ? new Date().toISOString() : null);
      await saveDoc(doc.slug, after, { expectedText: before, expectedMtime: doc.mtime });
      return { before, after };
    });
    if (!texts) {
      keepReviewTime(identity, doc.slug, null);
      return;
    }
    keep({ ...written.current, [doc.slug]: { ...texts, keys, settled } });
    toast.show(message, 'success', { label: t('undo'), onClick: () => void undo(doc.slug) }, { description: name });
  }, [fileHandles, identity, keep, saveDoc, saving, t, toast, undo]);

  /** `waited`: the document was listed for this review. `message` says what the press did when it is more than that, `name` what the pressed row calls the concept. */
  const confirm = useCallback(async (doc: ReviewedDocument, { waited, message, name }: { waited: boolean; message?: string; name?: string }) => {
    // An open question goes only by the press that says so (`release`).
    if (doc.frontmatter.review_state === 'human_decides') {
      toast.show(t('questionOpen'), 'warning', undefined, { description: name ?? doc.title });
      return;
    }
    let digest: string;
    try {
      digest = (await askOpenFolder((at) => askValidation(at, { type: 'reviewDigest', slug: doc.slug }))).digest;
    } catch (error) {
      toast.show(t('writeFailed'), 'error');
      console.error('[review-mark] digest failed', error);
      return;
    }
    await press(doc, { ...reviewKeysOf(doc), review_state: 'confirmed', review_note: null, reviewed_at: localDay(new Date()), reviewed_digest: digest }, waited, message ?? t('confirmed'), name);
  }, [askOpenFolder, press, t, toast]);

  const release = useCallback(
    (doc: ReviewedDocument) => press(doc, RELEASED, true, t('released')),
    [press, t],
  );

  /** Whether the review `doc` carries is the one a press made here in this run. */
  const undoable = useCallback((doc: ReviewedDocument) => {
    const mark = marks[doc.slug];
    return mark !== undefined && standsAsWritten(doc, mark);
  }, [marks]);

  return { busy, marks, confirm, release, undo, undoable };
}
