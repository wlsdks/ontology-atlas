import { passageWords, type AnswerOutcome, type AnswerPassage } from '@/features/question-answer';
import type { RowDocument } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';
import type { AnswerTurn, FolderAgents } from '@/widgets/agent-talk-panel';

import type { ForYouQuestionRow } from './for-you-row';

/**
 * What the question's item shows: `planned` before anything is sent; `connecting`, `writing` and
 * `asking` while the turn runs; then what the document says became of the answer, or `unread`.
 */
export type AnswerStage = 'planned' | 'connecting' | 'writing' | 'asking' | AnswerOutcome | 'unread' | 'undone';

export function answerStageOf(turn: AnswerTurn | null): AnswerStage {
  if (turn === null) return 'planned';
  if (turn.phase === 'settled') return turn.outcome ?? 'unread';
  if (turn.phase === 'stopping' || turn.phase === 'reading') return 'writing';
  return turn.phase;
}

/** The turn still runs: its answer cannot be edited or sent again, and its question is out of the counts. */
export function isUnderWay(turn: AnswerTurn | null): boolean {
  return turn !== null && turn.phase !== 'settled' && turn.phase !== 'undone';
}

/** Whether a result can go: its turn is over, and so is its undo. */
export function canLetGo(turn: AnswerTurn): boolean {
  return !isUnderWay(turn) && turn.undo !== 'running';
}

/**
 * What the folder's agents do, for the next answer: a finished turn's document is still being read
 * back after its agent stopped, and until then no other answer goes.
 */
export function folderForAnswers(agents: FolderAgents, turns: ReadonlyMap<string, AnswerTurn>): FolderAgents {
  return agents === 'free' && [...turns.values()].some(isUnderWay) ? 'working' : agents;
}

/** The person's words and what the document holds stand as one pair: there is nothing to type here any more. */
const PAIRED: ReadonlySet<AnswerStage> = new Set(['written', 'lost', 'partly', 'unread']);
export const isPaired = (stage: AnswerStage): boolean => PAIRED.has(stage);

/** Whether the question has left its document. */
export const isQuestionGone = (stage: AnswerStage): boolean => stage === 'written' || stage === 'lost';

/** Whether nothing can be sent for the question any more: it is gone, with no answer on its way or in its place. */
export const isQuestionClosed = (row: Partial<Pick<ForYouQuestionRow, 'gone'>>, turn: AnswerTurn | null): boolean =>
  row.gone !== undefined && !isUnderWay(turn) && !isPaired(answerStageOf(turn));

/** Whether the item holds a result only the person can clear: the pair, or a question its document no longer asks. */
export function isResultHeld(row: Partial<Pick<ForYouQuestionRow, 'left' | 'gone'>>, turn: AnswerTurn | null): boolean {
  const stage = answerStageOf(turn);
  return isPaired(stage) || (row.left === true && turn?.phase === 'settled') || (row.gone === 'empty' && (turn === null || stage === 'undone'));
}

/**
 * Where a question stands by its document, not by its turn: `asked` while the document asks it, so
 * it waits and counts; `answered` while its answer is being written or stands there; `check` when
 * it is gone and Atlas cannot say the answer took its place.
 */
export type QuestionStanding = 'asked' | 'answered' | 'check';

/** What a question's group and its item are called, by where it stands. */
export const QUESTION_GROUP = { asked: 'groupQuestions', answered: 'groupAnswered', check: 'groupCheck' } as const satisfies Record<QuestionStanding, string>;

export function questionStandingOf(row: Partial<Pick<ForYouQuestionRow, 'left' | 'gone'>>, turn: AnswerTurn | null): QuestionStanding {
  const stage = answerStageOf(turn);
  if (isUnderWay(turn) || stage === 'written') return 'answered';
  if (stage === 'lost') return 'check';
  // An undone question is back in its document until a read says otherwise.
  if (!row.left || (stage === 'undone' && !row.gone)) return 'asked';
  return stage === 'keptOpen' ? 'answered' : 'check';
}

export type RowMark = 'draft' | 'writing' | 'asking' | 'written' | 'keptOpen';

/** What the queue says of a question the person has begun to answer; `null` for one they have not. */
export function rowMarkOf(turn: AnswerTurn | null, draft: string): RowMark | null {
  const stage = answerStageOf(turn);
  if (stage === 'connecting' || stage === 'writing') return 'writing';
  if (stage === 'asking' || stage === 'written') return stage;
  // The words stand beside what the document holds, with no field to go on writing in.
  if (isPaired(stage)) return null;
  if (draft.trim() !== '') return 'draft';
  return stage === 'keptOpen' ? 'keptOpen' : null;
}

export type AnswerSection = 'Includes' | 'Excludes' | 'Uncertainty';

/** The heading of the document's list an answer stands in; `null` in its opening, or where the row does not show it. */
export function answerSectionOf(document: RowDocument | null, passage: AnswerPassage | null): AnswerSection | null {
  if (!passage) return null;
  if (passage.under !== null) return 'Uncertainty';
  const holds = (lines: readonly string[] = []) => lines.some((line) => line.includes(passage.text));
  if (holds(document?.includes)) return 'Includes';
  if (holds(document?.excludes)) return 'Excludes';
  return holds(document?.unverified.map((line) => line.statement)) ? 'Uncertainty' : null;
}

/**
 * What the turn added, out of a passage that also holds what stood before it. The reader takes a
 * whole paragraph as the passage, since nothing in a paragraph marks where an answer begins; the
 * question and the document as they were before the turn do. O(length of the document's text).
 */
export function addedWords(passage: AnswerPassage, before: RowDocument | null, statement: string): string {
  const earlier = [statement, ...(before === null ? [] : [before.definition, ...before.excludes, ...before.includes, ...before.unverified.map((line) => line.statement)])]
    .filter((text): text is string => Boolean(text) && passage.text.startsWith(text!))
    .sort((a, b) => b.length - a.length)[0];
  return passageWords(passage, earlier?.length) || passageWords(passage);
}
