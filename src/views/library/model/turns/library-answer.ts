import type { LibraryAgentOpeningRequest, QuestionDeskReportRequest } from "./library-turn-requests";

export interface RetainedLibraryAnswer {
  question: string;
  text: string;
  askedOn: string | null;
  origin?: 'question-report';
}

export type LibraryAskContext = {
  question: string;
  askedOn: string | null;
  report?: Pick<QuestionDeskReportRequest, 'searchId' | 'listingVersion' | 'vaultScope' | 'coverage' | 'limits'> & { epoch: number };
};

/** The opening request a typed turn answers: the same text, and not one already consumed. */
export function matchLibraryOpeningRequest(
  text: string,
  request: LibraryAgentOpeningRequest | null,
  consumedNonce: number | null,
): LibraryAgentOpeningRequest | null {
  return request && request.nonce !== consumedNonce && request.text.trim() === text.trim()
    ? request
    : null;
}

/** A filed answer leaves the offer only if it is still the one on offer, not a newer answer. */
export function clearFiledAnswer(current: RetainedLibraryAnswer | null, filed: RetainedLibraryAnswer): RetainedLibraryAnswer | null {
  return current === filed ? null : current;
}

/** Undo puts the filed answer back only if no later turn started and nothing else is on offer. */
export function restoreFiledAnswer(current: RetainedLibraryAnswer | null, filed: RetainedLibraryAnswer, laterTurn: boolean): RetainedLibraryAnswer | null {
  return !laterTurn && current === null ? filed : current;
}

/** Whether a desk report is still wanted as its turn starts: not invalidated, its listing and folder unchanged. */
export function askStillApplies(
  { report }: LibraryAskContext,
  scope: string,
  live: { epoch: number; listingVersion: string },
): boolean {
  return !report || (report.epoch === live.epoch && report.vaultScope === scope && report.listingVersion === live.listingVersion);
}

/**
 * Which filing the dock's file-answer control runs for the answer on screen: a typed answer files as
 * itself, a summary report only while it is the report the desk holds for this folder, and nothing
 * when there is no answer or the report is no longer the one the desk shows.
 */
export function answerFilingKind(
  answer: RetainedLibraryAnswer | null,
  deskReport: { answer: RetainedLibraryAnswer; vaultScope: string } | null,
  vaultScope: string,
): "answer" | "report" | null {
  if (!answer) return null;
  if (answer.origin !== "question-report") return "answer";
  return deskReport?.answer === answer && deskReport.vaultScope === vaultScope ? "report" : null;
}
