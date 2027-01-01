import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "use-intl";
import { useDocumentDraftScope, useLocalVault, useVaultIdentityScope, useVaultSessionIdentityScope } from "@/entities/vault-session";
import { isReadInWiki, isWikiPage } from "@/entities/docs-vault";
import { useOpenWhereWaiting } from "@/shared/lib/agent-chat/open-where-waiting";
import { opensLocally } from "@/features/vault-agent";
import {
  dismissSourceCopy,
  FindDocumentsDialog,
  isReplacedAnswer,
  questionDeskListingVersion,
  requestFromNoteVault,
  showLibraryWorkStrip,
  SourceCopyStrip,
  useAnswerReviews,
  useLibraryModel,
  useSourceCopy,
  useTakeBackImport,
  type NoticeUndo,
} from "@/features/library";
import { isRunActive, useActiveTurn, useTurnStage, useWorkRunSnapshot, workCardHoldsSeat, workRuns } from "@/features/work-run";
import { SourcesOverview } from "@/widgets/library-sources-overview";
import { useDocumentEditing, useStrandedDocuments } from "@/widgets/docs-vault";
import { LibraryWorkActivityStrip } from "@/widgets/library-work-activity";
import { LibraryImportDialog } from "@/widgets/library-import";
import {
  type LibraryIndexSegment,
} from "@/shared/lib/preferences/library-preferences";
import type { LibrarySearch } from "@/shared/lib/navigation/screen-searches";
import type { AnswerReview } from "@/shared/lib/open-vault/library-protocol";
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { cn } from "@/shared/lib/cn";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import type { NoteVaultFile, NoteVaultPick, NoteVaultScan } from "@/shared/lib/vault-folder/native-vault/note-vault-protocol";
import { Area } from "@/shared/ui/surfaces/area";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { ArrowLeft } from "lucide-react";
import { PAGE_COLUMN_STAGE } from "@/shared/ui/tokens/page-frame";
import { useFailureSentence } from "@/shared/lib/failures/use-failure-sentence";
import { useToast, useToastAnchor } from "@/shared/ui";
import { useLeaveLibraryRequest } from "../lib/agent/use-leave-library-request";
import { answerRefreshLine } from "../lib/agent/request-lines";
import { useLibraryAgent, type LibraryRequest } from "../lib/agent/use-library-agent";
import { useAnswerRefresh } from "../lib/questions/use-answer-refresh";
import { answerThreadOf } from "../model/questions/use-open-answer";
import { useAnswerChoice } from "../model/questions/use-answer-choice";
import { LocalCompileCard } from "./compile/LocalCompileCard";
import { LibraryAgentDock } from "./agent/LibraryAgentDock";
import { WrittenPagesCheck } from "./agent/WrittenPagesCheck";
import { ConversationDoor, useChatWidth, waitingRequestControl } from "@/widgets/agent-talk-panel";
import { selectOpenVaultHandle } from "@/shared/lib/vault-folder/select-open-vault-handle";
import { LibraryQuestionDesk } from "./questions/LibraryQuestionDesk";
import { LibraryHomeStrip } from "./home/LibraryHomeStrip";
import { useLibraryReader } from "../model/reader/use-library-reader";
import { useLibrarySources } from "../model/sources/use-library-sources";
import { useJustAdded, type AddedSource } from "../model/sources/use-just-added";
import { useLibraryWorkActivity } from "../model/turns/use-library-work-activity";
import { useLibraryHome } from "../model/home/use-library-home";
import { usePagesToLookAt } from "../model/turns/use-pages-to-look-at";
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
import { WritingRunList } from "./progress/WritingRunList";
import { useWritingList } from "../model/progress/use-writing-list";
import { isWritingNow, sourceAtWork } from "../model/progress/writing-list";
import { useContinuePress } from "../model/sources/use-continue-press";
import { LibraryWorkLine } from "./progress/LibraryWorkLine";
import { useSourceFilter } from "../model/sources/use-source-filter";
import { AfterFirstFrame } from "./library-page/AfterFirstFrame";
import { useKeptDeskState } from "../model/turns/kept-desk-state";
import { useLibraryToastOffsets } from "../model/home/library-toast-offsets";
import { useReaderTrail } from "../model/reader/reader-trail";
import { useReaderLanding } from "../model/reader/reading-place";
import { useLibraryImportFlow } from "../model/sources/use-library-import-flow";
import { useCompileSender } from "../model/sources/use-compile-sender";
import { useOpenedInAddress, type GoTo } from "../model/opened-address";
import type { LibraryHomeSurface, LibrarySelection } from "../model/library-selection";
import { useSourcePick } from "../model/sources/use-source-pick";
import { useConversationWorkReports } from "../model/turns/use-conversation-work-reports";
import { useAsideTurn } from "../model/turns/use-aside-turn";
import { useWorkRunDoors } from "../model/turns/use-work-run-doors";
import { useAnswerFold, useAnswerPlace } from "../model/turns/use-answer-place";
import { agentWriterId } from "../model/turns/writer-id";
import { wikiRevisionStamp } from "../model/turns/wiki-revision-stamp";

