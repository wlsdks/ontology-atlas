export {
  addSources,
  copyNeedsConfirm,
  dismissSourceCopy,
  importSources,
  startSourceCopy,
  stopSourceCopy,
} from "./lib/sources/add-sources";
export { useSourceImportFeedback } from './model/use-source-import-feedback';
export { reportAddedSources, reportAddSourcesFailure, reportCopiedSources } from './model/report-added-sources';
export { useTakeBackImport, type NoticeUndo, type TakeBackImport } from './model/use-take-back-import';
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
export { COMPILE_BATCH_SIZE, selectCompileBatch } from "./lib/wiki/compile/compile-batch";
export { buildLintBrief, isMapKind, parseLintCandidates, parseLintFindings, dropCandidatesWithNodes } from "./lib/wiki/lint-brief";
export type { LintFinding } from "./lib/wiki/lint-brief";
export { buildFixBrief } from "./lib/wiki/fix-brief";
export { buildWikiShapeFixBrief } from "./lib/wiki/wiki-fix-brief";
export type { LintNodeCandidate } from "./lib/wiki/lint-brief";
export { buildProposeNodeBrief } from "./lib/wiki/propose-node-brief";
export { judgePageWrite } from "./lib/wiki/tauri-wiki-judgement";
export type { WikiLogEntry } from "./lib/wiki/wiki-log";
export { appendWikiLog, describeCompileTurn, describeLintTurn, lintLineIsClean } from "./lib/wiki/wiki-log";
export type { HeldPageView, PageJudgement, PageWriteRequest, PageWriteVerdict } from "./lib/wiki/tauri-wiki-judgement";
export { describeWikiProblem, wikiProblemMachineLine } from "./lib/wiki/describe-wiki-problem";
export { passageLabelFor, passageLabelText, type PassageLabel } from "@/shared/lib/library/passage-label";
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
export { countDeskReadablePages, countDeskWikiPages, deskBriefEvidence, deskPageBits, deskPages, deskLeadTermRuns, deskSearchPrefixes, deskSentenceWindow, jevClaimEligibility, jevPayloadEligibility, questionDeskListingVersion, questionDeskReportFileCurrent, recentDeskPages } from './lib/questions/question-desk';
export type { DeskCitation, DeskClaim, DeskLead } from './lib/questions/question-desk';
export type { AskQuestionId } from "./lib/questions/ask-brief";
export { WIKI_TEMPLATE_SLUG } from "./lib/wiki/page-contract-line";
export { buildAnswerPage, judgeAnswerPage, type AnswerPageResult } from "./lib/questions/answer-page";
export { answerHistoryUnreadable, answerRefreshBrief, automaticWikiWriteAllowed, buildAnswerRevision, isRetainedAnswerPath } from './lib/questions/answer-revision';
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
  acpStepResult,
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
export { isReplacedAnswer } from "./model/use-library-model";
export type { LibraryPageFacts, LibraryUiModel, RetainedAnswer } from "./model/use-library-model";
export { useLibraryAnswer } from "./model/use-library-answer";
export { useAnswerReviews } from "./model/use-answer-reviews";
export { librarySourceRow } from "./model/library-feed";
export {
  isWikiFolderCode,
} from "./model/wiki-verdict";
export type { WikiProblemLike, WikiVerdictLike } from "./model/wiki-verdict";
