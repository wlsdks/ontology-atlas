import { useCallback, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { VaultDoc } from '@/entities/docs-vault';
import { VaultConflictError, useAskOpenFolder, useLocalVaultActions, useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { askValidation } from '@/shared/lib/open-vault/tauri-open-vault-validation';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { useToast } from '@/shared/ui';

const REVIEW_KEYS = ['review_state', 'review_note', 'reviewed_by', 'reviewed_at', 'reviewed_digest'] as const;
type ReviewPatch = Record<(typeof REVIEW_KEYS)[number], string | null>;

/** Clearing only the state would leave `reviewed_by` reading as an approval nobody holds. */
const RELEASED: ReviewPatch = { review_state: null, review_note: null, reviewed_by: null, reviewed_at: null, reviewed_digest: null };

/** A review written here, kept for the app's run so its Undo stays where it was pressed. */
export interface ReviewMark {
  /** The review keys as they were before the press. */
  before: ReviewPatch;
  after: ReviewPatch;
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
  return REVIEW_KEYS.every((key) => now[key] === mark.after[key]);
};

/**
 * A person's own review, written through the conflict-guarded `updateFrontmatter`; the MCP server
 * refuses it, so the mark says that no Atlas tool wrote it. The digest is of the file as it is now,
 * so any later edit reads as changed. Every press says what it did and can be undone, from its
 * message or while `undoable` holds it.
 */
export function useReviewMark() {
  const t = useTranslations('docsVault.review');
  const toast = useToast();
  const { updateFrontmatter } = useLocalVaultActions();
  const askOpenFolder = useAskOpenFolder();
  const identity = useVaultSessionIdentityScope();
  const { manifest } = useLocalVaultState('manifest');
  const docs = useLatestRef(manifest?.docs);
  const [marks, setMarks] = useArrivalMemory<ReviewMarks>(`${identity}:review-marks`, NO_MARKS);
  const written = useRef(marks);
  const keep = useCallback((next: ReviewMarks) => {
    written.current = next;
    setMarks(next);
  }, [setMarks]);
  const [busy, setBusy] = useState(false);

  const write = useCallback(async (slug: string, patch: ReviewPatch, expectedMtime: number | undefined) => {
    setBusy(true);
    try {
      await updateFrontmatter(slug, patch, { expectedMtime });
      return true;
    } catch (error) {
      toast.show(t(error instanceof VaultConflictError ? 'conflict' : 'writeFailed'), 'error');
      console.error('[review-mark] write failed', error);
      return false;
    } finally {
      setBusy(false);
    }
  }, [toast, t, updateFrontmatter]);

  const undo = useCallback(async (slug: string) => {
    const mark = written.current[slug];
    const doc = docs.current?.find((held) => held.slug === slug);
    if (!mark || !doc) return;
    if (!standsAsWritten(doc, mark)) {
      toast.show(t('conflict'), 'error');
      return;
    }
    if (!(await write(slug, mark.before, doc.mtime))) return;
    const { [slug]: _undone, ...rest } = written.current;
    keep(rest);
  }, [docs, keep, t, toast, write]);

  const press = useCallback(async (doc: ReviewedDocument, after: ReviewPatch, settled: boolean, message: string, name = doc.title) => {
    if (!(await write(doc.slug, after, doc.mtime))) return;
    keep({ ...written.current, [doc.slug]: { before: reviewKeysOf(doc), after, settled } });
    toast.show(message, 'success', { label: t('undo'), onClick: () => void undo(doc.slug) }, { description: name });
  }, [keep, t, toast, undo, write]);

  /** `waited`: the document was listed for this review. `message` says what the press did when it is more than that, `name` what the pressed row calls the concept. */
  const confirm = useCallback(async (doc: ReviewedDocument, { waited, message, name }: { waited: boolean; message?: string; name?: string }) => {
    let digest: string;
    try {
      digest = (await askOpenFolder((at) => askValidation(at, { type: 'reviewDigest', slug: doc.slug }))).digest;
    } catch (error) {
      toast.show(t('writeFailed'), 'error');
      console.error('[review-mark] digest failed', error);
      return;
    }
    const today = new Date().toLocaleDateString('sv-SE');
    await press(doc, { ...reviewKeysOf(doc), review_state: 'confirmed', review_note: null, reviewed_at: today, reviewed_digest: digest }, waited, message ?? t('confirmed'), name);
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
