/** What the answer's reader and words give this widget: the document read, the request, the outcome. */
import type { AcpTurnCompletion } from '@/features/acp-session';

export interface AskedQuestion {
  line: number;
  statement: string;
}

export interface AnswerPassage {
  line: number;
  text: string;
  stamp: string;
  under: string | null;
}

export interface DocumentAnswers {
  questions: AskedQuestion[];
  passages: AnswerPassage[];
}

export type AnswerOutcome = 'written' | 'keptOpen' | 'notWritten' | 'lost' | 'unchanged' | 'partly';

export interface QuestionAnswer {
  read: (rootPath: string, slug: string) => Promise<DocumentAnswers | null>;
  buildRequest: (input: { slug: string; question: string; answer: string; today: string; vaultRoot: string; locale: string }) => string;
  outcome: (input: {
    before: DocumentAnswers;
    after: DocumentAnswers;
    statement: string;
    ended: AcpTurnCompletion['outcome'];
    wrote: boolean;
  }) => { outcome: AnswerOutcome; passage: AnswerPassage | null };
}

const notWired = (): never => {
  throw new Error('question-answer is not wired');
};

/** Replaced by the reader's and the words' own functions once both slices are merged. */
export const questionAnswer: QuestionAnswer = { read: notWired, buildRequest: notWired, outcome: notWired };
