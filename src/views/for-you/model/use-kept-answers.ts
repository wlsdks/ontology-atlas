import { useCallback, useRef, useState } from 'react';

import { useLocalVaultActions, useLocalVaultState, useReviewMark, useVaultSessionIdentityScope, VaultConflictError } from '@/entities/vault-session';
import { ownDraftKey, useAnswerDrafts, type AnswerPassage, type DocumentAnswers } from '@/features/question-answer';
import { call } from '@/shared/lib/atlas-client/call';
import { CodedFailure } from '@/shared/lib/failures/failure-code';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { versionOf } from '@/shared/lib/vault-folder/checked-save';
import { readDocumentAnswers } from '@/shared/lib/vault-folder/native-vault/tauri-document-answers';
import { withoutByteOrderMark } from '@/shared/lib/vault-folder/strict-utf8-text';

import type { ForYouKeptRow } from './for-you-row';

/** What a person wrote into a document only they decide, kept for the app's run so its Undo stays. */
export interface LandedAnswer {
  /** The whole file before the press, a byte order mark included, which Undo writes back over `after` alone. */
  before: string;
  after: string;
  typed: string;
  /** The question answered; `null` for the document as a whole. */
  question: string | null;
  /** Null when the document, read again after the save, did not show the answer: it is not called written. */
  passage: AnswerPassage | null;
}

/** Why a press wrote nothing. `changed`: the document is no longer the one that was read. */
export type KeptRefusal = 'gone' | 'changed' | 'failed';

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
  if (question !== null && after.questions.some(({ statement }) => statement === question)) return null;
  const left = before.passages.map(({ stamp, text }) => `${stamp}\0${text}`);
  const fresh = after.passages.filter(({ stamp, text }) => {
    const at = left.indexOf(`${stamp}\0${text}`);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
  return fresh[0] ?? null;
}

type Landed = Readonly<Record<string, LandedAnswer>>;
const NOTHING: Landed = {};
const without = <Value,>(held: Readonly<Record<string, Value>>, slug: string) => Object.fromEntries(Object.entries(held).filter(([key]) => key !== slug)) as Record<string, Value>;

/**
 * A person's answer in a document kept for them. No agent may write there (`write_gates`), so Atlas
 * puts the words in as typed, with the dated mark every answer carries, and nothing leaves the Mac.
 * The document is read again before it is called written, and stays kept until the person marks it decided.
 */
export function useKeptAnswers(rootPath: string | null): KeptAnswers {
  const identity = useVaultSessionIdentityScope();
  const { fileHandles, manifest } = useLocalVaultState('fileHandles', 'manifest');
  const { saveDoc } = useLocalVaultActions();
  const reviews = useReviewMark();
  const [drafts, changeDrafts] = useAnswerDrafts();
  const [landed, setLanded] = useArrivalMemory<Landed>(`${identity}:kept-answers`, NOTHING);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [refused, setRefused] = useState<Readonly<Record<string, KeptRefusal>>>({});
  const pressed = useRef(new Set<string>());

  const keyOf = (row: ForYouKeptRow) => ownDraftKey('kept', rootPath, row.slug, keptQuestionOf(row));
  const textOf = useCallback(async (slug: string) => {
    const file = await fileHandles.get(slug)?.getFile();
    if (!file) throw new Error(`no file handle for "${slug}"`);
    const seen = await versionOf(file);
    if (!('text' in seen)) throw new CodedFailure('not-utf8', `${slug}.md`);
    return seen.text;
  }, [fileHandles]);

  /** One press at a time for each document. */
  const pressing = async (slug: string, work: () => Promise<KeptRefusal | null>) => {
    if (pressed.current.has(slug)) return;
    pressed.current.add(slug);
    setBusy(new Set(pressed.current));
    setRefused((was) => without(was, slug));
    const why = await work().catch((error: unknown): KeptRefusal => {
      console.error('[kept-answer] write failed', error);
      return error instanceof VaultConflictError ? 'changed' : 'failed';
    });
    pressed.current.delete(slug);
    setBusy(new Set(pressed.current));
    if (why !== null) setRefused((was) => ({ ...was, [slug]: why }));
  };

  const write = async (row: ForYouKeptRow): Promise<KeptRefusal | null> => {
    const { slug } = row;
    const question = keptQuestionOf(row);
    const key = keyOf(row);
    const typed = drafts[key] ?? '';
    if (rootPath === null || typed.trim() === '') return null;
    const asked = await readDocumentAnswers(rootPath, slug);
    const before = await textOf(slug);
    const text = withoutByteOrderMark(before);
    if (asked === null) return 'gone';
    const edited = await call('vault_answered_text', { text, question, answer: typed, date: todayStamp() });
    if (edited.kind === 'failed') return 'failed';
    if (edited.value === null) return 'gone';
    const after = await saveDoc(slug, before.slice(0, before.length - text.length) + edited.value, { expectedText: text });
    // eslint-disable-next-line no-restricted-syntax -- an unread document has no passage, which the card says in words
    const now = await readDocumentAnswers(rootPath, slug).catch(() => null);
    const passage = now === null ? null : landedPassage(asked, now, question);
    setLanded({ ...landed, [slug]: { before, after, typed, question, passage } });
    if (passage !== null) changeDrafts((held) => ({ ...held, [key]: held[key] === typed ? '' : (held[key] ?? '') }));
    return null;
  };

  const undo = async ({ slug }: ForYouKeptRow): Promise<KeptRefusal | null> => {
    const answer = landed[slug];
    if (!answer) return null;
    await saveDoc(slug, answer.before, { expectedText: answer.after });
    setLanded(without(landed, slug));
    const key = ownDraftKey('kept', rootPath, slug, answer.question);
    changeDrafts((held) => ((held[key] ?? '').trim() === '' ? { ...held, [key]: answer.typed } : held));
    return null;
  };

  return {
    draftOf: (row) => drafts[keyOf(row)] ?? '',
    onDraft: (row, text) => {
      setRefused((was) => without(was, row.slug));
      changeDrafts((held) => ({ ...held, [keyOf(row)]: text }));
    },
    landedOf: ({ slug }) => landed[slug] ?? null,
    busyOf: ({ slug }) => busy.has(slug) || reviews.busy,
    refusedOf: ({ slug }) => refused[slug] ?? null,
    onWrite: (row) => void pressing(row.slug, () => write(row)),
    onUndo: (row) => void pressing(row.slug, () => undo(row)),
    onDecided: (row) => {
      const doc = manifest?.docs.find(({ slug }) => slug === row.slug);
      if (doc) void reviews.release(doc);
    },
    onNextQuestion: ({ slug }) => setLanded(without(landed, slug)),
  };
}
