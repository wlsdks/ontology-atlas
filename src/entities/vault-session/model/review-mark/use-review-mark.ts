import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { VaultDoc } from '@/entities/docs-vault';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { askValidation } from '@/shared/lib/open-vault/tauri-open-vault-validation';
import { editText } from '@/shared/lib/vault-folder/native-vault/tauri-vault-edit';
import { CodedFailure } from '@/shared/lib/failures/failure-code';
import { versionOf } from '@/shared/lib/vault-folder/checked-save';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { withoutByteOrderMark } from '@/shared/lib/vault-folder/strict-utf8-text';
import { gitIdentity } from '@/shared/lib/git/repository/identity';
import { useToast } from '@/shared/ui';
import { useAskOpenFolder } from '../held-folder/use-ask-open-folder';
import { VaultConflictError } from '../local-vault/vault-identity-guards';
import { useLocalVaultActions, useLocalVaultState } from '../vault-provider/LocalVaultProvider';
import { useVaultSessionIdentityScope } from '../vault-source/use-vault-identity-scope';
import { reviewMoment } from './review-time';

const REVIEW_KEYS = ['review_state', 'review_note', 'reviewed_by', 'reviewed_at', 'reviewed_digest'] as const;
type ReviewPatch = Record<(typeof REVIEW_KEYS)[number], string | null>;

/** Clearing only the state would leave `reviewed_by` reading as an approval nobody holds. */
const RELEASED: ReviewPatch = { review_state: null, review_note: null, reviewed_by: null, reviewed_at: null, reviewed_digest: null };

/** A review written here, kept for the app's run so its Undo stays where it was pressed. */
export interface ReviewMark {
  /** The whole file before the press, a byte order mark included, which its Undo writes back over `after` alone. */
  before: string;
  /** The text the save left, without its byte order mark. */
  after: string;
  /** The review keys the press wrote. */
  keys: ReviewPatch;
  /** The document waited for this review, so the press took it off the list. */
  settled: boolean;
}

export type ReviewMarks = Readonly<Record<string, ReviewMark>>;
type ReviewedDocument = Pick<VaultDoc, 'slug' | 'title' | 'mtime' | 'frontmatter'>;

const NO_MARKS: ReviewMarks = {};
const NONE: ReadonlySet<string> = new Set();

const offerOf = (identity: string | null, slug: string) => `review:${identity}:${slug}`;

function reviewKeysOf(doc: ReviewedDocument): ReviewPatch {
  const read = (key: keyof ReviewPatch) => (typeof doc.frontmatter[key] === 'string' ? (doc.frontmatter[key] as string) : null);
  return { review_state: read('review_state'), review_note: read('review_note'), reviewed_by: read('reviewed_by'), reviewed_at: read('reviewed_at'), reviewed_digest: read('reviewed_digest') };
}

/** The name a commit here would carry, or `null`: nobody else is named for this person's review. */
async function reviewerOf(handle: FileSystemDirectoryHandle | null): Promise<string | null> {
  const rootPath = handle ? getTauriVaultRootPath(handle) : undefined;
  if (!rootPath) return null;
  const identity = await gitIdentity(rootPath).catch((error: unknown) => {
    console.error('[review-mark] the commit author was not read', error);
    return null;
  });
  return identity?.name?.trim() || null;
}

