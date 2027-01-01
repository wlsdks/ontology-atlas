import { useCallback, useEffect } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVaultActions, useLocalVaultState, useReviewMark, VaultConflictError } from '@/entities/vault-session';
import { ownDraftKey, useAnswerDrafts, type AnswerPassage, type DocumentAnswers } from '@/features/question-answer';
import { useIsFolderShown } from '@/features/vault-ontology';
import { call } from '@/shared/lib/atlas-client/call';
import { CodedFailure } from '@/shared/lib/failures/failure-code';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { versionOf } from '@/shared/lib/vault-folder/checked-save';
import { readDocumentAnswers } from '@/shared/lib/vault-folder/native-vault/tauri-document-answers';
import { withoutByteOrderMark } from '@/shared/lib/vault-folder/strict-utf8-text';

import { conceptNameOf, type ForYouKeptRow } from './for-you-row';
import { heldOf, keptAnswers, useKeptState, without, type KeptRefusal, type LandedAnswer } from './kept-answers-store';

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

/** The letters and digits alone: what a passage keeps of the words typed, whatever marks stand around them. */
const lettersOf = (text: string) => text.replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

/** The passage the save brought, or `null` when the document still asks or holds the words typed no more often than before. */
export function landedPassage(before: DocumentAnswers, after: DocumentAnswers, question: string | null, typed: string): AnswerPassage | null {
  const timesAsked = ({ questions }: DocumentAnswers) => questions.filter(({ statement }) => statement === question).length;
  // A document may ask the same twice: one answer settles one of them.
  if (question !== null && timesAsked(after) >= timesAsked(before)) return null;
  const left = before.passages.map(({ stamp, text }) => `${stamp}\0${text}`);
  const fresh = after.passages.filter(({ stamp, text }) => {
    const at = left.indexOf(`${stamp}\0${text}`);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
  // Ticking the question joins an older answer beneath it to its words, which makes that one new too.
  const words = lettersOf(typed);
  return fresh.findLast(({ text }) => lettersOf(text).endsWith(words)) ?? null;
}

/** Whether the document has the answer as it was written, and asks its question no more. */
const holdsAnswer = (now: DocumentAnswers | null, { question, passage }: LandedAnswer) =>
  now !== null && passage !== null && now.passages.some(({ stamp, text }) => stamp === passage.stamp && text === passage.text) && !now.questions.some(({ statement }) => statement === question);

/**
 * A person's answer in a document kept for them. No agent may write there (`write_gates`), so Atlas
 * puts the words in as typed, with the dated mark every answer carries, and nothing leaves the Mac.
 * The document is read again before it is called written, and stays kept until the person marks it decided.
 */
export function useKeptAnswers(rootPath: string | null): KeptAnswers {
  const { fileHandles, manifest } = useLocalVaultState('fileHandles', 'manifest');
  const { saveDoc } = useLocalVaultActions();
  const reviews = useReviewMark();
  const t = useTranslations('forYou.kept');
  const [drafts, changeDrafts] = useAnswerDrafts();
  const folder = rootPath ?? '';
  const { landed, busy, refused } = useKeptState(folder);
  const isFolderShown = useIsFolderShown(rootPath);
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
  // One edited while it waits keeps its answer for as long as the document does.
  useEffect(() => {
    if (!isFolderShown || rootPath === null) return;
    let isOver = false;
    const keep = (slug: string, { after }: LandedAnswer, next: Partial<LandedAnswer> | null) =>
      keptAnswers.change(folder, ({ landed: now }) => {
        const held = heldOf(now, slug);
        if (held?.after !== after) return {};
        return { landed: next === null ? without(now, slug) : { ...now, [slug]: { ...held, ...next } } };
      });
    for (const [slug, answer] of Object.entries(landed)) {
      if (busy.has(slug)) continue;
      const doc = manifest?.docs.find((each) => each.slug === slug);
      if (!isReserved(slug)) {
        if (doc && !answer.isDecided) keep(slug, answer, { isDecided: true });
        continue;
      }
      void readOf(slug).then(async ({ text, mtime }) => {
        // A file newer than the list is judged once the list has it.
        if (isOver || mtime !== doc?.mtime) return;
        const isText = (known: string | undefined) => known !== undefined && withoutByteOrderMark(text) === withoutByteOrderMark(known);
        if (isText(answer.after) || isText(answer.waited)) {
          if (answer.isDecided) keep(slug, answer, { isDecided: false });
          return;
        }
        const isThere = !answer.isDecided && holdsAnswer(await readDocumentAnswers(rootPath, slug), answer);
        if (!isOver) keep(slug, answer, isThere ? { waited: text } : null);
      }).catch((error: unknown) => console.error('[kept-answer] read failed', error));
    }
    return () => { isOver = true; };
  }, [busy, folder, isFolderShown, isReserved, landed, manifest, readOf, rootPath]);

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
    const passage = now === null ? null : landedPassage(asked, now, question, typed);
    keptAnswers.land(folder, slug, { before, after, typed, question, passage });
    if (passage !== null) changeDrafts((held) => ({ ...held, [key]: held[key] === typed ? '' : (held[key] ?? '') }));
    return null;
  };

  const undo = async ({ slug }: ForYouKeptRow): Promise<KeptRefusal | null> => {
    const answer = heldOf(keptAnswers.read(folder).landed, slug);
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
      if (heldOf(refused, row.slug)) keptAnswers.change(folder, (now) => ({ refused: without(now.refused, row.slug) }));
      changeDrafts((held) => ({ ...held, [keyOf(row)]: text }));
    },
    landedOf: ({ slug }) => heldOf(landed, slug) ?? null,
    busyOf: ({ slug }) => !isFolderShown || busy.has(slug) || reviews.busy,
    refusedOf: ({ slug }) => heldOf(refused, slug) ?? null,
    onWrite: (row) => void pressing(row.slug, () => write(row)),
    onUndo: (row) => void pressing(row.slug, () => undo(row), true),
    onDecided: (row) => {
      const doc = manifest?.docs.find(({ slug }) => slug === row.slug);
      if (doc) void reviews.release(doc, { message: t('markedDecided'), name: conceptNameOf(row) });
    },
    onNextQuestion: ({ slug }) => keptAnswers.change(folder, (now) => ({ landed: without(now.landed, slug), refused: without(now.refused, slug) })),
  };
}
