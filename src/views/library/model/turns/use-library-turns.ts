import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useTranslations } from "use-intl";
import { useVaultSessionIdentityScope } from "@/entities/vault-session";
import type { VaultDoc } from "@/entities/docs-vault";
import {
  type LintFinding,
  type LintNodeCandidate,
  appendWikiLog,
  buildLintBrief,
  buildProposeNodeBrief,
  describeCompileTurn,
  describeLintTurn,
  describeWikiProblem,
  planQuestionDeskReportFile,
  questionDeskReportFileCurrent,
  WIKI_TEMPLATE_SLUG,
  buildFixBrief,
  isRetainedAnswerPath,
  buildAnswerPage,
  judgeAnswerPage,
  createWikiFile,
  deleteWikiFile,
  clearLibraryWork,
  completeLibraryWork,
  libraryWorkErrorEvent,
  observedWikiWriteEvents,
  libraryWorkSince,
  type LibraryUiModel,
} from "@/features/library";
import type { AcpTurnCompletion } from "@/features/acp-session";
import { workRuns } from "@/features/work-run";
import { ChangedOnDiskError } from "@/shared/lib/vault-folder/native-vault/changed-on-disk";
import { useIsScreenOnShow } from "@/shared/lib/navigation/use-is-screen-on-show";
import { useWikiWriteMode } from "@/shared/lib/preferences/library-preferences";
import { nativeVaultFileHashes } from "@/shared/lib/vault-folder/native-vault/tauri-vault-fingerprint";
import { readNoteText } from "@/shared/lib/vault-folder/native-vault/tauri-note-texts";
import { useSourceFailureReason } from "@/shared/lib/library/use-source-failure-reason";
import type { useFailureSentence } from "@/shared/lib/failures/use-failure-sentence";
import type { useToast } from "@/shared/ui";
import { compileTurnBegan, compileTurnEnded } from "../../lib/compile/use-compile-batch";
import { libraryCompileBlockedReason, libraryTransferSentence } from "../../lib/compile/compile-availability";
import type { useLibraryAgent } from "../../lib/agent/use-library-agent";
import type { useAnswerRefresh } from "../../lib/questions/use-answer-refresh";
import { panelEngineOf } from "@/widgets/acp-chat-panel";
import { libraryAutoDecision } from "../../lib/turns/library-auto-decision";
import { writesOutsideTheWiki, type NamedWrite } from "../../lib/turns/wiki-write";
import { readLiveLibraryFolder } from "../../lib/turns/library-folder-mirror";
import { writingDoor } from "../../lib/turns/writing-door";
import { findingKey } from "../check-report/check-report-outline";
import { useWikiCheckReport } from "../check-report/use-wiki-check-report";
import type { LibrarySelection } from "../library-selection";
import { useNewWikiPage } from "../reader/use-new-wiki-page";
import { agentOnlyReason } from "./agent-only-reason";
import {
  clearFiledAnswer,
  matchLibraryOpeningRequest,
  restoreFiledAnswer,
  retryAskApplies,
  type LibraryAskContext,
  type RetainedLibraryAnswer,
  type RetryAsk,
} from "./library-answer";
import { useKeptDeskState } from "./kept-desk-state";
import { checkReportCitations } from "./report-citations";
import { turnToolEvents } from "./turn-tool-events";
import { usePageWriteCheck } from "./use-page-write-check";
import { pagesWrittenIn, type WrittenPages } from "./written-pages";
import type { useLibraryWorkActivity } from "./use-library-work-activity";
import { checkOwner, wikiCheckOutcome } from "./wiki-check-outcome";
import {
  beginLibraryTurn, endLibraryTurn, libraryPageOf, libraryTurnInFlight, seatLibraryPage, type LibraryTurnPage,
} from "./library-turn-handover";
import { wikiRevisionStamp } from "./wiki-revision-stamp";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

/** Answers whose page is written or being written; for the app session, as the answers themselves are. */
const FILED_ANSWERS = new WeakSet<RetainedLibraryAnswer>();

