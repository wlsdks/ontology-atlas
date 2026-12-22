import { answerOutcome, buildAnswerRequest, type DocumentAnswers } from '@/features/question-answer';
import { readDocumentAnswers } from '@/shared/lib/vault-folder/native-vault/tauri-document-answers';

/** What a turn takes from outside this widget, so a test can stand in for the document on disk. */
export interface QuestionAnswer {
  /** Null for a document the folder does not list or cannot read. */
  read: (rootPath: string, slug: string) => Promise<DocumentAnswers | null>;
  buildRequest: typeof buildAnswerRequest;
  outcome: typeof answerOutcome;
}

export const questionAnswer: QuestionAnswer = { read: readDocumentAnswers, buildRequest: buildAnswerRequest, outcome: answerOutcome };
