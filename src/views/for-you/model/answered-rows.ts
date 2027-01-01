import { statementKey } from '@/features/question-answer';
import type { RowDocument } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';
import type { AnswerTurn } from '@/widgets/agent-talk-panel';

import { answerStageOf, canLetGo } from './answer-turn';
import type { ForYouKeptRow, ForYouQuestionRow, ForYouRow } from './for-you-row';

/** Questions by `statementKey`, each as it stood when its answer was sent. */
export type SentQuestions = ReadonlyMap<string, ForYouQuestionRow>;

/**
 * The documents' rows with every answered question kept in its place: one the document still asks
 * remembers how it stood, and one it no longer asks stays as `left`, over the document as it now
 * reads. Without this a written answer would take its own result off the screen. O(rows).
 */
export function withAnsweredRows(
  rows: readonly (ForYouKeptRow | ForYouQuestionRow)[],
  sent: SentQuestions,
  documents: ReadonlyMap<string, RowDocument>,
): readonly (ForYouKeptRow | ForYouQuestionRow)[] {
  if (sent.size === 0) return rows;
  const asked = new Set<string>();
  const merged = rows.map((row) => {
    const asSent = row.kind === 'question' ? sent.get(statementKey(row)) : undefined;
    if (!asSent) return row;
    asked.add(statementKey(asSent));
    return { ...row, asSent };
  });
  const left = [...sent].flatMap(([key, asSent]) =>
    asked.has(key) ? [] : [{ ...asSent, asSent, left: true, document: documents.get(asSent.slug) ?? asSent.document }],
  );
  return [...merged, ...left];
}

/**
 * The turns whose answer was written and whose question the document asks again: somebody took the
 * answer out since, and its result says what is no longer so. With copies of one question in a
 * document, another one may be what it asks. `rows` are read after the answers settled. O(rows).
 */
export function askedAgain(rows: readonly (ForYouKeptRow | ForYouQuestionRow)[], turns: ReadonlyMap<string, AnswerTurn>): string[] {
  const again = new Set(rows.flatMap((row) => (row.kind === 'question' && row.asSent && !row.left && !row.copy && !row.asSent.copy ? [statementKey(row)] : [])));
  return [...turns.values()].filter((turn) => answerStageOf(turn) === 'written' && canLetGo(turn) && again.has(statementKey(turn))).map(({ key }) => key);
}

/**
 * The questions the document of `row` asks now that hold no answer yet: where words typed for a
 * question it no longer asks can go. Atlas does not say which one is `row` reworded. O(rows).
 */
export function questionsToMoveTo(
  row: ForYouQuestionRow,
  rows: readonly ForYouRow[],
  isFree: (row: ForYouQuestionRow) => boolean,
): readonly ForYouQuestionRow[] {
  return rows.filter((candidate): candidate is ForYouQuestionRow =>
    candidate.kind === 'question' && candidate.slug === row.slug && !candidate.left && candidate.copy === undefined && candidate.document !== null && isFree(candidate));
}

/** A question as its half-written answer remembers it: by its document and its own words. */
export type DraftedQuestion = Pick<ForYouQuestionRow, 'slug' | 'statement'>;

/** A question of one folder: the page stays while another folder opens under it. */
export interface InHand {
  rootPath: string | null;
  question: DraftedQuestion;
}

/** What a concept is called, by its slug. */
export type ConceptLabels = ReadonlyMap<string, Pick<ForYouQuestionRow, 'name' | 'domain'>>;

/**
 * The rows with each question its document asks nowhere marked `gone`, and one more for every such
 * question the person has words typed for, or whose field they stand in (`inHand`). Without it nothing
 * on screen leads to those words any more, though quitting still asks about them, and what they type
 * next lands in another item. A document set aside for the person takes no answer either, so its
 * questions stay the same way, `setAside`. A line only Unverified answers is not gone: its words go on
 * there. `reread` is false while the rows are older than the latest answer's end, when an undone
 * question may be back. O(rows + drafts).
 */
export function withGoneQuestions(
  rows: readonly (ForYouKeptRow | ForYouQuestionRow)[],
  { drafted, inHand = null, documents, labels = new Map(), reread = true }: {
    drafted: readonly DraftedQuestion[];
    inHand?: DraftedQuestion | null;
    documents: ReadonlyMap<string, RowDocument>;
    /** What concepts no row names any more were called. */
    labels?: ConceptLabels;
    reread?: boolean;
  },
): readonly (ForYouKeptRow | ForYouQuestionRow)[] {
  const words = new Set(drafted.map(statementKey));
  const setAside = new Set(rows.flatMap((row) => (row.kind === 'kept' ? [row.slug] : [])));
  const goneAs = (question: DraftedQuestion): Pick<ForYouQuestionRow, 'left' | 'gone' | 'setAside'> => ({
    left: true, gone: words.has(statementKey(question)) ? 'words' : 'empty', ...(setAside.has(question.slug) ? { setAside: true } : {}),
  });
  const onlyInUnverified = (question: DraftedQuestion) =>
    !setAside.has(question.slug) && documents.get(question.slug)?.unverified.some((line) => line.statement === question.statement) === true;
  const told = rows.map((row) => (reread && row.kind === 'question' && row.left && !onlyInUnverified(row) ? { ...row, ...goneAs(row) } : row));
  const shown = new Set(rows.flatMap((row) => (row.kind === 'question' ? [statementKey(row)] : [])));
  const concepts = new Map([...labels, ...rows.map(({ slug, name, domain }) => [slug, { name, domain }] as const)]);
  const held = (inHand === null || words.has(statementKey(inHand)) ? drafted : [...drafted, inHand])
    .filter((question) => !shown.has(statementKey(question)) && !onlyInUnverified(question))
    .map(({ slug, statement }): ForYouQuestionRow => ({
      kind: 'question', slug, line: null, statement, name: null, domain: null, ...concepts.get(slug), document: documents.get(slug) ?? null, ...goneAs({ slug, statement }),
    }));
  return [...told, ...held];
}
