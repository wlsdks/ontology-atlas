import { answerOutcome, buildAnswerRequest, type DocumentAnswers } from '@/features/question-answer';

/** What a turn takes from outside this widget, so a test can stand in for the document on disk. */
export interface QuestionAnswer {
  read: (rootPath: string, slug: string) => Promise<DocumentAnswers | null>;
  buildRequest: typeof buildAnswerRequest;
  outcome: typeof answerOutcome;
}

const notWired = (): never => {
  throw new Error('readDocumentAnswers is not wired');
};

/** `read` is replaced by the bridge's `readDocumentAnswers` once the reader is merged. */
export const questionAnswer: QuestionAnswer = { read: notWired, buildRequest: buildAnswerRequest, outcome: answerOutcome };
