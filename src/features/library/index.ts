export {
  addSources,
  copyNeedsConfirm,
  dismissSourceCopy,
  startSourceCopy,
  stopSourceCopy,
} from "./lib/sources/add-sources";
export { useSourceImportFeedback } from './model/use-source-import-feedback';
export { reportAddedSources, reportAddSourcesFailure, reportCopiedSources } from './model/report-added-sources';
export { requestFromNoteVault, type CopyRequest } from './lib/sources/source-drop';
export { useSourceCopy, useSourceDrop } from './model/use-source-drop';
export { SourceCopyLine } from './ui/SourceCopyLine';
export { LargeCopyConfirm, SkippedFilesDialog } from './ui/SourceCopyDialogs';
export { SourceCopyStrip } from './ui/SourceCopyStrip';
export {
  forgetDeclinedCandidates,
  partitionByDeclined,
  readDeclinedCandidates,
  rememberDeclinedCandidates,
} from "./lib/sources/declined-candidates";
export { buildCompileBrief } from "./lib/wiki/compile/compile-brief";
export { COMPILE_BATCH_SIZE, selectCompileBatch, selectCompileTargets } from "./lib/wiki/compile/compile-batch";
export { buildLintBrief, isMapKind, parseLintCandidates, parseLintFindings, dropCandidatesWithNodes } from "./lib/wiki/lint-brief";
export type { LintFinding } from "./lib/wiki/lint-brief";
export { buildFixBrief } from "./lib/wiki/fix-brief";
export { buildWikiShapeFixBrief } from "./lib/wiki/wiki-fix-brief";
export type { LintNodeCandidate } from "./lib/wiki/lint-brief";
export { buildProposeNodeBrief } from "./lib/wiki/propose-node-brief";
export { judgePageWrite, wikiPagePathOf } from "./lib/wiki/tauri-wiki-judgement";
export { appendWikiLog, describeCompileTurn, describeLintTurn } from "./lib/wiki/wiki-log";
export type { PageWriteRequest, PageWriteVerdict } from "./lib/wiki/tauri-wiki-judgement";
export { describeWikiProblem, groupWikiProblems, wikiProblemMachineLine } from "./lib/wiki/describe-wiki-problem";
export { passageLabelFor, passageLabelText, sourceCitationWords, type PassageLabel } from "./lib/sources/passage-label";
export type {
  WikiProblemContext,
  WikiProblemTarget,
  WikiProblemWhere,
  WikiProblemWords,
  WikiTemplateProblem,
} from "./lib/wiki/describe-wiki-problem";
export { FindDocumentsDialog } from "./ui/FindDocumentsDialog";
export { buildAskBrief } from "./lib/questions/ask-brief";
export { buildQuestionDeskReportBrief, planQuestionDeskReportFile, questionDeskReportFilename, serializeQuestionDeskReport, splitQuestionDeskReportSections } from './lib/questions/question-desk-brief';
export { changedPageSources, countDeskReadablePages, countDeskWikiPages, deskBriefEvidence, deskPageBits, deskLeadTermRuns, deskSearchPrefixes, deskSentenceWindow, jevClaimEligibility, jevPayloadEligibility, newestDeskQuestions, questionDeskListingVersion, questionDeskReportFileCurrent, recentDeskPages, type DeskRecentPage } from './lib/questions/question-desk';
export type { DeskCitation, DeskClaim, DeskLead } from './lib/questions/question-desk';
export type { AskQuestionId } from "./lib/questions/ask-brief";
export { buildAnswerPage, judgeAnswerPage, type AnswerPageResult } from "./lib/questions/answer-page";
export { answerHistoryUnreadable, answerObservation, answerRefreshBrief, automaticWikiWriteAllowed, buildAnswerRevision, isRetainedAnswerPath, retainedAnswerHeads } from './lib/questions/answer-revision';
export type { AnswerObservation, RetainedAnswerHead } from './lib/questions/answer-revision';
export { answerRevisionStore, prepareAnswerRefresh, saveAnswerRevision } from './lib/questions/answer-revision-store';
export type { AnswerRefreshSnapshot } from './lib/questions/answer-revision-store';
export { createWikiFile, deleteWikiFile, keepCopy, replaceWikiFile } from "./lib/wiki/write-wiki-file";
export { buildHumanPage, humanPageSlug } from "./lib/wiki/human-page";
export {
  EMPTY_LIBRARY_WORK_ACTIVITY,
  appendLibraryWorkReceipt,
  beginLibraryWork,
  clearLibraryWork,
  completeLibraryWork,
  completedAcpReadEvent,
  libraryWorkErrorEvent,
  libraryWorkEventFromAcpSnapshot,
  libraryWorkEventFromLocalSnapshot,
  localCompileWaitingEvent,
  observedWikiWriteEvents,
  successfulLocalWriteEvents,
  showLibraryWorkStrip,
  libraryWorkSince,
} from "./model/library-work-activity";
export type {
  LibraryWorkActivity,
  LibraryWorkEvent,
  LibraryWorkTarget,
} from "./model/library-work-activity";
export { useLibraryModel } from "./model/use-library-model";
export type { LibraryPageFacts, LibraryUiModel } from "./model/use-library-model";
export { useLibraryAnswer } from "./model/use-library-answer";
export { librarySourceRow } from "./model/library-feed";
export { sectionSlices } from "./lib/wiki/section-slices";
export {
  isWikiFolderCode,
  libraryDanglingLinkCount,
  libraryOffTemplateCount,
} from "./model/wiki-verdict";
