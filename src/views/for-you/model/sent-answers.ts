import { useMemo, useSyncExternalStore } from 'react';

import { statementKey } from '@/features/question-answer';
import { answerTurns, type AnswerTurn } from '@/widgets/acp-chat-panel';

import { isUnderWay } from './answer-turn';
import type { SentQuestions } from './answered-rows';
import type { ForYouQuestionRow } from './for-you-row';

/** Each question sent from this page as it stood at the press, by its turn; kept while the app runs, so a result waits for a person who left. */
const sentRows = new Map<string, ForYouQuestionRow>();

/** Results stay until the person moves on from them, so the oldest one gives way past this many. */
export const KEPT_ANSWERS = 64;

/** Holds the question as it stands now; the answer to it may take it out of its document. */
export function keepSentRow(key: string, { asSent: _asSent, left: _left, ...asked }: ForYouQuestionRow): void {
  sentRows.delete(key);
  sentRows.set(key, asked);
  if (sentRows.size > KEPT_ANSWERS) forgetAnswer(sentRows.keys().next().value!);
}

/** Lets go of a result the person moved on from. */
export function forgetAnswer(key: string): void {
  answerTurns.forget(key);
  if (!answerTurns.read().has(key)) sentRows.delete(key);
}

export interface FolderAnswers {
  /** This folder's answers, by turn. */
  turns: ReadonlyMap<string, AnswerTurn>;
  sent: SentQuestions;
  /** The documents whose question may be gone, which Rust describes all the same. */
  answered: readonly string[];
  /** Changes when an answer settled or was undone, so the documents are read again. */
  stamp: string;
}

export function folderAnswersOf(all: ReadonlyMap<string, AnswerTurn>, rootPath: string | null, rows: ReadonlyMap<string, ForYouQuestionRow> = sentRows): FolderAnswers {
  const turns = new Map([...all].filter(([, turn]) => turn.rootPath === rootPath));
  const over = [...turns.values()].filter((turn) => !isUnderWay(turn));
  return {
    turns,
    sent: new Map([...turns.keys()].flatMap((key) => {
      const row = rows.get(key);
      return row ? [[statementKey(row), row] as const] : [];
    })),
    answered: [...new Set(over.filter((turn) => turn.phase === 'settled').map((turn) => turn.slug))].sort(),
    stamp: over.map((turn) => `${turn.key}:${turn.startedAt}:${turn.phase}`).join('\n'),
  };
}

/** The answers sent in this folder, as they stand now. */
export function useFolderAnswers(rootPath: string | null): FolderAnswers {
  const all = useSyncExternalStore(answerTurns.subscribe, answerTurns.read, answerTurns.read);
  return useMemo(() => folderAnswersOf(all, rootPath), [all, rootPath]);
}
