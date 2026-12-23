import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "use-intl";
import { useLocalVault, useVaultIdentityScope, useVaultSessionIdentityScope } from "@/entities/vault-session";
import { isWikiPage } from "@/entities/docs-vault";
import { useOpenWhereWaiting } from "@/features/agent-attention";
import { opensLocally } from "@/features/vault-agent";
import {
  answerObservation,
  COMPILE_BATCH_SIZE,
  dismissSourceCopy,
  FindDocumentsDialog,
  isReplacedAnswer,
  questionDeskListingVersion,
  requestFromNoteVault,
  showLibraryWorkStrip,
  SourceCopyStrip,
  useLibraryModel,
  useSourceCopy,
} from "@/features/library";
import { isRunActive, useActiveTurn, useTurnStage, useWorkRunSnapshot, workCardHoldsSeat, workRuns } from "@/features/work-run";
import { SourcesOverview } from "@/widgets/library-sources-overview";
import { useDocumentEditing } from "@/widgets/docs-vault";
import { LibraryWorkActivityStrip } from "@/widgets/library-work-activity";
import { LibraryImportDialog } from "@/widgets/library-import";
import {
  type LibraryIndexSegment,
} from "@/shared/lib/preferences/library-preferences";
import type { LibrarySearch } from "@/shared/lib/navigation/screen-searches";
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { cn } from "@/shared/lib/cn";
import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import type { NoteVaultFile, NoteVaultPick, NoteVaultScan } from "@/shared/lib/vault-folder/native-vault/note-vault-protocol";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { ArrowLeft } from "lucide-react";
import { PAGE_COLUMN_STAGE } from "@/shared/ui/tokens/page-frame";
import { useFailureSentence } from "@/shared/lib/failures/use-failure-sentence";
import { useToast, useToastAnchor } from "@/shared/ui";
import { useLeaveLibraryRequest } from "../lib/agent/use-leave-library-request";
import { answerRefreshLine } from "../lib/agent/request-lines";
import { useLibraryAgent } from "../lib/agent/use-library-agent";
import { useAnswerRefresh } from "../lib/questions/use-answer-refresh";
import { LocalCompileCard } from "./compile/LocalCompileCard";
import { LibraryAgentDock } from "./agent/LibraryAgentDock";
import { LibraryConversationDoor } from "./agent/LibraryConversationDoor";
import { useChatWidth } from "@/widgets/acp-chat-panel";
import { selectOpenVaultHandle } from "@/shared/lib/vault-folder/select-open-vault-handle";
import { LibraryQuestionDesk } from "./questions/LibraryQuestionDesk";
import { AnswerRevisionComparison } from "./questions/AnswerRevisionComparison";
import { HeaderDoor } from "./home/HeaderDoor";
import { LibraryHomeStrip } from "./home/LibraryHomeStrip";
import { useLibraryReader } from "../model/reader/use-library-reader";
import { useLibrarySources } from "../model/sources/use-library-sources";
import { addedToWrite, useJustAdded, type AddedSource } from "../model/sources/use-just-added";
import { useLibraryWorkActivity } from "../model/turns/use-library-work-activity";
import { useLibraryHome } from "../model/home/use-library-home";
import { useLibraryTurns } from "../model/turns/use-library-turns";
import { useLibraryFocus } from "../model/reader/use-library-focus";
import { useLibraryIndexColumn } from "../model/index-column/use-library-index-column";
import { useWikiTemplateProblems } from "../model/reader/use-wiki-template-problems";
import { libraryHomeDoors } from "../model/home/library-home-doors";
import { LibraryNoFolderStage } from "./library-page/LibraryNoFolderStage";
import { LibraryEmptyFolderStage } from "./library-page/LibraryEmptyFolderStage";
import { LibraryIndexColumn } from "./library-page/LibraryIndexColumn";
import { LibraryPlaceSwitch } from "./library-page/LibraryPlaceSwitch";
import { LibraryDocumentColumn } from "./library-page/LibraryDocumentColumn";
import { LibraryHomePopovers } from "./home/LibraryHomePopovers";
import { AgentDoor } from "./agent/AgentDoor";
import { SourceProgressBand } from "./progress/SourceProgressBand";
import { useContinuePress } from "../model/sources/use-continue-press";
import { LibraryWorkLine } from "./progress/LibraryWorkLine";
import { useSourceFilter } from "../model/sources/use-source-filter";
import { AfterFirstFrame } from "./library-page/AfterFirstFrame";
import { useKeptDeskState } from "../model/turns/kept-desk-state";
import { overviewNextBatch } from "../model/sources/overview-next-batch";
import { useLibraryToastOffsets } from "../model/home/library-toast-offsets";
import { useReaderTrail } from "../model/reader/reader-trail";
import { useReaderLanding } from "../model/reader/reading-place";
import { useLibraryImportFlow } from "../model/sources/use-library-import-flow";
import { useCompileSender } from "../model/sources/use-compile-sender";
import { useOpenedInAddress, type GoTo } from "../model/opened-address";
import type { LibraryHomeSurface, LibrarySelection } from "../model/library-selection";
import { useSourcePick } from "../model/sources/use-source-pick";
import { useConversationWorkReports } from "../model/turns/use-conversation-work-reports";
import { useWorkRunDoors } from "../model/turns/use-work-run-doors";
import { answerFilingKind } from "../model/turns/library-answer";
import { agentWriterId } from "../model/turns/writer-id";
import { wikiRevisionStamp } from "../model/turns/wiki-revision-stamp";