interface DeskReportOfTurn {
  answer: RetainedLibraryAnswer;
  searchId: number;
  listingVersion: string;
  vaultScope: string;
  coverage: string;
  limits: string;
  generatedAt: string;
}

export function useLibraryTurns({
  t, locale, toast, failureSentence, markSelfWrite, unmarkSelfWrite, workVaultScope,
  latestWorkVaultScopeRef, handle, nativeVaultRootPath, setSelected, writeOnOpen, latestSelectedRef,
  skipReaderFocusRef, setTurnRunning, setCompileRunning, choose,
  docs, model, currentDeskListingVersion, latestDeskListingVersionRef, agent, captureAnswerRefresh,
  receiveAnswerRefresh, knownSlugs, workActivity, onAnswerSaved,
}: {
  t: ReturnType<typeof useTranslations<"library">>;
  locale: string;
  toast: ReturnType<typeof useToast>;
  failureSentence: ReturnType<typeof useFailureSentence>;
  markSelfWrite: (slug: string) => void;
  unmarkSelfWrite: (slug: string) => void;
  workVaultScope: ReturnType<typeof useVaultSessionIdentityScope>;
  latestWorkVaultScopeRef: RefObject<ReturnType<typeof useVaultSessionIdentityScope>>;
  handle: FileSystemDirectoryHandle | null;
  nativeVaultRootPath: string | null;
  setSelected: Dispatch<SetStateAction<LibrarySelection>>;
  /** Opens a page in the editor once the folder lists it. */
  writeOnOpen: (slug: string) => void;
  latestSelectedRef: RefObject<LibrarySelection>;
  skipReaderFocusRef: RefObject<boolean>;
  setTurnRunning: Dispatch<SetStateAction<boolean>>;
  setCompileRunning: Dispatch<SetStateAction<boolean>>;
  choose: (next: LibrarySelection) => void;
  docs: VaultDoc[];
  model: LibraryUiModel;
  currentDeskListingVersion: string;
  latestDeskListingVersionRef: RefObject<string>;
  agent: ReturnType<typeof useLibraryAgent>;
  captureAnswerRefresh: ReturnType<typeof useAnswerRefresh>["capture"];
  receiveAnswerRefresh: ReturnType<typeof useAnswerRefresh>["receive"];
  knownSlugs: Set<string>;
  workActivity: ReturnType<typeof useLibraryWorkActivity>;
  onAnswerSaved: (answer: RetainedLibraryAnswer, slug: string) => void;
}) {
  const { libraryWorkActivity, setLibraryWorkActivity } = workActivity;
  const writeMode = useWikiWriteMode();
  const pendingAskRef = useRef<LibraryAskContext | null>(null);
  const retryAskRef = useRef<RetryAsk | null>(null);
  const activeReadOnlyTurnRef = useRef(false);
  // Only the check is read-only to the session; it and a turn that may write keep running after the Library goes.
  const activeCheckTurnRef = useRef(false);
  const activeOutlivingTurnRef = useRef(false);
  const turnReadOnly = useCallback(() => activeCheckTurnRef.current, []);
  const turnAsksEachWrite = useCallback(() => activeReadOnlyTurnRef.current || captureAnswerRefresh() !== null, [captureAnswerRefresh]);
  const turnOutlivesScreen = useCallback(() => activeOutlivingTurnRef.current, []);
  // A check can finish after the Library is gone, or while a navigation is leaving it; opening its
  // report then would mark it read unseen and put its card away before the next screen arrives.
  const pageShownRef = useRef(true);
  const isScreenOnShow = useIsScreenOnShow();
  const [lastAnswer, setLastAnswer, readLastAnswer] = useKeptDeskState<RetainedLibraryAnswer | null>(workVaultScope, 'answer', null);
  const [writtenPages, setWrittenPages] = useKeptDeskState<WrittenPages | null>(workVaultScope, 'written', null);
  const [deskReport, setDeskReport, readDeskReport] = useKeptDeskState<DeskReportOfTurn | null>(workVaultScope, 'report', null);
  // A report comes back with the desk it stands on. A typed answer stands in its conversation, which
  // closes with the screen, so the offer to file it goes too.
  useEffect(() => {
    pageShownRef.current = true;
    return () => {
      pageShownRef.current = false;
      setLastAnswer((current) => (current?.origin === 'question-report' ? current : null));
    };
  }, [setLastAnswer]);
  const [deskWorkRequest, setDeskWorkRequest] = useState<{ scope: string; startedAt: number } | null>(null);
  const deskWorkActivity = libraryWorkSince(libraryWorkActivity, deskWorkRequest?.scope === workVaultScope ? deskWorkRequest.startedAt : null);
  const reportEpochRef = useRef(0);
  const invalidateDeskReport = useCallback(() => {
    reportEpochRef.current += 1;
    retryAskRef.current = null;
    if (pendingAskRef.current?.report) pendingAskRef.current = null;
    const previous = readDeskReport();
    if (previous) setLastAnswer((current) => current === previous.answer ? null : current);
    setDeskReport(null);
  }, [readDeskReport, setDeskReport, setLastAnswer]);
  // Another folder has its own report; a question on its way for the last folder answers nothing here.
  const previousReportScopeRef = useRef(workVaultScope);
  useEffect(() => {
    if (previousReportScopeRef.current === workVaultScope) return;
    previousReportScopeRef.current = workVaultScope;
    reportEpochRef.current += 1;
    pendingAskRef.current = null;
    retryAskRef.current = null;
  }, [workVaultScope]);
  const answerGenerationRef = useRef(0);
  const [filingAnswer, setFilingAnswer] = useState<RetainedLibraryAnswer | null>(null);
  const [fileAnswerNote, setFileAnswerNote] = useState<string | null>(null);
  const consumedOpeningNonceRef = useRef<number | null>(null);
  // A new document or source list judges the shown write again.
  const judgedFolder = useMemo(() => ({ docs, sources: model.sources }), [docs, model.sources]);
  const judgeWrite = usePageWriteCheck(nativeVaultRootPath, judgedFolder);
  const pendingFixRef = useRef<readonly LintFinding[]>([]);
  const handleFix = useCallback(
    (findings: readonly LintFinding[]) => {
      if (!nativeVaultRootPath) return;
      pendingFixRef.current = findings;
      agent.start({
        kind: "fix",
        shown: t("request.fix", { count: findings.length }),
        text: buildFixBrief({
          findings, locale, vaultRoot: nativeVaultRootPath, hasTemplate: model.pagesBySlug.has(WIKI_TEMPLATE_SLUG),
        }),
      });
    },
    [agent, locale, model.pagesBySlug, nativeVaultRootPath, t],
  );

  const handleNewPage = useNewWikiPage({
    t, toast, failureSentence, handle, knownSlugs, markSelfWrite, unmarkSelfWrite, setSelected, writeOnOpen,
  });

  const handleFileAnswer = useCallback(async (answerOverride?: string) => {
    if (!lastAnswer || !handle || readLastAnswer() !== lastAnswer || FILED_ANSWERS.has(lastAnswer)) return;
    if (lastAnswer.origin === 'question-report' && answerOverride === undefined) return;
    const filed = lastAnswer;
    const turnAtFileStart = answerGenerationRef.current;
    const selectionAtFileStart = latestSelectedRef.current;
    const input = {
      question: lastAnswer.question,
      answer: answerOverride ?? lastAnswer.text,
      askedOn: lastAnswer.askedOn,
      writer: agent.runtime ? `agent:${agent.runtime.id}` : "agent:unknown",
      now: new Date(),
      knownSources: model.sources.map((row) => row.path),
      pagesForSource: (path: string) =>
        // The page about a source names it first; one that only cites it is about something else.
        model.wikiPages.filter((page) => page.sourcePaths[0] === path && !isRetainedAnswerPath(page.slug)).map(({ slug }) => slug),
      words: {
        askedWhileReading: (link: string) => t("wiki.answerPage.askedWhileReading", { link }),
        seeAlso: (links: string) => t("wiki.answerPage.seeAlso", { links }),
      },
    };
    // Lock the exact answer synchronously; two presses before a React commit still
    // create only one write. A later answer can be filed independently.
    FILED_ANSWERS.add(filed);
    setFilingAnswer(filed);
    let reservedSelfWrite: string | null = null;
    try {
      let page = await judgeAnswerPage(nativeVaultRootPath, buildAnswerPage(input), input.knownSources);
      if (page.problems.length > 0) {
        const { sentence, action } = describeWikiProblem(page.problems[0]!, t);
        const refusal = t("wiki.fileAnswerRejected", { reason: action ? `${sentence} ${action}` : sentence });
        FILED_ANSWERS.delete(filed);
        setFileAnswerNote(refusal);
        toast.show(refusal, "error");
        return;
      }
      const cited = (await readNoteText(page.text)).frontmatter.sources;
      const observedInput = {
        ...input,
        observations: nativeVaultRootPath && Array.isArray(cited)
          ? await nativeVaultFileHashes(nativeVaultRootPath, cited.filter((path): path is string => typeof path === 'string')) ?? undefined
          : undefined,
        observedAt: new Date().toISOString(),
      };
      page = buildAnswerPage(observedInput);
      let created = false;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        markSelfWrite(page.slug);
        reservedSelfWrite = page.slug;
        if (await createWikiFile(handle, page.path, page.text)) {
          created = true;
          break;
        }
        unmarkSelfWrite(page.slug);
        reservedSelfWrite = null;
        page = buildAnswerPage(observedInput);
      }
      if (!created) throw new Error('Could not reserve a fresh answer filename; existing pages were preserved.');
      reservedSelfWrite = null;
      onAnswerSaved(filed, page.slug);
      setLastAnswer((current) => clearFiledAnswer(current, filed));
      setSelected((current) =>
        answerGenerationRef.current === turnAtFileStart && current === selectionAtFileStart
          ? { kind: "wiki", slug: page.slug }
          : current,
      );
      setFileAnswerNote(null);
      const title = filed.question.trim();
      toast.show(t("wiki.fileAnswerDone", { page: title }), "success", {
        label: t("wiki.undo"),
        onClick: () => {
            void deleteWikiFile(handle, page.path, page.text).then(
              () => {
              FILED_ANSWERS.delete(filed);
              setLastAnswer((current) => restoreFiledAnswer(current, filed, answerGenerationRef.current !== turnAtFileStart));
              setSelected((current) => (current?.kind === "wiki" && current.slug === page.slug ? null : current));
              toast.show(t("wiki.undone", { page: title }), "success");
            },
            (error: unknown) =>
              toast.show(t(error instanceof ChangedOnDiskError ? "wiki.undoChanged" : "wiki.undoFailed"), "error"),
          );
        },
      });
    } catch (err) {
      if (reservedSelfWrite) unmarkSelfWrite(reservedSelfWrite);
      FILED_ANSWERS.delete(filed);
      const refusal = failureSentence(err, t("wiki.fileAnswerFailed")).sentence;
      setFileAnswerNote(refusal);
      toast.show(refusal, "error");
    } finally {
      setFilingAnswer((current) => current === filed ? null : current);
    }
  }, [agent.runtime, failureSentence, handle, lastAnswer, latestSelectedRef, markSelfWrite, model.sources, model.wikiPages, nativeVaultRootPath, onAnswerSaved, readLastAnswer, setLastAnswer, setSelected, t, toast, unmarkSelfWrite]);

  const sourceFailureReason = useSourceFailureReason();
  const handleFileReport = useCallback(async () => {
    if (!deskReport || deskReport.answer !== lastAnswer || !handle) return;
    if (!questionDeskReportFileCurrent(deskReport.vaultScope, workVaultScope, deskReport.listingVersion, currentDeskListingVersion)) {
      setFileAnswerNote(t('questionDesk.report.outdated'));
      return;
    }
    setFileAnswerNote(null);
    const plan = planQuestionDeskReportFile({
      question: deskReport.answer.question, text: deskReport.answer.text,
      coverage: deskReport.coverage, limits: deskReport.limits, generatedAt: deskReport.generatedAt,
    }, locale, new Set(model.sources.map((source) => source.path)));
    if (!plan.ok) { setFileAnswerNote(t(`questionDesk.report.fileRefused.${plan.reason}`)); return; }
    const refused = await checkReportCitations({
      rootPath: nativeVaultRootPath, citations: plan.citations, sources: model.sources,
      // A report replaced or put away while its sources were read says nothing on the next one.
      wanted: () => readLastAnswer() === deskReport.answer && readDeskReport() === deskReport,
    });
    if (refused === 'dropped') return;
    if (refused) {
      setFileAnswerNote((refused.reason === 'unreadable' && sourceFailureReason(refused.error))
        || t(`questionDesk.report.fileRefused.${refused.reason === 'unreadable' ? 'source' : refused.reason}`));
      return;
    }
    if (!questionDeskReportFileCurrent(deskReport.vaultScope, latestWorkVaultScopeRef.current,
      deskReport.listingVersion, latestDeskListingVersionRef.current)) {
      setFileAnswerNote(t('questionDesk.report.outdated'));
      return;
    }
    await handleFileAnswer(plan.answer);
  }, [currentDeskListingVersion, deskReport, handle, handleFileAnswer, lastAnswer, latestDeskListingVersionRef, latestWorkVaultScopeRef, locale, model.sources, nativeVaultRootPath, readDeskReport, readLastAnswer, sourceFailureReason, t, workVaultScope]);

  // A turn's end shows on the Library page mounted when it ends, which may not be the one that started it.
  const pageRef = useRef<LibraryTurnPage<RetainedLibraryAnswer | null, typeof deskReport, typeof libraryWorkActivity> | null>(null);
  useLayoutEffect(() => {
    pageRef.current = {
      generation: answerGenerationRef, readOnly: activeReadOnlyTurnRef, check: activeCheckTurnRef,
      outliving: activeOutlivingTurnRef, reportEpoch: reportEpochRef, shown: pageShownRef,
      setTurnRunning, setCompileRunning, setLibraryWorkActivity, setLastAnswer, setDeskReport,
      onShow: () => pageShownRef.current && isScreenOnShow(),
      showReport: () => {
        const current = latestSelectedRef.current;
        if (current !== null && current.kind !== "report") return;
        skipReaderFocusRef.current = true;
        choose({ kind: "report" });
      },
    };
  }, [
    activeCheckTurnRef, activeOutlivingTurnRef, activeReadOnlyTurnRef, answerGenerationRef, choose, isScreenOnShow,
    latestSelectedRef, reportEpochRef, setCompileRunning, setDeskReport, setLastAnswer, setLibraryWorkActivity,
    setTurnRunning, skipReaderFocusRef,
  ]);
  useLayoutEffect(() => {
    const release = seatLibraryPage(workVaultScope, pageRef);
    // A page that comes back while a turn of its folder runs takes it over, as if the person had stayed.
    const turn = libraryTurnInFlight(workVaultScope);
    if (turn) {
      answerGenerationRef.current = turn.generation;
      activeReadOnlyTurnRef.current = turn.readOnly;
      activeCheckTurnRef.current = turn.check;
      activeOutlivingTurnRef.current = turn.outliving;
      reportEpochRef.current = turn.reportEpoch;
      setTurnRunning(true);
      if (turn.kind === "compile") setCompileRunning(true);
    }
    return release;
  }, [setCompileRunning, setTurnRunning, workVaultScope]);

  // Read at each request, not from this render: a turn that outlives the page keeps this callback.
  const autoDecide = useCallback(
    async (request: { filePath: string | null; statedPaths?: readonly string[]; rawInput: Record<string, unknown>; toolKind: string | null; toolName: string | null; reviewKind?: string }) => {
      if (!nativeVaultRootPath) return null;
      // A turn that only answers was asked for no edit, and a saved answer is always reviewed apart.
      // Atlas's own write tools come without the kind `edit`.
      if (turnAsksEachWrite()) {
        return request.toolKind === 'edit' || request.reviewKind === 'ontology-write' ? { ask: true as const } : null;
      }
      return libraryAutoDecision(request, nativeVaultRootPath, readLiveLibraryFolder);
    },
    [nativeVaultRootPath, turnAsksEachWrite],
  );
  const isOutsidePlace = useCallback(
    (request: NamedWrite) => nativeVaultRootPath !== null && writesOutsideTheWiki(request, nativeVaultRootPath),
    [nativeVaultRootPath],
  );

  const pageBodyRef = useRef<HTMLDivElement | null>(null);
  const { checkRun, candidates, findings, openFindings, fixedKeys, openCandidates, reportHeadings, reportDoorCount } = useWikiCheckReport({
    workVaultScope, docs, model, t,
  });
  const latestDocsRef = useRef(docs);
  useEffect(() => {
    latestDocsRef.current = docs;
  }, [docs]);
  const handleTurnStarted = useCallback(
    (start: { text: string; startedAt: string; runtimeId: string; vaultRoot: string | null; sessionId: string }) => {
      if (!handle) return null;
      const generation = ++answerGenerationRef.current;
      const opening = matchLibraryOpeningRequest(start.text, agent.openingRequest, consumedOpeningNonceRef.current);
      if (opening) consumedOpeningNonceRef.current = opening.nonce;
      const exactAsk = matchLibraryOpeningRequest(start.text, agent.openingRequest, null);
      const kind = opening?.kind ?? "ask";
      const door = writingDoor(kind, exactAsk?.kind !== 'ask');
      activeReadOnlyTurnRef.current = exactAsk?.kind === 'ask' || kind === 'lint';
      activeCheckTurnRef.current = kind === 'lint';
      activeOutlivingTurnRef.current = kind === 'lint' || door !== null;
      beginLibraryTurn(workVaultScope, {
        kind, generation, readOnly: activeReadOnlyTurnRef.current, check: activeCheckTurnRef.current,
        outliving: activeOutlivingTurnRef.current, reportEpoch: reportEpochRef.current,
      });
      const refreshTurn = kind === 'refresh' ? captureAnswerRefresh() : null;
      const selectionAtStart = latestSelectedRef.current;
      let asked: LibraryAskContext | null = null;
      if (exactAsk?.kind === 'ask') {
        if (opening && pendingAskRef.current) {
          retryAskRef.current = { nonce: exactAsk.nonce, text: exactAsk.text.trim(), scope: workVaultScope, context: pendingAskRef.current };
          pendingAskRef.current = null;
        }
        const retry = retryAskRef.current;
        if (retryAskApplies(retry, { nonce: exactAsk.nonce, text: start.text }, workVaultScope, { epoch: reportEpochRef.current, listingVersion: currentDeskListingVersion })) {
          asked = retry.context;
          if (asked.report) setDeskWorkRequest({ scope: workVaultScope, startedAt: Date.now() });
        }
      } else {
        retryAskRef.current = null;
        if (kind === 'ask') asked = { question: start.text.trim(), askedOn: selectionAtStart?.kind === 'wiki' ? selectionAtStart.slug : null };
      }
      setLastAnswer(null);
      setWrittenPages(null);
      setDeskReport(null);
      setFileAnswerNote(null);
      const currentDocs = () => {
        const live = readLiveLibraryFolder();
        return live.vaultRoot !== null && live.vaultRoot === start.vaultRoot ? live.docs : latestDocsRef.current;
      };
      const before = wikiRevisionStamp(currentDocs());
      // The log names the sources this turn was sent, not every source still waiting.
      const sources = opening?.sources ? [...opening.sources] : [];
      const writer = agent.runtime ? `agent:${agent.runtime.id}` : "agent:unknown";
      setTurnRunning(true);
      if (kind === "compile") {
        setCompileRunning(true);
        compileTurnBegan(workVaultScope, sources);
      }
      // The check's run is the app session's, so its result lands after this page is gone.
      const checkRunId = kind === "lint"
        ? workRuns.begin({
            folder: workVaultScope,
            owner: checkOwner(start.vaultRoot, start.runtimeId),
            agent: agent.runtime?.label ?? "",
            startedAt: Date.now(),
          })
        : null;
      // A turn that may write is the app session's too: it keeps running and its card stands elsewhere.
      const turnRunId = door !== null && start.vaultRoot
        ? workRuns.beginTurn({
            folder: workVaultScope,
            folderName: handle.name,
            owner: checkOwner(start.vaultRoot, start.runtimeId),
            runtimeId: start.runtimeId,
            agent: agent.runtime?.label ?? "",
            door,
            request: door === "typed" ? start.text : "",
            startedAt: Date.now(),
            stop: null,
          })
        : null;
      return async (completion: AcpTurnCompletion) => {
        if (checkRunId !== null) workRuns.finish(checkRunId, wikiCheckOutcome(completion), Date.now());
        if (turnRunId !== null && start.vaultRoot) {
          workRuns.finishTurn(turnRunId, { outcome: completion.outcome, events: turnToolEvents(completion), vaultRoot: start.vaultRoot }, Date.now());
          // Its card tells of a turn that began.
          if (completion.stopReason === "not_started") workRuns.closeRun(`turn:${turnRunId}`);
        }
        endLibraryTurn(workVaultScope, generation);
        if (start.vaultRoot && panelEngineOf(start.runtimeId) === "talk") {
          setWrittenPages({ conversation: start.sessionId, paths: pagesWrittenIn(completion, start.vaultRoot), before: new Set(before.keys()) });
        }
        if (kind === "compile") compileTurnEnded(workVaultScope, { how: completion.outcome, stopReason: completion.stopReason });
        const page = libraryPageOf(workVaultScope, pageRef.current!);
        if (generation !== page.generation.current) return;
        page.readOnly.current = false;
        page.check.current = false;
        page.outliving.current = false;
        page.setTurnRunning(false);
        page.setCompileRunning(false);
        if (kind === 'refresh') {
          page.setLibraryWorkActivity(clearLibraryWork);
          if (refreshTurn) receiveAnswerRefresh(refreshTurn,
            [...completion.events].reverse().find((event) => event.kind === 'agent')?.text ?? null,
            completion);
          return;
        }
        // A cancelled or failed turn reported nothing: reading its absence as "nothing to fix"
        // would print a clean report over a check that never finished.
        if (completion.outcome !== "completed") {
          page.setLibraryWorkActivity((current) =>
            completion.outcome === "failed"
              ? completeLibraryWork(
                  clearLibraryWork(current),
                  libraryWorkErrorEvent(`acp:${completion.userEventId}:failure`, Date.now()),
                )
              : clearLibraryWork(current),
          );
          return;
        }
        const after = wikiRevisionStamp(currentDocs());
        const observedAt = Date.now();
        const receipts = observedWikiWriteEvents(before, after, observedAt);
        page.setLibraryWorkActivity((current) =>
          receipts.reduce(completeLibraryWork, clearLibraryWork(current)),
        );
        const lastAgentText = [...completion.events].reverse().find((event) => event.kind === "agent")?.text ?? null;
        if (kind === "fix") {
          const mended = pendingFixRef.current;
          pendingFixRef.current = [];
          for (const finding of mended) workRuns.markHandled(workVaultScope, findingKey(finding));
        }
        if (kind === "lint" && page.onShow()) page.showReport();
        if (kind === "ask") {
          if (generation === page.generation.current && asked && lastAgentText && lastAgentText.trim()
            && (asked.report ? asked.report.epoch === page.reportEpoch.current : page.shown.current)) {
            const answer: RetainedLibraryAnswer = { question: asked.question, text: lastAgentText, askedOn: asked.askedOn,
              ...(asked.report ? { origin: 'question-report' as const } : {}) };
            page.setLastAnswer(answer);
            if (asked.report) {
              const { epoch: _epoch, ...report } = asked.report;
              page.setDeskReport({ answer, ...report, generatedAt: completion.endedAt });
            }
          }
          return;
        }
        if (kind === "propose" || kind === "import") return;
        const summary =
          kind === "lint"
            ? describeLintTurn(lastAgentText)
            : describeCompileTurn({ sources: kind === "fix" ? [] : sources, before, after });
        try {
          await appendWikiLog(handle, { at: completion.endedAt, kind, summary, writer });
        } catch (error) {
          // The turn's pages are written; only its line in the wiki log is missing.
          reportWebviewError("unhandledrejection", error);
        }
      };
    },
    [agent.openingRequest, agent.runtime, captureAnswerRefresh, currentDeskListingVersion, handle, latestSelectedRef, receiveAnswerRefresh, setCompileRunning, setDeskReport, setLastAnswer, setTurnRunning, setWrittenPages, workVaultScope],
  );

  const hasOntology = useMemo(
    () => docs.some((doc) => typeof doc.frontmatter.kind === "string" && doc.frontmatter.kind.trim() !== "" && !doc.slug.startsWith("wiki/")),
    [docs],
  );

  const handlePropose = useCallback(
    (candidate: LintNodeCandidate) => {
      try {
        agent.start({
          kind: "propose",
          shown: t("request.propose", { name: candidate.name }),
          text: buildProposeNodeBrief({ candidate, locale, vaultRoot: nativeVaultRootPath ?? "" }),
        });
      } catch (error) {
        reportWebviewError("error", error);
        toast.show(t("wiki.compileFailed"), "error");
      }
    },
    [agent, locale, nativeVaultRootPath, t, toast],
  );

  const handleLint = useCallback(() => {
    try {
      agent.start({
        kind: "lint",
        shown: t("request.check"),
        text: buildLintBrief({
          pages: model.wikiPages,
          findings: new Map(
            model.wikiPages.flatMap(({ slug }) => {
              const verdict = model.verdicts.get(slug);
              return verdict && !verdict.ok ? [[slug, verdict.problems] as const] : [];
            }),
          ),
          locale,
          vaultRoot: nativeVaultRootPath ?? "",
        }),
      });
    } catch (error) {
      reportWebviewError("error", error);
      toast.show(t("wiki.compileFailed"), "error");
    }
  }, [agent, locale, model.verdicts, model.wikiPages, nativeVaultRootPath, t, toast]);

  const compileBlocked = libraryCompileBlockedReason(
    {
      route: agent.route,
      sourceCount: model.sources.length,
      needsCompileCount: model.needsCompileCount,
      localModel: agent.localModel,
      sources: model.sources,
    },
    t,
  );
  const compileTransfer = libraryTransferSentence(
    { route: agent.route, localModel: agent.localModel },
    t,
  );

  return {
    writeMode, pendingAskRef, retryAskRef, activeReadOnlyTurnRef, turnReadOnly, turnAsksEachWrite, isOutsidePlace, turnOutlivesScreen, checkRun,
    checkFolder: workVaultScope, lastAnswer, writtenPages,
    deskReport, deskWorkRequest, setDeskWorkRequest, deskWorkActivity,
    reportEpochRef, invalidateDeskReport,
    filingAnswer, setFilingAnswer, fileAnswerNote,
    setFileAnswerNote, consumedOpeningNonceRef, judgeWrite, pendingFixRef, fixedKeys,
    handleFix, handleNewPage, handleFileAnswer, handleFileReport, autoDecide, pageBodyRef,
    candidates, findings, openFindings, openCandidates, reportHeadings,
    reportDoorCount, latestDocsRef, handleTurnStarted, hasOntology, handlePropose, handleLint,
    compileBlocked, compileTransfer, agentOnlyReason: agentOnlyReason(agent.route, t),
  };
}
