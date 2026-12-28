import { useCallback, useEffect } from 'react';

import { useLocalVaultActions, useLocalVaultState, useReviewMark, VaultConflictError } from '@/entities/vault-session';
import { ownDraftKey, useAnswerDrafts, type AnswerPassage, type DocumentAnswers } from '@/features/question-answer';
import { call } from '@/shared/lib/atlas-client/call';
import { CodedFailure } from '@/shared/lib/failures/failure-code';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { versionOf } from '@/shared/lib/vault-folder/checked-save';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { readDocumentAnswers } from '@/shared/lib/vault-folder/native-vault/tauri-document-answers';
import { withoutByteOrderMark } from '@/shared/lib/vault-folder/strict-utf8-text';

import type { ForYouKeptRow } from './for-you-row';
import { keptAnswers, useKeptState, without, type KeptRefusal, type LandedAnswer } from './kept-answers-store';

export interface KeptAnswers {
  draftOf: (row: ForYouKeptRow) => string;
  onDraft: (row: ForYouKeptRow, text: string) => void;
  landedOf: (row: Pick<ForYouKeptRow, 'slug'>) => LandedAnswer | null;
  busyOf: (row: Pick<ForYouKeptRow, 'slug'>) => boolean;
  refusedOf: (row: Pick<ForYouKeptRow, 'slug'>) => KeptRefusal | null;
  onWrite: (row: ForYouKeptRow) => void;
  onUndo: (row: ForYouKeptRow) => void;
  /** The person's own mark that the document is decided, which no agent can write. */
  onDecided: (row: ForYouKeptRow) => void;
  /** Lets go of the landed answer, so the document's next question can be answered. */
  onNextQuestion: (row: ForYouKeptRow) => void;
}

/** What is decided in the document: its reason for waiting, or without one its first question. */
export const keptQuestionOf = (row: Pick<ForYouKeptRow, 'note' | 'questions'>): string | null => (row.note ? null : (row.questions[0]?.statement ?? null));

