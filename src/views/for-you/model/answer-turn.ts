import type { ToolLabel } from '@/features/acp-session';
import type { AnswerOutcome, AnswerPassage } from '@/features/question-answer';
import type { UndoHeldBack } from '@/shared/lib/agent-undo';
import type { RowDocument } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';

/** One answer on its way into its document, from the press to its result and its undo. */
export interface AnswerTurn {
  key: string;
  rootPath: string;
  slug: string;
  statement: string;
  /** The answer as the person typed it. */
  typed: string;
  agent: string;
  from: 'forYou' | 'unverified';
  phase: 'connecting' | 'writing' | 'asking' | 'stopping' | 'reading' | 'settled' | 'undone';
  startedAt: number;
  endedAt: number | null;
  /** The `chatWaits` key of the permission request the turn stands on. */
  waitKey: string | null;
  /** Whether this turn's writes can be undone; `null` until the agent has started. */
  undoable: boolean | null;
  steps: readonly { id: string; label: ToolLabel; file: string | null; at: number; endedAt: number | null }[];
  /** `null` on a settled turn whose document could not be read. */
  outcome: AnswerOutcome | null;
  passage: AnswerPassage | null;
  /** The agent's closing words. */
  said: string | null;
  undo: 'none' | 'ready' | 'running' | { refused: UndoHeldBack } | { failed: string };
}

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

/** The person's words and what the document holds stand as one pair: there is nothing to type here any more. */
const PAIRED: ReadonlySet<AnswerStage> = new Set(['written', 'lost', 'partly', 'unread']);
export const isPaired = (stage: AnswerStage): boolean => PAIRED.has(stage);

/** Whether the question has left its document. */
export const isQuestionGone = (stage: AnswerStage): boolean => stage === 'written' || stage === 'lost';

/**
 * Where a question stands by its document, not by its turn: `asked` while the document asks it, so
 * it waits and counts; `answered` while its answer is being written or stands there; `check` when
 * it is gone and Atlas cannot say the answer took its place.
 */
export type QuestionStanding = 'asked' | 'answered' | 'check';

/** What a question's group and its item are called, by where it stands. */
export const QUESTION_GROUP = { asked: 'groupQuestions', answered: 'groupAnswered', check: 'groupCheck' } as const satisfies Record<QuestionStanding, string>;

export function questionStandingOf(row: { left?: boolean }, turn: AnswerTurn | null): QuestionStanding {
  const stage = answerStageOf(turn);
  if (isUnderWay(turn) || stage === 'written') return 'answered';
  if (stage === 'lost') return 'check';
  // An undone question is back in its document, whether or not the rows were read again yet.
  if (!row.left || stage === 'undone') return 'asked';
  return stage === 'keptOpen' ? 'answered' : 'check';
}

export type RowMark = 'draft' | 'writing' | 'asking' | 'written' | 'keptOpen';

/** What the queue says of a question the person has begun to answer; `null` for one they have not. */
export function rowMarkOf(turn: AnswerTurn | null, draft: string): RowMark | null {
  const stage = answerStageOf(turn);
  if (stage === 'connecting' || stage === 'writing') return 'writing';
  if (stage === 'asking' || stage === 'written') return stage;
  if (draft.trim() !== '') return 'draft';
  return stage === 'keptOpen' ? 'keptOpen' : null;
}

/**
 * What the turn added, out of a passage that also holds what stood before it. The reader takes a
 * whole paragraph as the passage, since nothing in a paragraph marks where an answer begins; the
 * document as it was before the turn does. O(length of the document's text).
 */
export function addedWords(passage: string, before: RowDocument | null): string {
  if (before === null) return passage;
  const earlier = [before.definition, ...before.excludes, ...before.includes, ...before.unverified.map((line) => line.statement)]
    .filter((text): text is string => Boolean(text) && passage.startsWith(text!))
    .sort((a, b) => b.length - a.length)[0];
  const rest = earlier ? passage.slice(earlier.length).trim() : '';
  return rest || passage;
}