/** The save binds the digest again when it gives the note its first `uid`, so the moment tells the mark. */
const standsAsWritten = (doc: ReviewedDocument, mark: ReviewMark) => {
  const now = reviewKeysOf(doc);
  return REVIEW_KEYS.every((key) => key === 'reviewed_digest' || now[key] === mark.keys[key]);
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
  const { fileHandles, handle } = useLocalVaultState('fileHandles', 'handle');
  const [marks, setMarks] = useArrivalMemory<ReviewMarks>(`${identity}:review-marks`, NO_MARKS);
  const written = useRef(marks);
  const keep = useCallback((next: ReviewMarks) => {
    written.current = next;
    setMarks(next);
  }, [setMarks]);
  const [busy, setBusy] = useState(false);
  /** The documents whose review here is being taken back. */
  const [undoing, setUndoing] = useState<ReadonlySet<string>>(NONE);
  /** The documents a press here is still answering for: a second one on the same document is the same press. */
  const pressed = useRef(new Set<string>());

  /** Runs one write and says why it failed; `null` when it did. */
  const saving = useCallback(async <Result,>(slug: string, write: () => Promise<Result>): Promise<Result | null> => {
    if (pressed.current.has(slug)) return null;
    pressed.current.add(slug);
    setBusy(true);
    try {
      return await write();
    } catch (error) {
      toast.show(t(error instanceof VaultConflictError ? 'conflict' : 'writeFailed'), 'error');
      console.error('[review-mark] write failed', error);
      return null;
    } finally {
      pressed.current.delete(slug);
      setBusy(pressed.current.size > 0);
    }
  }, [toast, t]);

  /** The notices made here, which leave with the screen they speak of: the next one has rows of its own under them. */
  const offers = useRef(new Set<string>());
  const dismiss = useRef(toast.dismiss);
  useEffect(() => {
    const made = offers.current;
    const close = dismiss.current;
    return () => made.forEach((offer) => close(offer));
  }, []);

  const undo = useCallback(async (slug: string) => {
    const mark = written.current[slug];
    if (!mark) return;
    if (pressed.current.has(slug)) return;
    setUndoing((now) => new Set([...now, slug]));
    const isBack = await saving(slug, async () => {
      await saveDoc(slug, mark.before, { expectedText: mark.after });
      return true;
    });
    if (isBack) {
      const { [slug]: _undone, ...rest } = written.current;
      keep(rest);
      dismiss.current(offerOf(identity, slug));
    }
    setUndoing((now) => new Set([...now].filter((other) => other !== slug)));
  }, [identity, keep, saveDoc, saving]);

  /** `keysOf` gives the review keys to write; a second press waits for nothing it asks. Says whether the review was written. */
  const press = useCallback(async (doc: ReviewedDocument, keysOf: () => Promise<ReviewPatch>, settled: boolean, message: string, name = doc.title) => {
    const mark = await saving(doc.slug, async (): Promise<ReviewMark> => {
      const keys = await keysOf();
      const file = await fileHandles.get(doc.slug)?.getFile();
      if (!file) throw new Error(`no file handle for "${doc.slug}"`);
      const seen = await versionOf(file);
      if (!('text' in seen)) throw new CodedFailure('not-utf8', `${doc.slug}.md`);
      const before = seen.text;
      const text = withoutByteOrderMark(before);
      const edited = before.slice(0, before.length - text.length) + (await editText(text, keys));
      const after = await saveDoc(doc.slug, edited, { expectedText: text, expectedMtime: doc.mtime });
      return { before, after, keys, settled };
    });
    if (!mark) return false;
    keep({ ...written.current, [doc.slug]: mark });
    const offer = offerOf(identity, doc.slug);
    offers.current.add(offer);
    toast.show(message, 'success', { label: t('undo'), onClick: () => void undo(doc.slug), undoes: true }, { description: name, offer });
    return true;
  }, [fileHandles, identity, keep, saveDoc, saving, t, toast, undo]);

  /** `waited`: the document was listed for this review. `message` says what the press did when it is more than that, `name` what the pressed row calls the concept. */
  const confirm = useCallback(async (doc: ReviewedDocument, { waited, message, name }: { waited: boolean; message?: string; name?: string }) => {
    // An open question goes only by the press that says so (`release`).
    if (doc.frontmatter.review_state === 'human_decides') {
      toast.show(t('questionOpen'), 'warning', undefined, { description: name ?? doc.title });
      return false;
    }
    const approved = async (): Promise<ReviewPatch> => {
      const { digest } = await askOpenFolder((at) => askValidation(at, { type: 'reviewDigest', slug: doc.slug }));
      const before = reviewKeysOf(doc);
      // A document that names nobody goes on naming nobody.
      const reviewed_by = before.reviewed_by === null ? null : await reviewerOf(handle);
      return { ...before, reviewed_by, review_state: 'confirmed', review_note: null, reviewed_at: reviewMoment(new Date()), reviewed_digest: digest };
    };
    return press(doc, approved, waited, message ?? t('confirmed'), name);
  }, [askOpenFolder, handle, press, t, toast]);

  const release = useCallback(
    (doc: ReviewedDocument, { message, name }: { message?: string; name?: string } = {}) => press(doc, () => Promise.resolve(RELEASED), true, message ?? t('released'), name),
    [press, t],
  );

  /** Whether the review `doc` carries is the one a press made here in this run. */
  const undoable = useCallback((doc: ReviewedDocument) => {
    const mark = marks[doc.slug];
    return mark !== undefined && standsAsWritten(doc, mark);
  }, [marks]);

  return { busy, marks, undoing, confirm, release, undo, undoable };
}