/** The passage the save brought, or `null` when the document still asks or holds no more answers than before. */
export function landedPassage(before: DocumentAnswers, after: DocumentAnswers, question: string | null): AnswerPassage | null {
  const timesAsked = ({ questions }: DocumentAnswers) => questions.filter(({ statement }) => statement === question).length;
  // A document may ask the same twice: one answer settles one of them.
  if (question !== null && timesAsked(after) >= timesAsked(before)) return null;
  const left = before.passages.map(({ stamp, text }) => `${stamp}\0${text}`);
  const fresh = after.passages.filter(({ stamp, text }) => {
    const at = left.indexOf(`${stamp}\0${text}`);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
  return fresh[0] ?? null;
}

/**
 * A person's answer in a document kept for them. No agent may write there (`write_gates`), so Atlas
 * puts the words in as typed, with the dated mark every answer carries, and nothing leaves the Mac.
 * The document is read again before it is called written, and stays kept until the person marks it decided.
 */
export function useKeptAnswers(rootPath: string | null): KeptAnswers {
  const { fileHandles, manifest, shownHandle } = useLocalVaultState('fileHandles', 'manifest', 'shownHandle');
  const { saveDoc } = useLocalVaultActions();
  const reviews = useReviewMark();
  const [drafts, changeDrafts] = useAnswerDrafts();
  const folder = rootPath ?? '';
  const { landed, busy, refused } = useKeptState(folder);
  /** False while another folder opens: the path is already the new one's, the documents and files still the old one's. */
  const isFolderShown = shownHandle != null && getTauriVaultRootPath(shownHandle) === rootPath;
  const isReserved = useCallback((slug: string) => manifest?.docs.find((doc) => doc.slug === slug)?.frontmatter.review_state === 'human_decides', [manifest]);

  const keyOf = (row: ForYouKeptRow) => ownDraftKey('kept', rootPath, row.slug, keptQuestionOf(row));
  const readOf = useCallback(async (slug: string) => {
    const file = await fileHandles.get(slug)?.getFile();
    if (!file) throw new Error(`no file handle for "${slug}"`);
    const seen = await versionOf(file);
    if (!('text' in seen)) throw new CodedFailure('not-utf8', `${slug}.md`);
    return { text: seen.text, mtime: file.lastModified };
  }, [fileHandles]);

  // A document that waits again with another text holds another decision. While it does not wait its
  // answer stays: Undo of the mark that decided it puts the written text back, and the answer with it.
  useEffect(() => {
    if (!isFolderShown) return;
    let isOver = false;
    for (const [slug, { after }] of Object.entries(landed)) {
      if (busy.has(slug) || !isReserved(slug)) continue;
      const listed = manifest?.docs.find((doc) => doc.slug === slug)?.mtime;
      void readOf(slug).then(({ text, mtime }) => {
        // A file newer than the list is judged once the list has it.
        if (isOver || mtime !== listed || withoutByteOrderMark(text) === withoutByteOrderMark(after)) return;
        keptAnswers.change(folder, (now) => (now.landed[slug]?.after === after ? { landed: without(now.landed, slug) } : {}));
      }).catch((error: unknown) => console.error('[kept-answer] read failed', error));
    }
    return () => { isOver = true; };
  }, [busy, folder, isFolderShown, isReserved, landed, manifest, readOf]);

  const pressing = async (slug: string, work: () => Promise<KeptRefusal | null>, isUndo = false) => {
    if (!isFolderShown || keptAnswers.read(folder).busy.has(slug)) return;
    keptAnswers.change(folder, (now) => ({ busy: new Set(now.busy).add(slug), refused: without(now.refused, slug) }));
    const why = await work().catch((error: unknown): KeptRefusal => {
      console.error('[kept-answer] write failed', error);
      const isChanged = error instanceof VaultConflictError;
      return isUndo ? (isChanged ? 'undoChanged' : 'undoFailed') : isChanged ? 'changed' : 'failed';
    });
    keptAnswers.change(folder, (now) => ({
      busy: new Set([...now.busy].filter((other) => other !== slug)),
      refused: why === null ? now.refused : { ...now.refused, [slug]: why },
    }));
  };

  const write = async (row: ForYouKeptRow): Promise<KeptRefusal | null> => {
    const { slug } = row;
    const question = keptQuestionOf(row);
    const key = keyOf(row);
    const typed = drafts[key] ?? '';
    if (rootPath === null || typed.trim() === '') return null;
    // The document as it stands on this screen: a later one was not in front of the person, and an unkept one is an agent's to write.
    const shown = manifest?.docs.find((doc) => doc.slug === slug);
    if (!shown || !isReserved(slug)) return 'changed';
    const asked = await readDocumentAnswers(rootPath, slug);
    const { text: before } = await readOf(slug);
    const text = withoutByteOrderMark(before);
    if (asked === null) return 'gone';
    const edited = await call('vault_answered_text', { text, question, answer: typed, date: todayStamp() });
    if (edited.kind === 'failed') return 'failed';
    if (edited.value === null) return 'gone';
    const after = await saveDoc(slug, before.slice(0, before.length - text.length) + edited.value, { expectedText: text, expectedMtime: shown.mtime });
    // eslint-disable-next-line no-restricted-syntax -- an unread document has no passage, which the card says in words
    const now = await readDocumentAnswers(rootPath, slug).catch(() => null);
    const passage = now === null ? null : landedPassage(asked, now, question);
    keptAnswers.land(folder, slug, { before, after, typed, question, passage });
    if (passage !== null) changeDrafts((held) => ({ ...held, [key]: held[key] === typed ? '' : (held[key] ?? '') }));
    return null;
  };

  const undo = async ({ slug }: ForYouKeptRow): Promise<KeptRefusal | null> => {
    const answer = keptAnswers.read(folder).landed[slug];
    if (!answer) return null;
    await saveDoc(slug, answer.before, { expectedText: answer.after });
    keptAnswers.change(folder, (now) => ({ landed: without(now.landed, slug) }));
    const key = ownDraftKey('kept', rootPath, slug, answer.question);
    changeDrafts((held) => ((held[key] ?? '').trim() === '' ? { ...held, [key]: answer.typed } : held));
    return null;
  };

  return {
    draftOf: (row) => drafts[keyOf(row)] ?? '',
    onDraft: (row, text) => {
      if (refused[row.slug]) keptAnswers.change(folder, (now) => ({ refused: without(now.refused, row.slug) }));
      changeDrafts((held) => ({ ...held, [keyOf(row)]: text }));
    },
    landedOf: ({ slug }) => landed[slug] ?? null,
    busyOf: ({ slug }) => !isFolderShown || busy.has(slug) || reviews.busy,
    refusedOf: ({ slug }) => refused[slug] ?? null,
    onWrite: (row) => void pressing(row.slug, () => write(row)),
    onUndo: (row) => void pressing(row.slug, () => undo(row), true),
    onDecided: (row) => {
      const doc = manifest?.docs.find(({ slug }) => slug === row.slug);
      if (doc) void reviews.release(doc);
    },
    onNextQuestion: ({ slug }) => keptAnswers.change(folder, (now) => ({ landed: without(now.landed, slug), refused: without(now.refused, slug) })),
  };
}