export function LibraryPage({ segment, search, goTo, toolsHost = null, placesHost = null }: {
  segment: LibraryIndexSegment;
  /** The address: what is open in the Wiki, one step of Back for each thing opened. */
  search: LibrarySearch;
  goTo: GoTo;
  toolsHost?: HTMLElement | null;
  /** Beside the header's title: where the Wiki and Sources places stand while the index is folded. */
  placesHost?: HTMLElement | null;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const t = useTranslations("library");
  const tChat = useTranslations("acpChat");
  const locale = useLocale();
  const toast = useToast();
  const failureSentence = useFailureSentence();
  const localVault = useLocalVault("example", "fileHandles", "handle", "imageHandles", "manifest", "partialTotal", "selfEditTimestamps", "sourceHandles", "status");
  const { markSelfWrite, unmarkSelfWrite } = localVault;
  const workVaultScope = useVaultSessionIdentityScope();
  const latestWorkVaultScopeRef = useRef(workVaultScope);
  useEffect(() => { latestWorkVaultScopeRef.current = workVaultScope; }, [workVaultScope]);

  const handle = selectOpenVaultHandle(localVault.status, localVault.handle);
  const manifest = localVault.manifest;
  const hasFolder = handle !== null && manifest !== null;
  const nativeVaultRootPath = handle ? (getTauriVaultRootPath(handle) ?? null) : null;

  const holds = useCallback((opened: NonNullable<LibrarySelection>) =>
    opened.kind === "report" || opened.kind === "log"
    || (opened.kind === "wiki"
      ? (manifest?.docs ?? []).some((doc) => doc.slug === opened.slug)
      : (manifest?.sources ?? []).some((source) => source.path === opened.path)), [manifest]);
  const [selected, setSelected] = useOpenedInAddress({
    rootPath: nativeVaultRootPath, search, place: segment, isRead: hasFolder && localVault.partialTotal === 0, holds, goTo,
  });
  const latestSelectedRef = useRef<LibrarySelection>(null);
  useEffect(() => {
    latestSelectedRef.current = selected;
  }, [selected]);
  const [homeSurface, setHomeSurface] = useState<LibraryHomeSurface>(null);
  const [searchHost, setSearchHost] = useState<HTMLDivElement | null>(null);
  const [answerComparisonOpen, setAnswerComparisonOpen] = useState(false);
  const guideDoorRef = useRef<HTMLButtonElement | null>(null);
  const questionsDoorRef = useRef<HTMLButtonElement | null>(null);

  useToastAnchor("bottom-right");
  const workRunSnapshot = useWorkRunSnapshot();
  const workCardShown = workCardHoldsSeat(workRunSnapshot);
  useLibraryToastOffsets({ dialogOpen: answerComparisonOpen, workCardShown });
  const skipReaderFocusRef = useRef(false);
  const placeSwitchFocusRef = useRef<Element | null>(null);
  const [pageTurnRunning, setTurnRunning] = useState(false);
  const [pageCompileRunning, setCompileRunning] = useState(false);
  const checkRun = workRunSnapshot.run?.folder === workVaultScope ? workRunSnapshot.run : null;
  // A check or a writing turn started by an earlier visit is still this folder's running turn.
  const lintRunning = isRunActive(checkRun);
  const writingTurn = useActiveTurn(workVaultScope);
  const turnRunning = pageTurnRunning || lintRunning || writingTurn !== null;
  const compileRunning = pageCompileRunning || (writingTurn?.door === "compile" && writingTurn.line.kind !== "connecting");
  const reportUnseen = checkRun?.unseen ?? false;
  const choose = useCallback((next: typeof selected) => {
    setSelected(next);
    if (next?.kind === "report") workRuns.markSeen(workVaultScope);
  }, [setSelected, workVaultScope]);
  const changeSegment = useCallback((next: LibraryIndexSegment) => {
    placeSwitchFocusRef.current = document.activeElement;
    // The check results are the Wiki's own view: Sources opens on its overview, not over them.
    setSelected((opened) => (next === "sources" && (opened?.kind === "report" || opened?.kind === "log") ? null : opened), next);
  }, [setSelected]);
  const [workBusy, setBusy] = useState(false);
  const sourceCopyScope = useVaultIdentityScope();
  // A copy outlives this page, so its store answers; while it runs no other import may start.
  const sourceCopyRunning = useSourceCopy(sourceCopyScope)?.phase === "copying";
  const busy = workBusy || sourceCopyRunning;

  const docs = manifest?.docs ?? EMPTY_DOCS;
  const revisionStamps = useMemo(() => wikiRevisionStamp(docs), [docs]);
  const wikiTitleBySlug = useMemo(
    () => new Map(docs.filter((doc) => isWikiPage(doc)).map((doc) => [doc.slug, doc.title] as const)),
    [docs],
  );
  const wikiPageTitle = useCallback((ref: string) => wikiTitleBySlug.get(ref) ?? null, [wikiTitleBySlug]);
  const model = useLibraryModel({
    manifest,
    fileHandles: localVault.fileHandles,
    vaultRootPath: nativeVaultRootPath,
    locale,
    enabled: hasFolder,
  });
  // A replaced answer says what was true once: the desk finds the one that took its place.
  const deskDocs = useMemo(() => docs.filter((doc) => !isReplacedAnswer(model.pagesBySlug.get(doc.slug))), [docs, model.pagesBySlug]);
  const currentDeskListingVersion = questionDeskListingVersion(deskDocs, model.sources);
  const latestDeskListingVersionRef = useRef(currentDeskListingVersion);
  useEffect(() => { latestDeskListingVersionRef.current = currentDeskListingVersion; }, [currentDeskListingVersion]);
  const { retainedAnswers } = model;
  const knownOriginalPaths = useMemo(() => new Set(model.sources.map((source) => source.path)), [model.sources]);
  const retainedAnswerSlugs = useMemo(
    () => new Set(retainedAnswers.map((answer) => answer.slug)),
    [retainedAnswers],
  );

  const reader = useLibraryReader({
    reducedMotion, localVault, manifest, selected, model, locale,
  });
  // Where the next page body lands once painted: a desk row's claim, or the place a return goes back to.
  const landingRef = useReaderLanding(nativeVaultRootPath, selected);
  const { activeTrail, openLinkedPage, backAlongTrail } = useReaderTrail({
    selected, openPage: reader.selectedWikiDoc, articleScrollRef: reader.articleScrollRef, landingRef, choose,
  });
  const { opened, pendingAnswerFocus } = reader;
  const writing = useDocumentEditing({
    vaultScope: reader.draftScope,
    slug: reader.selectedWikiDoc?.slug ?? null,
    // A saved answer is made anew by its own refresh, which compares it with the one before.
    canEdit: nativeVaultRootPath !== null && !localVault.example && reader.selectedAnswer === null,
  });
  const justAdded = useJustAdded(segment, selected);
  const { arrive } = justAdded;
  const { mark } = justAdded;
  // What came in opens, in Sources, so the person sees it instead of a count.
  const showAdded = useCallback((added: AddedSource[]) => {
    arrive(added);
    setSelected({ kind: "source", path: added[0]!.path }, "sources");
  }, [arrive, setSelected]);
  const writeAddedRef = useRef<(added: AddedSource[]) => void>(() => {});
  const sources = useLibrarySources({
    t, toast, localVault, handle, manifest, nativeVaultRootPath, busy, setBusy, onAdded: showAdded,
    onCopied: mark, onWriteAdded: (added) => writeAddedRef.current(added),
  });
  const {
    findOpen, setFindOpen, discovery, declinedCount, sourceImportFeedback, handleAddFiles,
    handleAddCandidates, handleForgetDeclined,
  } = sources;
  const agent = useLibraryAgent(nativeVaultRootPath, model.sources, {
    createFile: (path: string) => t("wiki.compileCreateFile", { path }),
    modifyFile: (path: string) => t("wiki.compileModifyFile", { path }),
  });
  useOpenWhereWaiting(agent.route === "agent" && agent.runtime ? nativeVaultRootPath : null, DESTINATION_ADDRESS.library, () => agent.setOpen(true));
  const stageAgentName = agent.runtime?.label ?? null;
  const { hashes } = model;
  const answerRefreshLineOf = useCallback((slug: string, question: string) => {
    const page = docs.find((doc) => doc.slug === slug);
    return answerRefreshLine(question, page ? answerObservation(page.frontmatter, knownOriginalPaths, hashes) : null, t);
  }, [docs, hashes, knownOriginalPaths, t]);
  const answerRefresh = useAnswerRefresh({
    handle, sources: model.sources, vaultRoot: nativeVaultRootPath,
    writer: agentWriterId(agent.runtime), start: agent.start, lineOf: answerRefreshLineOf,
  });
  const { capture: captureAnswerRefresh, receive: receiveAnswerRefresh } = answerRefresh;
  const knownSlugs = useMemo(
    () => new Set((manifest?.docs ?? []).map((doc) => doc.slug)),
    [manifest],
  );

  // `useChatWidth` keeps the in-flight drag locally, so a second copy publishes a stale width.
  const chatWidth = useChatWidth();
  const dockOpen = agent.route === "agent" && agent.runtime !== null && nativeVaultRootPath !== null && agent.open;
  const workActivity = useLibraryWorkActivity({ workVaultScope, nativeVaultRootPath, wikiRevisionStamp: revisionStamps, ownSaves: localVault.selfEditTimestamps, agent });
  const {
    agentActivity, setAgentActivity, libraryWorkActivity, handleAcpToolActivityChange,
    localReviewVisible, localReviewBusy, handleTerminalToolObservation, changedWikiPages,
  } = workActivity;
  const conversationDoor =
    agent.route === "agent" && agent.runtime !== null && nativeVaultRootPath !== null ? (
      <LibraryConversationDoor
        activity={agentActivity}
        agentLabel={agent.runtime.label}
        open={agent.open}
        onToggle={() => agent.setOpen(!agent.open)}
      />
    ) : null;
  const closeHomeSurface = useCallback(() => setHomeSurface(null), []);

  const {
    importOpen, setImportOpen, connectors, routeCrossfading, openConcept, openImport, openConnectorSettings,
  } = useLibraryImportFlow({ handle });
  /** A note vault dropped on the empty stage: the import dialog opens on its confirm, copying nothing yet. */
  const [droppedNoteVault, setDroppedNoteVault] = useState<NoteVaultPick | null>(null);
  const openNoteVault = useCallback((vault: NoteVaultPick) => {
    setDroppedNoteVault(vault);
    setImportOpen(true);
  }, [setImportOpen]);
  const { startCopy } = sources;
  const copyNoteVault = useCallback((scan: NoteVaultScan, files: NoteVaultFile[]) => {
    if (!nativeVaultRootPath) return;
    dismissSourceCopy(sourceCopyScope);
    startCopy(requestFromNoteVault(nativeVaultRootPath, scan, files));
  }, [nativeVaultRootPath, sourceCopyScope, startCopy]);
  const home = useLibraryHome({
    selected, setHomeSurface, chatWidth, dockOpen, workActivity,
  });
  const { homeVisible } = home;
  const sendCompile = useCompileSender({ agent, model, locale, nativeVaultRootPath, t, toast });
  const indexColumn = useLibraryIndexColumn({ segment, model });
  const { indexSegment, setReaderEl, indexFolded, libraryIsEmpty } = indexColumn;
  const bandShown = homeVisible && indexSegment !== 'wiki' && model.sources.length > 0;
  const sourceFilter = useSourceFilter({
    sources: model.sources, vaultScope: workVaultScope, listening: bandShown,
  });
  const { sourcePick, setSourcePick, sourceGroupFilter } = useSourcePick({ workVaultScope, t });
  /*
   * Every Compile door sends what it names: the band the next batch, a source's own door that source.
   * The batch is picked only while the band draws it, and on press.
   */
  const localRoute = agent.route === 'local';
  const { continueBatch, press: handleCompile, pressFor: compileSources } = useContinuePress({
    sources: model.sources,
    folderKey: workVaultScope,
    // The local runner reads its own capped targets; the batch names as many, all files it can open.
    size: localRoute ? Math.max(1, agent.localCompile.targets.length) : undefined,
    running: compileRunning || agent.localCompile.status === 'running',
    shown: bandShown,
    eligible: localRoute ? opensLocally : undefined,
    send: sendCompile,
  });
  const overviewBatch = useMemo(() => overviewNextBatch(model.sources, continueBatch), [continueBatch, model.sources]);

  const turns = useLibraryTurns({
    t, locale, toast, failureSentence, markSelfWrite, unmarkSelfWrite, workVaultScope,
    latestWorkVaultScopeRef, handle, nativeVaultRootPath, setSelected, writeOnOpen: writing.setWriteOnOpen, latestSelectedRef,
    skipReaderFocusRef, setTurnRunning, setCompileRunning, choose,
    docs, model, currentDeskListingVersion, latestDeskListingVersionRef, agent,
    captureAnswerRefresh, receiveAnswerRefresh, knownSlugs, workActivity,
  });
  const {
    pendingAskRef, lastAnswer, deskReport, setDeskWorkRequest, deskWorkActivity, reportEpochRef,
    invalidateDeskReport, filingAnswer, fileAnswerNote, judgeWrite, handleFileAnswer,
    handleFileReport, autoDecide, handleTurnStarted, compileBlocked,
  } = turns;
  useEffect(() => {
    writeAddedRef.current = (added) => {
      const rows = addedToWrite(added, model.sources);
      // What cannot be written now opens, where the reason and the way out stand beside it.
      if (compileBlocked !== null || turnRunning || rows.length === 0) showAdded(added);
      else compileSources(rows.slice(0, COMPILE_BATCH_SIZE));
    };
  }, [compileBlocked, compileSources, model.sources, showAdded, turnRunning]);
  const [, setAskedOutside] = useKeptDeskState<string | null>(workVaultScope, 'askedOutside', null);
  const [, setDeskQuestion] = useKeptDeskState(workVaultScope, 'question', '');
  const askInside = (question: string) => {
    setSelected(null, 'wiki');
    setHomeSurface(null);
    setDeskQuestion(question);
    setAskedOutside(question);
  };
  const answerFiling = answerFilingKind(lastAnswer, deskReport, workVaultScope);
  const agentDoor = nativeVaultRootPath !== null && (agent.route === "unavailable" || agent.route === "local");
  const { readerRef, paneBodyRef } = useLibraryFocus({
    selected, setSelected, homeSurface,
    answerComparisonOpen, isWriting: writing.editing, skipReaderFocusRef, placeSwitchFocusRef, indexSegment, sources, workActivity,
  });
  const templateProblems = useWikiTemplateProblems({
    t, locale, toast, nativeVaultRootPath, turnRunning, choose, busy, model, agent, reader, turns,
  });
  const requestHost = useLeaveLibraryRequest({
    vaultRoot: nativeVaultRootPath, folder: workVaultScope, folderName: handle?.name ?? "", pendingFixRef: turns.pendingFixRef,
    questionOf: (kind) => kind === "refresh" ? answerRefresh.snapshot?.question : pendingAskRef.current?.question,
    giveRefreshBack: () => {
      const asked = captureAnswerRefresh();
      if (asked) receiveAnswerRefresh(asked, null, "cancelled");
    },
  });
  const { conversationOwner, observeCheckWork, observeTerminalTool, reportCheckStop } = useConversationWorkReports({
    nativeVaultRootPath, runtimeId: agent.runtime?.id ?? "", onTerminalToolObservation: handleTerminalToolObservation,
  });
  // The conversation on screen is its turn's stage: no card stands for it while it is shown.
  useTurnStage(conversationOwner, dockOpen && hasFolder);
  useWorkRunDoors({
    hasFolder, workVaultScope, conversationRoot: nativeVaultRootPath, writingTurn, choose,
    setAgentOpen: agent.setOpen, setAgentRuntime: agent.setRuntimeId,
  });
  if (!hasFolder) return <LibraryNoFolderStage t={t} />;

  const importDialog = (
    <LibraryImportDialog
      open={importOpen && !routeCrossfading}
      onClose={() => {
        setImportOpen(false);
        setDroppedNoteVault(null);
      }}
      setup={connectors.setup}
      onSetupSaved={() => void connectors.reload()}
      onAddFiles={handleAddFiles}
      onBrief={(brief) => agent.start({ kind: "import", text: brief, shown: t("request.bring") })}
      canRunAgent={agent.route === "agent"}
      onOpenAdvanced={openConnectorSettings}
      nativeRootPath={nativeVaultRootPath}
      droppedNoteVault={droppedNoteVault}
      busy={busy}
      onCopyNoteVault={copyNoteVault}
    />
  );

  const findDocumentsDialog = (
    <FindDocumentsDialog
      open={findOpen}
      onClose={() => setFindOpen(false)}
      outcome={discovery}
      folders={[...new Set([handle.name, ...(discovery?.walkedRoots ?? [])])].join(", ")}
      declinedCount={declinedCount}
      onForgetDeclined={handleForgetDeclined}
      onAdd={handleAddCandidates}
      busy={busy}
      onAddFiles={handleAddFiles}
        addFilesFeedback={sourceImportFeedback}
      addFilesLabel={t("sources.add")}
    />
  );

  // Keyed so the conversation and its agent session survive the first file turning the empty stage into the workspace.
  const agentDock = agent.route === "agent" && agent.runtime && nativeVaultRootPath ? (
        <LibraryAgentDock
          key="agent-dock"
          chatWidth={chatWidth}
          judgeWrite={judgeWrite}
          autoDecide={autoDecide}
          onTurnStarted={handleTurnStarted}
          onTurnActivityChange={setAgentActivity}
          onTurnToolActivityChange={handleAcpToolActivityChange}
          onTerminalToolObservation={observeTerminalTool}
          onTurnStopChange={reportCheckStop}
          onTurnWorkChange={observeCheckWork}
          turnReadOnly={turns.turnReadOnly}
          turnOutlivesScreen={turns.turnOutlivesScreen}
          onFileAnswer={answerFiling === "report" ? handleFileReport : answerFiling === "answer" ? () => void handleFileAnswer() : null}
          filingAnswer={lastAnswer !== null && filingAnswer === lastAnswer}
          fileAnswerNote={fileAnswerNote}
          noticeActions={{
            openPage: (path) => choose({ kind: "wiki", slug: path.replace(/\.md$/, "") }),
          }}
          open={agent.open}
          runtime={agent.runtime}
          runtimes={agent.runtimes}
          onRuntimeChange={agent.setRuntimeId}
          vaultRoot={nativeVaultRootPath}
          mcpServers={agent.mcpServers}
          openingRequest={agent.openingRequest}
          answerFold={
            agent.openingRequest?.kind === "lint"
              ? {
                  request: agent.openingRequest.text,
                  line: tChat("checkAnswerLine"),
                  doorLabel: tChat("checkAnswerDoor"),
                  onOpen: () => choose({ kind: "report" }),
                }
              : null
          }
          knownSlugs={knownSlugs}
          indexBeside={!libraryIsEmpty && !indexFolded}
          onClose={() => agent.setOpen(false)}
          requestHost={requestHost}
        />
      ) : null;

  if (libraryIsEmpty) {
    return (
      <main
        id="main"
        tabIndex={-1}
        data-testid="library-page"
        data-library-state="empty-folder"
        className="relative flex min-h-0 w-full flex-1"
      >
        <LibraryEmptyFolderStage
          key="empty-stage"
          t={t} handle={handle} nativeVaultRootPath={nativeVaultRootPath} busy={busy} openImport={openImport} onNoteVault={openNoteVault}
          conversationDoor={agent.openingRequest && !agent.open ? conversationDoor : null} sources={sources}
          agentName={stageAgentName} agentConnected={agent.route === "agent"} agentChecking={agent.route === "checking"}
        />
        {agentDock}
        {importDialog}
        {findDocumentsDialog}
      </main>
    );
  }


  const readerShowsPage = selected !== null || localReviewVisible;

  const reviewAnswer = answerRefresh.proposal ? () => setAnswerComparisonOpen(true) : null;
  const openWorkTarget = (target: { kind: "source" | "wiki"; ref: string }) =>
    choose(target.kind === "wiki" ? { kind: "wiki", slug: target.ref } : { kind: "source", path: target.ref });

  const indexTitle = t(`index.${segment}`, {
    count: segment === "sources" ? model.sources.length : model.wikiPages.length,
  });
  const headerDoors = (
    <LibraryHomeStrip
      doors={libraryHomeDoors({ t, homeSurface, setHomeSurface, choose, retainedAnswers })}
      conversation={conversationDoor}
      review={reviewAnswer ? (
        <HeaderDoor data-testid="answer-review-open" data-library-door="review" onClick={reviewAnswer}>
          {t('answers.reviewDraft')}
        </HeaderDoor>
      ) : null}
      // An open page has no line of its own for what an agent did to the files; the homes draw theirs.
      workLine={readerShowsPage && nativeVaultRootPath !== null ? (
        <LibraryWorkLine activity={libraryWorkActivity} onSelect={openWorkTarget} pageTitle={wikiPageTitle} changedPages={changedWikiPages} className="mr-1 max-w-80 flex-1" />
      ) : null}
      guideAnchorRef={guideDoorRef}
      questionsAnchorRef={questionsDoorRef}
    />
  );
  const questionDeskVisible = homeVisible && indexSegment === 'wiki';

  return (
    <main
      id="main"
      tabIndex={-1}
      data-testid="library-page"
      data-library-state={localReviewVisible ? "local-review" : opened ? opened.kind : "nothing-open"}
      className="topology-ui-scale relative flex min-h-0 w-full flex-1 bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]"
    >
      {/* A page being read is named by its own title. */}
      {reader.selectedWikiDoc && !writing.editing ? null : <h1 className="sr-only">{indexTitle}</h1>}
      {toolsHost ? createPortal(headerDoors, toolsHost) : null}
      {placesHost && indexFolded && !libraryIsEmpty ? (
        <LibraryPlaceSwitch host={placesHost} place={indexSegment} onChange={changeSegment} t={t} />
      ) : null}
      <LibraryIndexColumn
        onSegmentChange={changeSegment} onAskInside={askInside} t={t} localVault={localVault} workVaultScope={workVaultScope}
        handle={handle} nativeVaultRootPath={nativeVaultRootPath}
        searchHost={searchHost} setSearchHost={setSearchHost} 
        runningSources={continueBatch.running} justAdded={justAdded.marked}
        lintRunning={lintRunning}
        reportUnseen={reportUnseen} choose={choose} busy={busy} model={model}
        openImport={openImport}
        reader={reader} sources={sources} home={home} turns={turns}
        indexColumn={indexColumn} stateFilter={sourceFilter.state} groupFilter={sourceGroupFilter}
      />

      <div
        ref={(node) => {
          readerRef.current = node;
          setReaderEl(node);
        }}
        tabIndex={-1}
        data-testid="library-reader"
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden focus-visible:outline-none"
      >
        <div ref={paneBodyRef} data-testid="library-pane-body" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {localReviewVisible ? (
            <div data-testid="library-local-review" className="min-h-0 flex-1 overflow-y-auto px-3 py-6">
              <div className={`${PAGE_COLUMN_STAGE} mx-auto`}>
                <button
                  type="button"
                  onClick={() => agent.localCompile.dismiss()}
                  disabled={localReviewBusy}
                  data-testid="library-local-review-back"
                  className={controlClass({ shape: "link", tone: "muted", hoverInk: "strong", className: "mb-3" })}
                >
                  <ArrowLeft size={ICON_SIZE.sm} aria-hidden />
                  {t("localCompile.back")}
                </button>
                <LocalCompileCard session={agent.localCompile} model={agent.localModel?.model ?? ""} t={t} />
              </div>
            </div>
          ) : null}
          <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col', (!homeVisible || indexSegment !== 'wiki') && 'hidden')}>
            <LibraryQuestionDesk
              key={workVaultScope}
              docs={deskDocs}
              markdownFiles={docs.length}
              pageFacts={model.pageFacts}
              sources={model.sources}
              hashes={model.hashes}
              vaultRoot={nativeVaultRootPath}
              vaultScope={workVaultScope}
              agentReady={agent.route === 'agent' && agent.runtime !== null && nativeVaultRootPath !== null}
              dockOpen={dockOpen}
              visible={homeVisible && indexSegment === 'wiki'}
              turnRunning={turnRunning}
              workActivity={questionDeskVisible && showLibraryWorkStrip(deskWorkActivity, true) ? <LibraryWorkActivityStrip
                compact activity={deskWorkActivity}
                onSelect={openWorkTarget}
                pageTitle={wikiPageTitle}
              /> : null}
              report={deskReport && deskReport.answer === lastAnswer ? {
                question: deskReport.answer.question,
                text: deskReport.answer.text,
                searchId: deskReport.searchId,
                listingVersion: deskReport.listingVersion,
                vaultScope: deskReport.vaultScope,
                coverage: deskReport.coverage,
                limits: deskReport.limits,
                generatedAt: deskReport.generatedAt,
              } : null}
              onSummarize={({ brief, question, searchId, listingVersion, vaultScope, coverage, limits }) => {
                invalidateDeskReport();
                setDeskWorkRequest({ scope: vaultScope, startedAt: Date.now() });
                pendingAskRef.current = { question, askedOn: null, report: { searchId, listingVersion, vaultScope, coverage, limits, epoch: reportEpochRef.current } };
                agent.start({ kind: 'ask', text: brief, shown: question });
              }}
              onInvalidateReport={invalidateDeskReport}
              onFileReport={deskReport && deskReport.answer === lastAnswer ? () => void handleFileReport() : null}
              filingReport={lastAnswer !== null && filingAnswer === lastAnswer}
              fileReportNote={fileAnswerNote}
              onOpenWiki={(slug, claim) => {
                landingRef.current = claim ? { slug, ...claim } : null;
                choose({ kind: 'wiki', slug });
              }}
              onShowSources={() => changeSegment('sources')}
              onOpenSource={(path, anchor) => {
                choose({ kind: 'source', path, anchor });
              }}
            />
          </div>
          {homeVisible && indexSegment !== 'wiki' ? (
            <div
              data-testid="library-reader-landing"
              className="flex min-h-0 min-w-0 flex-1 flex-col"
            >
              {bandShown ? (
                <SourceProgressBand
                  progress={model.progress}
                  vaultScope={workVaultScope}
                  batch={continueBatch}
                  blocked={turns.compileBlocked
                    ? { reason: turns.compileBlocked, door: agentDoor ? <AgentDoor testId="library-progress-blocked-door" /> : null }
                    : null}
                  filter={sourceFilter}
                  workLine={nativeVaultRootPath !== null ? (
                    <LibraryWorkLine
                      activity={libraryWorkActivity}
                      onSelect={openWorkTarget}
                      pageTitle={wikiPageTitle}
                      changedPages={changedWikiPages}
                      // Reserved from the first paint while an agent can work here, so its first event moves nothing.
                      reserved={!turns.compileBlocked}
                      className="w-full"
                    />
                  ) : null}
                  agentName={agent.runtime?.label ?? null}
                  locale={locale}
                  t={t}
                />
              ) : null}
              {model.sources.length > 0 ? (
                <AfterFirstFrame key={workVaultScope} reading={localVault.partialTotal > 0}>
                <SourcesOverview
                  scope={workVaultScope}
                  asked={model.asked}
                  sources={model.sources}
                  pages={model.wikiPages}
                  batch={overviewBatch}
                  needsAgent={nativeVaultRootPath !== null && agent.route === "unavailable"}
                  readingCount={localVault.partialTotal > 0 ? model.sources.length : null}
                  pick={sourcePick}
                  onPick={setSourcePick}
                  onOpenPage={(slug) => {
                    setHomeSurface(null);
                    choose({ kind: "wiki", slug });
                  }}
                  onOpenSource={(path) => {
                    setHomeSurface(null);
                    choose({ kind: "source", path });
                  }}
                />
                </AfterFirstFrame>
              ) : (
                <LibraryEmptyFolderStage
                  t={t} handle={handle} nativeVaultRootPath={nativeVaultRootPath} busy={busy} openImport={openImport} onNoteVault={openNoteVault}
                  conversationDoor={null} sources={sources}
                  agentName={stageAgentName} agentConnected={agent.route === "agent"} agentChecking={agent.route === "checking"} wikiOnly
                />
              )}
            </div>
          ) : null}
          {!localReviewVisible ? (
            <LibraryDocumentColumn
              t={t} locale={locale} nativeVaultRootPath={nativeVaultRootPath} selected={selected}
              setHomeSurface={setHomeSurface}
              skipReaderFocusRef={skipReaderFocusRef} turnRunning={turnRunning} lintRunning={lintRunning}
              choose={choose} busy={busy} model={model}
              knownOriginalPaths={knownOriginalPaths} agent={agent} answerRefresh={answerRefresh}
              compileSources={compileSources} reader={reader} writing={writing} sources={sources} turns={turns}
              agentDoor={agentDoor} templateProblems={templateProblems}
              reducedMotion={reducedMotion} landingRef={landingRef} onOpenLinkedPage={openLinkedPage}
              addedBand={justAdded.band}
              trailBack={activeTrail.length > 0 ? { title: activeTrail.at(-1)!.title, onPress: backAlongTrail } : null}
              onOpenConcept={openConcept}
            />
          ) : null}
        </div>
      </div>

      {answerRefresh.snapshot && answerRefresh.proposal ? <AnswerRevisionComparison
        open={answerComparisonOpen} question={answerRefresh.snapshot.question}
        before={answerRefresh.snapshot.previousText} after={answerRefresh.proposal.text} notes={answerRefresh.proposal.notes}
        knownOriginalPaths={knownOriginalPaths}
        problems={answerRefresh.proposal.problems} error={answerRefresh.error}
        saving={answerRefresh.phase === 'saving'} onClose={() => setAnswerComparisonOpen(false)}
        onOpenSource={(path, anchor) => { setAnswerComparisonOpen(false); skipReaderFocusRef.current = true; choose({ kind: 'source', path, anchor }); }}
        onSave={() => { void answerRefresh.save().then((result) => {
          if (!result) return;
          pendingAnswerFocus.current = result.slug;
          markSelfWrite(result.slug); setAnswerComparisonOpen(false); agent.setOpen(false); choose({ kind: 'wiki', slug: result.slug });
          toast.show(t(result.state === 'saved' ? 'answers.saved' : 'answers.savedNeedsReview'), result.state === 'saved' ? 'success' : 'error');
        }); }} t={t} /> : null}
      <LibraryHomePopovers
        t={t} homeSurface={homeSurface}
        setHomeSurface={setHomeSurface} guideDoorRef={guideDoorRef} questionsDoorRef={questionsDoorRef}
        choose={choose} busy={busy}
        model={model} retainedAnswers={retainedAnswers} knownOriginalPaths={knownOriginalPaths}
        retainedAnswerSlugs={retainedAnswerSlugs} agent={agent} closeHomeSurface={closeHomeSurface}
        handleCompile={handleCompile} sources={sources} home={home} turns={turns} agentDoor={agentDoor}
        folderName={handle.name}
      />
      {agentDock}
      {model.sources.length > 0 ? <SourceCopyStrip scope={sources.vaultScope} t={t} /> : null}

      {importDialog}

      {findDocumentsDialog}
    </main>
  );
}

const EMPTY_DOCS: never[] = [];