export function LibraryPage({ segment, search, goTo, countHost = null, toolsHost = null, placesHost = null }: {
  segment: LibraryIndexSegment;
  /** The address: what is open in the Wiki, one step of Back for each thing opened. */
  search: LibrarySearch;
  goTo: GoTo;
  /** Beside the header's title: how many pages the wiki lists. */
  countHost?: HTMLElement | null;
  toolsHost?: HTMLElement | null;
  /** Beside the header's title: where the Wiki and Sources places stand while the index is folded. */
  placesHost?: HTMLElement | null;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const t = useTranslations("library");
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

  const everyStranded = useStrandedDocuments(useDocumentDraftScope(), localVault.status === "loaded" ? manifest?.docs ?? null : null);
  const stranded = useMemo(() => everyStranded.filter(({ slug }) => isReadInWiki(slug)), [everyStranded]);
  const holds = useCallback((opened: NonNullable<LibrarySelection>) =>
    opened.kind === "report" || opened.kind === "log"
    || (opened.kind === "wiki"
      ? [...(manifest?.docs ?? []), ...stranded].some((doc) => doc.slug === opened.slug)
      : (manifest?.sources ?? []).some((source) => source.path === opened.path)), [manifest, stranded]);
  const [selected, setSelected] = useOpenedInAddress({
    rootPath: nativeVaultRootPath, search, place: segment, isRead: hasFolder && localVault.partialTotal === 0, holds, goTo,
  });
  const latestSelectedRef = useRef<LibrarySelection>(null);
  useEffect(() => {
    latestSelectedRef.current = selected;
  }, [selected]);
  const [homeSurface, setHomeSurface] = useState<LibraryHomeSurface>(null);
  const [searchHost, setSearchHost] = useState<HTMLDivElement | null>(null);
  const guideDoorRef = useRef<HTMLButtonElement | null>(null);
  const questionsDoorRef = useRef<HTMLButtonElement | null>(null);

  useToastAnchor("bottom-right");
  const workRunSnapshot = useWorkRunSnapshot();
  const workCardShown = workCardHoldsSeat(workRunSnapshot);
  useLibraryToastOffsets({ workCardShown });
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
  const { opened } = reader;
  const writing = useDocumentEditing({
    vaultScope: reader.draftScope,
    slug: reader.selectedWikiDoc?.slug ?? null,
    isGone: reader.pageIsGone,
    // A saved answer is made anew by its own refresh, which waits beside the one before.
    canEdit: nativeVaultRootPath !== null && !localVault.example && (reader.selectedAnswer === null || reader.pageIsGone),
  });
  const justAdded = useJustAdded(segment, selected);
  const { arrive } = justAdded;
  const { mark } = justAdded;
  // What came in opens, in Sources, so the person sees it instead of a count.
  const showAdded = useCallback((added: AddedSource[]) => {
    arrive(added);
    setSelected({ kind: "source", path: added[0]!.path }, "sources");
  }, [arrive, setSelected]);
  // Whether an import may go is known only after its sources and turns are, so the notice asks through this.
  const noticeUndoRef = useRef<NoticeUndo>(() => undefined);
  const askNoticeUndo = useCallback<NoticeUndo>((root, id) => noticeUndoRef.current(root, id), []);
  const sources = useLibrarySources({
    t, toast, localVault, handle, manifest, nativeVaultRootPath, busy, setBusy, onAdded: showAdded,
    onCopied: mark, noticeUndo: askNoticeUndo,
  });
  const {
    findOpen, setFindOpen, discovery, declinedCount, sourceImportFeedback, handleAddFiles,
    handleAddCandidates, handleForgetDeclined,
  } = sources;
  const agent = useLibraryAgent(nativeVaultRootPath, model.sources, {
    createFile: (path: string) => t("wiki.compileCreateFile", { path }),
    modifyFile: (path: string) => t("wiki.compileModifyFile", { path }),
  });
  useOpenWhereWaiting(agent.route === "agent" && agent.runtime ? nativeVaultRootPath : null, DESTINATION_ADDRESS.library, () => agent.setOpen(true), agent.open);
  const answerReviews = useAnswerReviews(retainedAnswers.length > 0 ? model.asked : null);
  const answerRefreshLineOf = useCallback((question: string, asks: AnswerReview | null) => answerRefreshLine(question, asks, t), [t]);
  const answerPlace = useAnswerPlace(workVaultScope);
  const { startAside, setOpen: setConversationOpen } = agent;
  const requestFocus = useFocusIntent();
  const openRequest = () => {
    setConversationOpen(true);
    requestFocus.focus(waitingRequestControl);
  };
  const { rewriteAsked } = answerPlace;
  const startRewrite = useCallback((request: LibraryRequest, slug: string) => {
    rewriteAsked(request.text, slug);
    startAside(request);
  }, [rewriteAsked, startAside]);
  const answerRefresh = useAnswerRefresh({
    handle, sources: model.sources, vaultRoot: nativeVaultRootPath, reviews: answerReviews,
    writer: agentWriterId(agent.runtime), agentLabel: agent.runtime?.label ?? "",
    start: startRewrite, withdraw: agent.withdraw, lineOf: answerRefreshLineOf,
  });
  const { capture: captureAnswerRefresh, receive: receiveAnswerRefresh } = answerRefresh;
  const newAnswers = useMemo(() => new Set([...answerRefresh.rewrites].flatMap(([slug, { phase }]) => (phase === "ready" ? [slug] : []))), [answerRefresh.rewrites]);
  const knownSlugs = useMemo(
    () => new Set((manifest?.docs ?? []).map((doc) => doc.slug)),
    [manifest],
  );
  const useNewAnswer = useAnswerChoice({ handle, answerRefresh, knownSlugs, readFolder: localVault.refresh, markSelfWrite, unmarkSelfWrite, latestSelectedRef, choose, toast, t });

  // `useChatWidth` keeps the in-flight drag locally, so a second copy publishes a stale width.
  const chatWidth = useChatWidth();
  const dockOpen = agent.route === "agent" && agent.runtime !== null && nativeVaultRootPath !== null && agent.open;
  const workActivity = useLibraryWorkActivity({ workVaultScope, nativeVaultRootPath, wikiRevisionStamp: revisionStamps, ownSaves: localVault.selfEditTimestamps, agent });
  const {
    agentActivity, setAgentActivity, libraryWorkActivity, handleTalkToolActivityChange,
    localReviewVisible, localReviewBusy, handleTerminalToolObservation, changedWikiPages,
  } = workActivity;
  const isEmptyDoorDrawn = agent.openingRequest !== null && !agent.open;
  const conversationDoorOf = (isDrawn: boolean) =>
    agent.route === "agent" && agent.runtime !== null && nativeVaultRootPath !== null ? (
      <ConversationDoor
        testId="library-open-conversation"
        isDrawn={isDrawn}
        doing={agentActivity?.state ?? null}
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
  const isFolderCurrent = useCallback(() => latestWorkVaultScopeRef.current === workVaultScope, [workVaultScope]);
  const compileSender = useCompileSender({ agent, model, locale, nativeVaultRootPath, isCurrent: isFolderCurrent, t, toast });
  const indexColumn = useLibraryIndexColumn({ segment, model, holdsStrandedWords: stranded.length > 0 });
  const { indexSegment, setReaderEl, indexFolded, libraryIsEmpty } = indexColumn;
  const sourcesHomeShown = homeVisible && indexSegment !== 'wiki';
  const writingScreen = useWritingList({ folder: workVaultScope, model, homeShown: sourcesHomeShown });
  const isWritingPages = writingScreen !== null && isWritingNow(writingScreen.list);
  const bandShown = sourcesHomeShown && model.sources.length > 0;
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
    ...compileSender,
  });
  // A press away from the Sources home goes there: the home shows the run it starts. A local turn has its own card.
  const showSourcesHome = useCallback(() => {
    if (agent.route !== "agent" || sourcesHomeShown) return;
    setHomeSurface(null);
    setSelected(null, "sources");
  }, [agent.route, setSelected, sourcesHomeShown]);
  const atWork = writingScreen && isWritingPages ? sourceAtWork(writingScreen.list) : null;
  const runningSources = useMemo(
    () => (isWritingPages ? new Set(atWork === null ? [] : [atWork]) : continueBatch.running),
    [atWork, continueBatch.running, isWritingPages],
  );

  const turns = useLibraryTurns({
    t, locale, toast, failureSentence, markSelfWrite, unmarkSelfWrite, workVaultScope,
    latestWorkVaultScopeRef, handle, nativeVaultRootPath, setSelected, writeOnOpen: writing.setWriteOnOpen, latestSelectedRef,
    skipReaderFocusRef, setTurnRunning, setCompileRunning, choose,
    docs, model, currentDeskListingVersion, latestDeskListingVersionRef, agent,
    captureAnswerRefresh, receiveAnswerRefresh, knownSlugs, workActivity, onAnswerSaved: answerPlace.answerSaved,
  });
  const {
    pendingAskRef, lastAnswer, deskReport, setDeskWorkRequest, deskWorkActivity, reportEpochRef,
    invalidateDeskReport, filingAnswer, fileAnswerNote, handleFileAnswer,
    handleFileReport, handleTurnStarted, compileBlocked,
  } = turns;
  const pagesWithFaults = usePagesToLookAt(nativeVaultRootPath, turns.writtenPages, model.verdicts, model.pagesBySlug);
  const { offer, noticeUndo } = useTakeBackImport({
    rootPath: nativeVaultRootPath, copyScope: sourceCopyScope, refresh: localVault.refresh, t, toast,
    // A page written from a copy cites it, so from then on it is a source like any other.
    canTakeBack: (paths) => !compileRunning && model.sources.every((row) => row.citedBy.length === 0 || !paths.includes(row.path)),
    onTaking: (paths) => {
      const open = latestSelectedRef.current;
      if (open?.kind === "source" && paths.includes(open.path)) setSelected(null, "sources");
    },
  });
  useEffect(() => {
    noticeUndoRef.current = noticeUndo;
  }, [noticeUndo]);
  const [, setAskedOutside] = useKeptDeskState<string | null>(workVaultScope, 'askedOutside', null);
  const [, setDeskQuestion] = useKeptDeskState(workVaultScope, 'question', '');
  const askInside = (question: string) => {
    setSelected(null, 'wiki');
    setHomeSurface(null);
    setDeskQuestion(question);
    setAskedOutside(question);
  };
  const [isReportShown, setReportShown] = useState(false);
  const answerFold = useAnswerFold({
    answers: answerPlace, openingRequest: agent.openingRequest, turnRunning, isReportShown,
    rewriting: answerRefresh.running, rewrites: answerRefresh.rewrites, knownSlugs,
    isDeskVisible: homeVisible && indexSegment === "wiki", selected, choose,
    showDesk: () => {
      setSelected(null, "wiki");
      setHomeSurface(null);
    },
    closeDock: () => agent.setOpen(false),
  });
  // A report is saved where it stands, on the desk.
  const canSaveFromChat = lastAnswer !== null && lastAnswer.origin !== "question-report";
  const agentDoor = nativeVaultRootPath !== null && (agent.route === "unavailable" || agent.route === "local");
  const { readerRef, paneBodyRef } = useLibraryFocus({
    selected, setSelected, homeSurface, answerThread: answerThreadOf(reader.selectedAnswer),
    isWriting: writing.editing, skipReaderFocusRef, placeSwitchFocusRef, indexSegment, sources, workActivity,
  });
  const templateProblems = useWikiTemplateProblems({
    t, locale, toast, nativeVaultRootPath, turnRunning, choose, busy, model, agent, reader, turns,
  });
  const requestHost = useLeaveLibraryRequest({
    vaultRoot: nativeVaultRootPath, folder: workVaultScope, folderName: handle?.name ?? "", pendingFixRef: turns.pendingFixRef,
    questionOf: (kind) => kind === "refresh" ? answerRefresh.running?.snapshot?.question : pendingAskRef.current?.question,
    giveRefreshBack: () => {
      const asked = captureAnswerRefresh();
      if (asked) receiveAnswerRefresh(asked, null, { outcome: "cancelled", stopReason: null });
    },
  });
  const { conversationOwner, observeCheckWork, observeTerminalTool, reportCheckStop } = useConversationWorkReports({
    nativeVaultRootPath, runtimeId: agent.runtime?.id ?? "", onTerminalToolObservation: handleTerminalToolObservation,
  });
  const asideTurn = useAsideTurn({ agent, answerRefresh, isWritingPages, observeWork: observeCheckWork, reportStop: reportCheckStop });
  // The conversation on screen is its turn's stage, and so is the list of pages it writes: no card stands for it
  // while either is shown. What the turn asks is answered in the conversation or on the card.
  const listTellsTurn = isWritingPages && sourcesHomeShown && writingTurn?.phase !== "asking";
  useTurnStage(conversationOwner, (dockOpen || listTellsTurn) && hasFolder);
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
          onTurnStarted={handleTurnStarted}
          onTurnActivityChange={setAgentActivity}
          onTurnToolActivityChange={handleTalkToolActivityChange}
          onTerminalToolObservation={observeTerminalTool}
          onTurnStopChange={asideTurn.onStopChange}
          onTurnWorkChange={asideTurn.onWorkChange}
          turnReadOnly={turns.turnReadOnly}
          asksEachWrite={turns.writeMode === "ask"}
          turnAsksEachWrite={turns.turnAsksEachWrite}
          isOutsidePlace={turns.isOutsidePlace}
          turnOutlivesScreen={turns.turnOutlivesScreen}
          onFileAnswer={canSaveFromChat ? () => void handleFileAnswer() : null}
          filingAnswer={lastAnswer !== null && filingAnswer === lastAnswer}
          fileAnswerNote={fileAnswerNote}
          writtenPages={pagesWithFaults.pages.length === 0 ? null : (
            <WrittenPagesCheck rootPath={nativeVaultRootPath} found={pagesWithFaults} pages={model.pagesBySlug} onOpen={(slug) => choose({ kind: "wiki", slug })} />
          )}
          noticeActions={{
            openPage: (path) => choose({ kind: "wiki", slug: path.replace(/\.md$/, "") }),
          }}
          open={agent.open}
          worksShut={answerRefresh.running !== null || isWritingPages}
          runtime={agent.runtime}
          runtimes={agent.runtimes}
          onRuntimeChange={agent.setRuntimeId}
          vaultRoot={nativeVaultRootPath}
          mcpServers={agent.mcpServers}
          openingRequest={agent.openingRequest}
          answerFold={answerFold}
          knownSlugs={knownSlugs}
          indexBeside={!libraryIsEmpty && !indexFolded}
          onClose={() => agent.setOpen(false)}
          requestHost={requestHost}
        />
      ) : null;

  // Only an answered folder is counted: until then a replaced answer cannot be told from a page.
  // Beside the page's name a bare zero says nothing, and the page itself says that no page is written.
  const wikiCount = countHost && model.asked && model.wikiPages.length > 0 ? createPortal(t('workspace.wikiCount', { count: model.wikiPages.length }), countHost) : null;

  const noteReader = {
    docs, vaultSlugs: reader.vaultSlugs, getDocContent: reader.getDocContent, resolveImage: reader.resolveImage, openDocument: openConcept,
  };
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
          conversationDoor={conversationDoorOf(isEmptyDoorDrawn)} toolsHost={toolsHost} sources={sources} reader={noteReader} folderStamp={manifest}
          agentConnected={agent.route === "agent"} agentChecking={agent.route === "checking"}
        />
        {agentDock}
        {importDialog}
        {findDocumentsDialog}
        {wikiCount}
      </main>
    );
  }


  const readerShowsPage = selected !== null || localReviewVisible;

  const openWorkTarget = (target: { kind: "source" | "wiki"; ref: string }) =>
    choose(target.kind === "wiki" ? { kind: "wiki", slug: target.ref } : { kind: "source", path: target.ref });

  const indexTitle = t(`index.${segment}`, {
    count: segment === "sources" ? model.sources.length : model.wikiPages.length,
  });
  const headerDoors = (
    <LibraryHomeStrip
      doors={libraryHomeDoors({ t, homeSurface, setHomeSurface, choose, retainedAnswers })}
      conversation={conversationDoorOf(true)}
      // An open page has no line of its own for what an agent did to the files; the homes draw theirs.
      workLine={readerShowsPage && nativeVaultRootPath !== null ? (
        <LibraryWorkLine activity={libraryWorkActivity} onSelect={openWorkTarget} pageTitle={wikiPageTitle} changedPages={changedWikiPages} className="mr-1 max-w-80 flex-1" />
      ) : null}
      guideAnchorRef={guideDoorRef}
      questionsAnchorRef={questionsDoorRef}
    />
  );
  const compileBlock = compileBlocked
    ? { reason: compileBlocked, door: agentDoor ? <AgentDoor testId="library-progress-blocked-door" /> : null }
    : null;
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
      {wikiCount}
      {toolsHost ? createPortal(headerDoors, toolsHost) : null}
      {placesHost && indexFolded && !libraryIsEmpty ? (
        <LibraryPlaceSwitch host={placesHost} place={indexSegment} onChange={changeSegment} t={t} />
      ) : null}
      <LibraryIndexColumn
        stranded={stranded}
        onSegmentChange={changeSegment} onAskInside={askInside} t={t} localVault={localVault} workVaultScope={workVaultScope}
        handle={handle} nativeVaultRootPath={nativeVaultRootPath}
        searchHost={searchHost} setSearchHost={setSearchHost} 
        runningSources={runningSources} homeTellsSources={sourcesHomeShown && writingScreen !== null} newAnswers={newAnswers} justAdded={justAdded.marked}
        importUndo={justAdded.band === null ? offer : null}
        lintRunning={lintRunning}
        reportUnseen={reportUnseen} choose={choose} busy={busy} model={model}
        openImport={openImport}
        reader={reader} sources={sources} home={home} turns={turns}
        indexColumn={indexColumn} stateFilter={sourceFilter.state} groupFilter={sourceGroupFilter}
      />

      <Area
        left={indexFolded ? "sheet" : "pane"}
        right="sheet"
        ref={(node) => {
          readerRef.current = node;
          setReaderEl(node);
        }}
        tabIndex={-1}
        data-testid="library-reader"
        className="flex-1 transition-[margin] duration-[var(--motion-settle)] ease-[var(--motion-ease)] focus-visible:outline-none motion-reduce:transition-none"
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
                shown: deskReport.answer.shown,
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
                answerPlace.reportAsked(brief);
                agent.start({ kind: 'ask', text: brief, shown: question });
              }}
              onInvalidateReport={invalidateDeskReport}
              onReportShown={setReportShown}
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
          {sourcesHomeShown && writingScreen ? (
            <WritingRunList
              screen={writingScreen}
              agentName={agent.runtime?.label ?? ""}
              blocked={compileBlock}
              chatBeside={dockOpen}
              onStop={writingTurn ? () => workRuns.stopRun(`turn:${writingTurn.id}`) : null}
              onOpenRequest={openRequest}
              onResume={(left) => compileSources(left, true)}
              onContinue={{ count: continueBatch.next.length, press: handleCompile }}
              onAsk={() => changeSegment("wiki")}
              onOpenPage={(slug) => choose({ kind: "wiki", slug })}
            />
          ) : null}
          {sourcesHomeShown && !writingScreen ? (
            <div
              data-testid="library-reader-landing"
              className="flex min-h-0 min-w-0 flex-1 flex-col"
            >
              {bandShown ? (
                <SourceProgressBand
                  progress={model.progress}
                  vaultScope={workVaultScope}
                  batch={continueBatch}
                  blocked={compileBlock}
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
                  batch={continueBatch}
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
                  conversationDoor={null} toolsHost={null} sources={sources} reader={noteReader} folderStamp={manifest}
                  agentConnected={agent.route === "agent"} agentChecking={agent.route === "checking"} wikiOnly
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
              answerReviews={answerReviews} onUseAnswer={useNewAnswer} chatBeside={dockOpen}
              compileSources={compileSources} reader={reader} writing={writing} sources={sources} turns={turns}
              agentDoor={agentDoor} templateProblems={templateProblems}
              reducedMotion={reducedMotion} landingRef={landingRef} onOpenLinkedPage={openLinkedPage}
              addedBand={justAdded.band} importUndo={offer}
              trailBack={activeTrail.length > 0 ? { title: activeTrail.at(-1)!.title, onPress: backAlongTrail } : null}
              onOpenConcept={openConcept}
            />
          ) : null}
        </div>
      </Area>

      <LibraryHomePopovers
        t={t} homeSurface={homeSurface}
        setHomeSurface={setHomeSurface} guideDoorRef={guideDoorRef} questionsDoorRef={questionsDoorRef}
        choose={choose} busy={busy}
        model={model} retainedAnswers={retainedAnswers} answerReviews={answerReviews} answerRewrites={answerRefresh.rewrites}
        retainedAnswerSlugs={retainedAnswerSlugs} agent={agent} closeHomeSurface={closeHomeSurface}
        handleCompile={() => { showSourcesHome(); handleCompile(); }} sources={sources} home={home} turns={turns} agentDoor={agentDoor}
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

