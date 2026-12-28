import type { AnswerSubject } from '../lib/answer-request';
import type { AnswerPassage, DocumentAnswers } from '@/shared/lib/vault-folder/native-vault/tauri-document-answers';

/**
 * What became of an answer: the question gone and the answer in the document (`written`), the question
 * still asked with the answer beneath it (`keptOpen`), still asked with no answer (`notWritten`), gone
 * with no answer (`lost`), a turn that ended early with nothing changed (`unchanged`), or a document
 * left between those (`partly`).
 */
export type AnswerOutcome = 'written' | 'keptOpen' | 'notWritten' | 'lost' | 'unchanged' | 'partly';

export interface AnswerOutcomeInput {
  /** The document as the turn found it, and as it left it. */
  before: DocumentAnswers;
  after: DocumentAnswers;
  statement: string;
  /** A correction answers no question, so its passage alone says it was written. */
  subject?: AnswerSubject;
  ended: 'completed' | 'cancelled' | 'failed';
  /** The turn wrote to the folder. */
  wrote: boolean;
}

/** The passages of `from` that `other` does not hold, each match used once; a passage's line may move. */
function unmatched(from: readonly AnswerPassage[], other: readonly AnswerPassage[]): AnswerPassage[] {
  const key = ({ stamp, text }: AnswerPassage) => `${stamp}\u0000${text}`;
  const left = new Map<string, number>();
  for (const passage of other) left.set(key(passage), (left.get(key(passage)) ?? 0) + 1);
  return from.filter((passage) => {
    const matches = left.get(key(passage)) ?? 0;
    if (matches > 0) left.set(key(passage), matches - 1);
    return matches === 0;
  });
}

/** A stamp with no words beside it answers nothing. */
const saysSomething = ({ text }: AnswerPassage) => text.trim() !== '';

const withStamp = (passages: readonly AnswerPassage[], stamp: string) => passages.filter((passage) => passage.stamp === stamp);

/** The new passage, or `null` where an older one reworded in the same turn cannot be told from it. */
function theNewOne(arrived: readonly AnswerPassage[], departed: readonly AnswerPassage[]): AnswerPassage | null {
  return arrived.length === 1 || departed.length === 0 ? (arrived[0] ?? null) : null;
}

/** What the document says became of the answer. The agent's own words about it are never asked for. */
export function answerOutcome({ before, after, statement, subject, ended, wrote }: AnswerOutcomeInput): { outcome: AnswerOutcome; passage: AnswerPassage | null } {
  if (subject === 'correction') {
    const added = unmatched(after.passages, before.passages).filter(saysSomething);
    const passage = theNewOne(added, unmatched(before.passages, after.passages).filter(saysSomething));
    const changed = wrote || added.length > 0;
    if (ended !== 'completed') return changed ? { outcome: 'partly', passage } : { outcome: 'unchanged', passage: null };
    return passage ? { outcome: 'written', passage } : { outcome: changed ? 'partly' : 'notWritten', passage: null };
  }
  const timesAsked = ({ questions }: DocumentAnswers) => questions.filter((question) => question.statement === statement).length;
  const stillAsked = timesAsked(after) > 0;
  // With one of two copies gone, an answer beneath the copy that stays cannot be told from one in the other's place.
  const leftOpen = stillAsked && timesAsked(after) >= timesAsked(before);
  const beneathQuestion = (passage: AnswerPassage) => passage.under === statement;

  const newPassages = unmatched(after.passages, before.passages);
  const arrived = newPassages.filter(saysSomething);
  const gonePassages = unmatched(before.passages, after.passages);
  const departed = gonePassages.filter(saysSomething);
  // An earlier answer to this question makes way for the new one, so only the others count as reworded.
  const reworded = departed.filter((passage) => !beneathQuestion(passage));
  const beneath = leftOpen ? arrived.filter(beneathQuestion) : [];
  const added = arrived.filter(({ stamp }) => withStamp(arrived, stamp).length > withStamp(reworded, stamp).length);

  const passage =
    beneath.length > 0 ? theNewOne(beneath, departed.filter(beneathQuestion))
    : added.length > 0 ? theNewOne(added, reworded.filter(({ stamp }) => withStamp(added, stamp).length > 0))
    : null;

  if (ended !== 'completed') {
    const changed = wrote || newPassages.length > 0 || gonePassages.length > 0 || timesAsked(after) !== timesAsked(before);
    return changed ? { outcome: 'partly', passage } : { outcome: 'unchanged', passage: null };
  }
  if (beneath.length > 0) return { outcome: 'keptOpen', passage };
  if (added.length === 0) return { outcome: stillAsked ? 'notWritten' : 'lost', passage: null };
  // An answer on the question's own line ends the line, so the reader lists no question there; it still stands.
  const joined = added.some(({ text }) => text.startsWith(statement));
  if (stillAsked || joined) return { outcome: 'partly', passage };
  const underNewQuestion = passage?.under != null && !before.questions.some((question) => question.statement === passage.under);
  return { outcome: underNewQuestion ? 'keptOpen' : 'written', passage };
}
