import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "use-intl";

import type { VaultSourceFile } from "@/entities/docs-vault";
import {
  DEFAULT_RECHECK_LIMIT,
  type MapCheckRun,
  type MapCheckSchedule,
  type RoundLedger,
  type RoundPassEntry,
  type RoundRecord,
  type RoundState,
  type RoundStore,
  type RoundUndone,
  type ScheduleRecord,
  createVaultFileMapCheckStore,
  createVaultFileRoundStore,
  createVaultRoundLedger,
  isOntologyRoundKind,
  isRoundDue,
  mayAskAgent,
  nextDueAt,
  openFinishedMapCheckFile,
  recheckUndonePaths,
  roundFingerprint,
  roundPlaceLabels,
  roundPlaces,
  servicePlaces,
  vaultPlace,
} from "@/entities/library-round";
import { heldFolderOf, ownWrite, useAgentServer, useLocalVault, useRevisionPast } from "@/entities/vault-session";
import { isOrganizationFolder } from "@/shared/lib/vault-folder/folder-contents";
import {
  type AcpTurnCompletion,
  type AcpTurnStart,
  VAULT_MCP_SERVER_NAME,
  atlasToolMode,
  connectorAcpServers,
  runtimeOwnsWriteGate,
  useAcpSession,
  vaultMcpServers,
  vaultSelfReadSlot,
} from "@/features/acp-session";
import { appendWikiLog, buildCompileBrief, completedAcpReadEvent, deleteWikiFile, judgePageWrite, keepCopy, replaceWikiFile, type PageWriteVerdict } from "@/features/library";
import {
  TICK_MS,
  afterPass,
  buildServiceRoundBrief,
  buildOntologyRoundBrief,
  citedSourcePaths,
  createLandings,
  createPassPages,
  isLongOverdue,
  judgeRoundScope,
  planTick,
  readOrMissing,
  readRoundTexts,
  scanPassFolders,
  settlePassPages,
  triggerFor,
  type PassPages,
  type ScopeRequest,
} from "@/features/library-rounds";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { knowForClosedWindow } from "@/shared/lib/desktop-shell/closed-window";
import { windowReturns } from "@/shared/lib/desktop-shell/window-returns";
import type { AgentReadiness, MapCheckRunnerValue, RecheckUndoOutcome, RoundUnrecorded, RoundsRunnerValue, RoundsStoreStatus, RunHistory, SchedulesRunnerValue } from "@/features/library-rounds";
import { readVaultConnectors } from "@/features/mcp-connectors";
import { workRuns } from "@/features/work-run";
import { answerTurns, panelEngineOf } from "@/widgets/acp-chat-panel";
import { isWikiFurnitureSlug } from "@/shared/lib/library/wiki-page-schema";
import { mapCheckMayStart, runMapCheck, stopMapCheck } from "@/shared/lib/automations/tauri-map-check";
import { forgetApproval, readMachineApprovals, recordApproval, subscribeMachineApprovals, useMachineApprovals } from "@/shared/lib/connectors/machine-approvals";
import {
  listTauriVaultLinks,
  readTauriVaultText,
} from "@/shared/lib/vault-folder/native-vault/tauri-vault-files";
import { lookAtGitAgain } from "@/shared/lib/open-vault/git-look";
import { nativeVaultFileHashes } from "@/shared/lib/vault-folder/native-vault/tauri-vault-fingerprint";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { readNoteText } from "@/shared/lib/vault-folder/native-vault/tauri-note-texts";
import { selectOpenVaultHandle } from "@/shared/lib/vault-folder/select-open-vault-handle";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import {
  gitRecheckCommit,
  gitRecheckDiffs,
  gitRecheckRecover,
  gitRecheckState,
  gitRecheckUndo,
  gitUncommittedPaths,
} from "@/shared/lib/git/tauri-recheck";

import { checkInTime } from "../turns/check-in-time";
import { wikiWriteOf } from "../turns/wiki-write";
import { summarizeAgentTurn } from "./agent-turn-summary";
import { askRoundLibrary } from "./ask-round-library";
import { runHeadlessTurn } from "./headless-turn";
import { runMapCheckPass } from "./map-check-pass";
import { runRoundTalkTurn } from "./round-talk-turn";
import { unallowedRoundIds } from "./round-allowance";
import { reconcileRoundDueTimes } from "./round-due-times";
import { readStaleCandidates } from "./recheck-candidates";
import {
  type RecheckPassResult,
  buildInterruptedRecheckEntry,
  buildRecheckPassEntry,
  buildRecheckUndoEntry,
  recheckUndoMessage,
  runRecheckPass,
} from "./recheck-pass";
import { buildFailedPassEntry, buildFinishedPassEntry, buildWrittenPagesLogLine, changedSourcesOf, type PassEntryStart } from "./round-pass-entry";
import { claimRun, recordCutShort } from "./run-claim";
import { useGuardedAcpRuntime } from "./use-guarded-acp-runtime";
import { pollAgain } from "@/shared/lib/scheduling/delays";

/**
 * Mounted once app-wide through `LibraryRoundsProvider`. Every minute it asks `planTick` what to do
 * and runs due rounds one at a time with a headless session. `judgeRoundScope` decides what a pass
 * may do. A round runs only once this Mac allowed its exact definition (`roundFingerprint`).
 */

interface PassData {
  sources: readonly VaultSourceFile[];
  hashes: ReadonlyMap<string, string>;
  pages: PassPages;
  knownSources: Set<string>;
}

const EMPTY_ROUNDS: RoundRecord[] = [];
const NO_UNRECORDED: ReadonlyMap<string, RoundUnrecorded> = new Map();
const EMPTY_MAP_CHECKS: MapCheckSchedule[] = [];
const HISTORY_READING: RunHistory = { status: "reading" };
const NO_ENTRIES: readonly RoundPassEntry[] = [];
const NO_MAP_CHECK_RUNS: MapCheckRun[] = [];
const NO_MAP_CHECK_UNRECORDED: MapCheckRunnerValue["unrecorded"] = new Map();
const NONE_WAITING: ReadonlySet<string> = new Set();
const SCHEDULE_FILE = ".ontology-atlas/rounds.json";
const MAP_CHECK_SCHEDULE_FILE = ".ontology-atlas/map-check-schedule.json";
const LEDGER_FILE = ".ontology-atlas/rounds-ledger.jsonl";
const WIKI_LOG_FILE = "wiki/_log.md";

const emptyPassData = (): PassData => ({
  sources: [],
  hashes: new Map<string, string>(),
  pages: createPassPages([]),
  knownSources: new Set<string>(),
});

type ActivePass = { round: RoundRecord; claim: PassClaim; data: PassData; landings: ReturnType<typeof createLandings> };
type PassRequest = ScopeRequest & { title?: string | null; toolCallId?: string | null; statedPaths?: readonly string[] };
type PassDecision = string | { reject: string };

/** The scope's decision on one request, with `page` the app's verdict on its page write. */
function decideInPass(active: ActivePass, request: PassRequest, rootPath: string, page: (PageWriteVerdict & { isDraft: boolean }) | null): PassDecision {
  const verdict = judgeRoundScope({
    request,
    round: {
      kind: active.round.kind,
      onStale: active.round.onStale,
      connectorName: active.round.connectorName,
      connectorNames: servicePlaces(roundPlaces(active.round)).map((place) => place.connectorName),
    },
    vaultRoot: rootPath,
    vaultServerName: VAULT_MCP_SERVER_NAME,
    atlasToolMode,
    judgeWrite: () => page,
    node: (relative) => active.data.pages.node(relative),
    unsafe: (relative) => active.data.pages.unsafe(relative),
  });
  if (verdict.decision !== "allow") return { reject: verdict.reason };
  if (verdict.wrote?.text != null) {
    active.data.pages.commit(verdict.wrote.path, verdict.wrote.text);
    active.landings.expect(request.toolCallId, verdict.wrote.path);
  } else if (verdict.wrote) active.data.knownSources.add(verdict.wrote.path);
  return verdict.note;
}

/** A document a connector brought names the address it came from. */
async function isFromService(text: string): Promise<boolean> {
  return typeof (await readNoteText(text)).frontmatter.source_url === "string";
}

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}

/** The file a kind of schedule is kept in, and the next times that file refused. */
interface ScheduleFile {
  store: RoundStore<ScheduleRecord>;
  held: Map<string, string>;
  path: string;
}

/** Another copy of Atlas started this run or finished it, so it is recorded there and not here. */
class RunTaken extends Error {}

/** The turn one pass holds from its start to its ledger line. */
interface PassClaim {
  passId: string;
  seatKey: string;
  /** Set once the person ended it, took its permission back or left its folder. */
  stopped: boolean;
  /** The run is on disk as started: its agent may have been asked, and its schedule is past it. */
  spent: boolean;
  /** The folder was left, which is not a word about the schedule: a stopped run stays due there unless it is spent. */
  folderLeft: boolean;
  aborted: Promise<void>;
  mark: (phase: NonNullable<RoundsRunnerValue["running"]>["phase"]) => void;
}

export function useRoundsRunner(): SchedulesRunnerValue {
  const vault = useLocalVault("agentConfigStatus", "handle", "manifest", "restoreAttempted", "status");
  // Taken out here: a callback that named `vault` would keep an earlier folder's documents in memory.
  const { markSelfWrite, restoreAttempted, unmarkSelfWrite } = vault;
  /** This page was made anew for a folder that has not opened yet, and may be away for now. */
  const awaitsFolderRef = useRef(windowReturns()?.hadFolder === true);
  const locale = useLocale();
  const handle = selectOpenVaultHandle(vault.status, vault.handle);
  const rootPath = handle ? getTauriVaultRootPath(handle) ?? null : null;
  const store: RoundStore | null = useMemo(() => (handle && rootPath ? createVaultFileRoundStore(handle) : null), [handle, rootPath]);
  const ledger: RoundLedger | null = useMemo(() => (handle && rootPath ? createVaultRoundLedger(handle) : null), [handle, rootPath]);

  const mapCheckStore: RoundStore<MapCheckSchedule> | null = useMemo(
    () => (handle && rootPath ? createVaultFileMapCheckStore(handle) : null),
    [handle, rootPath],
  );
  const finishedCheck = useMemo(() => (handle && rootPath ? openFinishedMapCheckFile(handle) : null), [handle, rootPath]);

  const [storeStatus, setStoreStatus] = useState<RoundsStoreStatus>("no-vault");
  const [state, setState] = useState<RoundState | null>(null);
  const [history, setHistory] = useState<RunHistory>(HISTORY_READING);
  /** The passes last read; `null` while the history is not read, which never stands for one with no run. */
  const passesRef = useRef<readonly RoundPassEntry[] | null>(null);
  const [running, setRunning] = useState<RoundsRunnerValue['running']>(null);
  const [revision, setRevision] = useState(0);
  const [inRepository, setInRepository] = useState<boolean | null>(null);

  const [mapCheckStatus, setMapCheckStatus] = useState<RoundsStoreStatus>("no-vault");
  const [mapChecks, setMapChecks] = useState<MapCheckSchedule[]>(EMPTY_MAP_CHECKS);
  const [mapCheckRuns, setMapCheckRuns] = useState<MapCheckRun[]>(NO_MAP_CHECK_RUNS);
  const [mapCheckUnrecorded, setMapCheckUnrecorded] = useState(NO_MAP_CHECK_UNRECORDED);
  const [waiting, setWaiting] = useState<ReadonlySet<string>>(NONE_WAITING);
  const waitingRef = useRef(waiting);
  const showWaiting = useCallback((ids: readonly string[]) => {
    // Called every minute: an unchanged answer must not render the shell above every screen.
    if (ids.length === waitingRef.current.size && ids.every((id) => waitingRef.current.has(id))) return;
    waitingRef.current = ids.length > 0 ? new Set(ids) : NONE_WAITING;
    setWaiting(waitingRef.current);
  }, []);

  const mapChecksRef = useRef<MapCheckSchedule[]>(EMPTY_MAP_CHECKS);
  const heldMapCheckDueRef = useRef(new Map<string, string>());
  const stateRef = useRef<RoundState | null>(null);
  const runningRef = useRef<RoundsRunnerValue['running']>(null);
  const lastTickRef = useRef<Date | null>(null);
  /** When the clock first found an answer in the folder; a run it holds is as late as it was then. */
  const answerHeldFromRef = useRef<Date | null>(null);
  const heldDueRef = useRef(new Map<string, string>());
  const [unrecorded, setUnrecorded] = useState<ReadonlyMap<string, RoundUnrecorded>>(NO_UNRECORDED);
  const manifestRef = useLatestRef(vault.manifest);
  const revisionPast = useRevisionPast(heldFolderOf(vault.manifest)?.identity ?? null);
  /** Nothing read from one folder may stand for the next one while that one is being read. */
  const forgetFolder = useCallback(() => {
    stateRef.current = null;
    passesRef.current = null;
    mapChecksRef.current = EMPTY_MAP_CHECKS;
    heldDueRef.current = new Map();
    heldMapCheckDueRef.current = new Map();
    setStoreStatus("no-vault");
    setState(null);
    setHistory(HISTORY_READING);
    setInRepository(null);
    setUnrecorded(NO_UNRECORDED);
    setMapCheckStatus("no-vault");
    setMapChecks(EMPTY_MAP_CHECKS);
    setMapCheckRuns(NO_MAP_CHECK_RUNS);
    setMapCheckUnrecorded(NO_MAP_CHECK_UNRECORDED);
    answerHeldFromRef.current = null;
    showWaiting([]);
  }, [showWaiting]);

  const abortRef = useRef<{ roundId: string; stop: () => void; stopIfNotAllowed: () => void; leaveFolder: () => void } | null>(null);
  const tickRef = useRef<() => Promise<void>>(async () => {});
  /** Until the runs an earlier Atlas left unfinished here are in the history; a run started before that would take their mark. */
  const settlingRef = useRef<Promise<void> | null>(null);
  const underWayRef = useRef(new Set<string>());

  /** The folder on screen. What ends after its own folder was left writes there and changes nothing here. */
  const openFolderRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    openFolderRef.current = rootPath;
    return () => {
      openFolderRef.current = null;
      abortRef.current?.leaveFolder();
      forgetFolder();
    };
  }, [forgetFolder, rootPath]);
  const isOpenFolder = useCallback(() => openFolderRef.current === rootPath, [rootPath]);
  /** What a run writes during an answer would join that answer's undo, so the clock starts none until it ends. */
  const answerHolds = useCallback(() => {
    if (!rootPath || !answerTurns.underWay(rootPath)) return false;
    answerHeldFromRef.current ??= new Date();
    return true;
  }, [rootPath]);

  const codexRegisteredCommand = vault.agentConfigStatus?.codexRegisteredCommand ?? null;
  const codexConfigValid = vault.agentConfigStatus?.codexConfigValid === true;

  const refresh = useCallback(async () => {
    await Promise.resolve();
    if (!store || !mapCheckStore || !ledger || !isOpenFolder()) return;
    const [read, checks, lines, git] = await Promise.all([
      store.read(),
      mapCheckStore.read(),
      // Unread, the history says so (`unread`).
      ledger.read().catch((error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        return null;
      }),
      // Refused, whether this folder is in a repository stays unknown (`null`), as before it is asked;
      // a recheck then says itself what Git refused.
      rootPath ? gitRecheckState(rootPath).catch((error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        return null;
      }) : Promise.resolve(null),
    ]);
    if (!isOpenFolder()) return;
    const now = new Date();
    const [rounds, schedules] = await Promise.all([
      reconcileRoundDueTimes(read.state.rounds, heldDueRef.current, store, now),
      reconcileRoundDueTimes(checks.state.rounds, heldMapCheckDueRef.current, mapCheckStore, now),
    ]);
    if (!isOpenFolder()) return;
    setInRepository(git ? git.repository : null);
    setMapCheckStatus(checks.status);
    setMapChecks(schedules);
    mapChecksRef.current = schedules;
    setMapCheckRuns(lines?.mapChecks ?? NO_MAP_CHECK_RUNS);
    const current: RoundState = { ...read.state, rounds };
    setStoreStatus(read.status);
    setState(current);
    stateRef.current = current;
    passesRef.current = lines?.passes ?? null;
    setHistory(lines ? { status: "read", entries: lines.passes, newer: lines.newer, damaged: lines.damaged } : { status: "unread" });
    setRevision((value) => value + 1);
  }, [isOpenFolder, ledger, mapCheckStore, rootPath, store]);

  useEffect(() => {
    void (async () => {
      await refresh();
    })();
  }, [refresh]);

  const agentServer = useAgentServer();
  const scan = useGuardedAcpRuntime(rootPath);
  const runtime = scan.status === "ready" ? scan.runtime : null;
  const runtimeId = runtime?.id ?? null;
  // The person's own Claude Code starts nothing unasked: a run that may ask it waits for "Run now".
  const agentStarts = runtimeId !== null && panelEngineOf(runtimeId) === "talk" ? "on-a-press" as const : "by-the-clock" as const;
  const startsByTheClock = useCallback((round: ScheduleRecord) => agentStarts === "by-the-clock" || !mayAskAgent(round), [agentStarts]);
  // Read per render: a memo keyed on the manifest keeps a switched-away folder alive (`vault-switch-release`).
  const organizationFolder = isOrganizationFolder(vault.manifest);
  const mcpServers = useMemo(() => {
    const registration =
      vaultSelfReadSlot(runtimeId) === "codex-config"
        ? {
            command: codexRegisteredCommand,
            validForCurrentVault: codexConfigValid,
          }
        : null;
    return vaultMcpServers(agentServer.launch, rootPath, registration, { ownsWriteGate: runtimeOwnsWriteGate(runtimeId), organizationFolder });
  }, [agentServer.launch, organizationFolder, rootPath, runtimeId, codexConfigValid, codexRegisteredCommand]);
  /** This runner outlives every screen that changes or allows a server, so a run reads both when it begins. */
  const readMoreServers = useCallback(async () => {
    if (!handle) return [];
    const { connectors, allowedHere } = await readVaultConnectors(handle);
    return connectorAcpServers(connectors, runtimeId, allowedHere);
  }, [handle, runtimeId]);

  // Read live, not from a render's snapshot, so a stale closure cannot run an unallowed round.
  const allowedNow = useCallback(
    (round: ScheduleRecord) => readMachineApprovals().approves("round", rootPath, round.id, roundFingerprint(round)),
    [rootPath],
  );

  const agentReady = Boolean(runtimeId && rootPath && agentServer.launch);
  const agent: AgentReadiness = agentReady ? "ready" : scan.status !== "ready" ? scan.status : agentServer.pending ? "checking" : "unknown";
  const agentChecking = agent === "checking";

  const activeRef = useRef<ActivePass | null>(null);
  const completionRef = useRef<((completion: AcpTurnCompletion) => void) | null>(null);
  const landingsRef = useRef<ReturnType<typeof createLandings> | null>(null);

  /** Page writes are judged one at a time, each against the pass's view its earlier writes left. */
  const pageJudgementsRef = useRef<Promise<unknown>>(Promise.resolve());

  const autoDecide = useCallback((request: PassRequest): PassDecision | Promise<PassDecision> => {
    const active = activeRef.current;
    if (!active || active.claim.stopped || !rootPath) return { reject: "no-round" };
    const write = wikiWriteOf(request, rootPath);
    // A run asks nobody, so an edit that reaches a page no check can answer for is refused, whichever file it leads with.
    if (write.state === "unjudged" && request.toolKind === "edit") return { reject: write.path };
    if (write.state !== "page") return decideInPass(active, request, rootPath, null);
    const { path } = write;
    const judge = async (): Promise<PassDecision> => {
      const held = { page: active.data.pages.current(path), sources: [...active.data.knownSources] };
      const judged = await checkInTime(judgePageWrite, rootPath, request, held);
      const page = judged === "elsewhere" ? null : judged;
      // A refused read cannot show the page is a draft, so it is judged as one that is not.
      const isDraft = page !== null && (await readRoundTexts([page]).catch((error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        return null;
      }))?.[0]?.problem === null;
      if (activeRef.current !== active || active.claim.stopped) return { reject: "no-round" };
      return decideInPass(active, request, rootPath, page && !active.data.pages.conflict(page.path) ? { ...page, isDraft } : null);
    };
    // The next write is judged after this one settles either way; this one's failure is its caller's.
    const decided = pageJudgementsRef.current.then(judge, judge);
    pageJudgementsRef.current = decided;
    return decided;
  }, [rootPath]);

  const onTurnStarted = useCallback((_turn: AcpTurnStart) => {
    return (completion: AcpTurnCompletion) => {
      completionRef.current?.(completion);
    };
  }, []);

  /** The pass the session's tool calls report to: its seat key, and the calls it has yet to read. */
  const seatRef = useRef<{ key: string; counts: boolean; settled: string[] } | null>(null);
  const onToolSettled = useCallback((toolCallId: string, status: string) => {
    landingsRef.current?.settled(toolCallId, status);
    if (status === "completed") seatRef.current?.settled.push(toolCallId);
  }, []);

  const session = useAcpSession({
    runtimeId: runtimeId ?? "",
    vaultRoot: rootPath,
    mcpServers,
    readMoreServers,
    approvalSettleMs: 0,
    autoDecide,
    onTurnStarted,
    onToolSettled,
  });
  const statusRef = useRef(session.status);
  const sessionRef = useRef(session);
  useEffect(() => {
    statusRef.current = session.status;
    sessionRef.current = session;
  }, [session]);

  // A settled call is found from the newest event back, where it sits: O(calls settled since).
  // A call can settle before the render that carries its completed event; it waits for that one.
  const sessionEvents = session.events;
  useEffect(() => {
    const seat = seatRef.current;
    if (!seat || seat.settled.length === 0) return;
    const waiting = new Set(seat.settled.splice(0));
    const found: string[] = [];
    for (let index = sessionEvents.length - 1; index >= 0 && waiting.size > 0; index -= 1) {
      const event = sessionEvents[index]!;
      if (event.kind !== "tool" || event.status !== "completed" || !waiting.delete(event.id)) continue;
      const read = completedAcpReadEvent(event, rootPath, Date.now());
      if (read?.target) found.push(read.target.ref);
    }
    seat.settled.push(...waiting);
    for (const ref of found.reverse()) workRuns.observeScheduledDocument(seat.key, ref, seat.counts);
  }, [rootPath, sessionEvents]);

  useEffect(() => subscribeMachineApprovals(() => abortRef.current?.stopIfNotAllowed()), []);

  const stopPassFor = useCallback((roundId: string) => {
    const abort = abortRef.current;
    if (!abort || abort.roundId !== roundId) return false;
    abort.stop();
    return true;
  }, []);

  const agentTurn = useCallback(async (
    brief: string,
    aborted: Promise<void>,
  ): Promise<{ failed: boolean; error: string | null } & ReturnType<typeof summarizeAgentTurn>> => {
    const done = new Promise<AcpTurnCompletion | null>((resolve) => {
      completionRef.current = resolve;
    });
    const { failed, completion } = await runHeadlessTurn({
      session: () => sessionRef.current,
      status: () => statusRef.current,
      brief,
      aborted,
      completion: done,
    });
    completionRef.current = null;
    return { failed, error: null, ...summarizeAgentTurn(completion?.events ?? []) };
  }, []);

  const talkTurn = useCallback(async (round: RoundRecord, brief: string, aborted: Promise<void>, onPageWritten: (path: string) => void) => {
    const seat = seatRef.current;
    const names = new Set(servicePlaces(roundPlaces(round)).map((place) => place.connectorName));
    if (round.connectorName) names.add(round.connectorName);
    const connectors = round.kind === "service" ? await readMoreServers() : [];
    return runRoundTalkTurn({
      folder: rootPath!,
      kind: round.kind,
      brief,
      locale,
      servers: [...(mcpServers ?? []), ...connectors.filter((server) => names.has((server as { name: string }).name))],
      aborted,
      onWritten: (path) => {
        if (path.startsWith("wiki/")) onPageWritten(path);
      },
      onRead: (path) => {
        if (seat) workRuns.observeScheduledDocument(seat.key, path, seat.counts);
      },
    });
  }, [locale, mcpServers, readMoreServers, rootPath]);

  const readPassData = useCallback(async (observePage: (path: string) => void): Promise<PassData | null> => {
    const manifest = manifestRef.current;
    if (!manifest || !rootPath || !handle) return null;
    const docs = manifest.docs;
    const sources = manifest.sources ?? [];
    const hashes = (await nativeVaultFileHashes(rootPath, citedSourcePaths(docs))) ?? new Map<string, string>();
    const scan = await scanPassFolders(handle, (directory) => listTauriVaultLinks(rootPath, directory));
    const read = scan.pages.flatMap((page) => (page.text === null ? [] : [{ path: page.path, text: page.text, before: null }]));
    const kinds = await readRoundTexts(read);
    const nodes = [
      ...docs.filter((doc) => typeof doc.frontmatter.kind === "string").map((doc) => doc.path),
      ...read.filter((_, at) => kinds[at]!.declaresKind).map((page) => page.path),
    ];
    for (const page of scan.pages) {
      if (page.text !== null && !isWikiFurnitureSlug(page.path.slice(0, -3))) observePage(page.path);
    }
    return { sources, hashes, pages: createPassPages({ ...scan, complete: true, nodes }), knownSources: new Set(sources.map((source) => source.path)) };
  }, [handle, manifestRef, rootPath]);

  /** Takes the one turn every pass waits for; the caller gives it back when its record is written. */
  const claimTurn = useCallback((schedule: ScheduleRecord, startedAt: Date): PassClaim => {
    const passId = newId();
    const seatKey = workRuns.beginScheduled({
      id: passId,
      roundId: schedule.id,
      name: schedule.name,
      lane: isOntologyRoundKind(schedule.kind) ? "ontology" : "documents",
      folder: workRuns.read().folder,
      startedAt: startedAt.getTime(),
    });
    const mark: PassClaim["mark"] = (phase) => {
      const next: NonNullable<RoundsRunnerValue['running']> = { roundId: schedule.id, roundName: schedule.name, startedAt: startedAt.toISOString(), phase };
      runningRef.current = next;
      setRunning(next);
      workRuns.observeScheduledStep(seatKey, phase);
    };
    let stop = () => {};
    const aborted = new Promise<void>((resolve) => {
      stop = resolve;
    });
    const claim: PassClaim = { passId, seatKey, stopped: false, spent: false, folderLeft: false, aborted, mark };
    const stopByPerson = () => {
      claim.stopped = true;
      stop();
    };
    abortRef.current = {
      roundId: schedule.id,
      stop: stopByPerson,
      stopIfNotAllowed: () => {
        if (!allowedNow(schedule)) stopByPerson();
      },
      leaveFolder: () => {
        claim.folderLeft ||= !claim.stopped;
        stopByPerson();
      },
    };
    workRuns.setScheduledStop(seatKey, stopByPerson);
    mark("checking");
    return claim;
  }, [allowedNow]);

  /** Gives the turn back. The clock of a folder opened meanwhile found the turn taken, so it looks again. */
  const releaseTurn = useCallback(() => {
    runningRef.current = null;
    setRunning(null);
    if (!isOpenFolder()) void tickRef.current();
  }, [isOpenFolder]);

  const fileOfKind = useCallback((kind: ScheduleRecord["kind"]): ScheduleFile | null => {
    // The file answers for `kind` alone, so a record of that kind is one its store takes.
    const anyStore = (kind === "mapCheck" ? mapCheckStore : store) as RoundStore<ScheduleRecord> | null;
    if (!anyStore) return null;
    return kind === "mapCheck"
      ? { store: anyStore, held: heldMapCheckDueRef.current, path: MAP_CHECK_SCHEDULE_FILE }
      : { store: anyStore, held: heldDueRef.current, path: SCHEDULE_FILE };
  }, [mapCheckStore, store]);

  /** Moves a schedule past its run. Returns the file when it refused, and the next time is held here. */
  const moveOn = useCallback(async (schedule: ScheduleRecord, runId: string, endedAt: Date): Promise<string[]> => {
    const file = fileOfKind(schedule.kind);
    if (!file) return [];
    let next = afterPass(schedule, endedAt);
    // A refused write is a file not written: the run lists it as unrecorded and the time is held here.
    const saved = await file.store
      .patch(schedule.id, (current) => {
        next = afterPass(current, endedAt);
        return current.started?.id === runId ? { ...next, started: undefined } : next;
      })
      .then((result) => result.status === "saved", () => false);
    if (saved) {
      file.held.delete(schedule.id);
      return [];
    }
    if (isOpenFolder()) file.held.set(schedule.id, next.nextDueAt);
    return [file.path];
  }, [fileOfKind, isOpenFolder]);

  const runMapCheckSchedule = useCallback(async (schedule: MapCheckSchedule, trigger: MapCheckRun["trigger"]) => {
    if (!finishedCheck || !ledger || !rootPath || !isOpenFolder() || runningRef.current || !allowedNow(schedule)) return;
    const startedAt = new Date();
    const claim = claimTurn(schedule, startedAt);
    showWaiting([...waitingRef.current].filter((id) => id !== schedule.id));
    const run = await runMapCheckPass({
      schedule,
      passId: claim.passId,
      trigger,
      startedAt,
      check: (runId) => {
        // Review and the map open from this run's answer, so they read Git as it does.
        lookAtGitAgain();
        return runMapCheck(rootPath, runId);
      },
      stop: stopMapCheck,
      finished: finishedCheck,
      aborted: claim.aborted,
    });
    abortRef.current = null;
    try {
      const staysDue = claim.folderLeft && run.end === "stopped";
      const files = staysDue ? [] : await moveOn(schedule, run.id, new Date(run.endedAt));
      if (!await ledger.append(run).then(() => true, () => false)) files.push(LEDGER_FILE);
      if (isOpenFolder()) setMapCheckUnrecorded((current) => {
        if (files.length === 0 && !current.has(schedule.id)) return current;
        const changed = new Map(current);
        if (files.length > 0) changed.set(schedule.id, { run, files });
        else changed.delete(schedule.id);
        return changed;
      });
      await refresh();
    } finally {
      releaseTurn();
      // Only what a first check found, or something new, rings the rail tile; every other end is read on the schedule's row.
      const toldConcepts = (run.counts?.isFirst ? run.counts.foundConcepts : run.counts?.newConcepts) ?? 0;
      workRuns.finishScheduled(claim.seatKey, toldConcepts > 0
        ? { stopped: false, result: { outcome: "stale", checked: run.counts!.compared, stale: toldConcepts, written: 0, summary: "" } }
        : { stopped: true }, Date.parse(run.endedAt));
    }
  }, [allowedNow, claimTurn, finishedCheck, isOpenFolder, ledger, moveOn, refresh, releaseTurn, rootPath, showWaiting]);

  const runPass = useCallback(async (round: RoundRecord, trigger: RoundPassEntry["trigger"]) => {
    if (!store || !ledger || !rootPath || !handle || !isOpenFolder() || runningRef.current) return;
    if (round.kind === "recheck" && !passesRef.current) {
      // Without the history a recheck asks again about what it left, and cannot see its last commit was refused.
      await refresh();
      if (!passesRef.current || !isOpenFolder() || runningRef.current) return;
    }
    const previous = passesRef.current ?? NO_ENTRIES;
    if (!allowedNow(round)) return;
    const vault = handle;
    const startedAt = new Date();
    const claim = claimTurn(round, startedAt);
    const { passId, seatKey, mark, aborted } = claim;
    underWayRef.current.add(passId);
    /** Null once another folder is open: this pass judges and records the one it started in. */
    const manifestOfPass = () => (isOpenFolder() ? manifestRef.current : null);
    // Each kind counts what its ledger line calls checked; an ontology review, the files its agent read.
    const seat = { key: seatKey, counts: round.kind === "ontology", settled: [] as string[] };
    seatRef.current = seat;
    const places = roundPlaces(round);
    const watched = vaultPlace(places);
    const services = servicePlaces(places);
    const start: PassEntryStart = { id: passId, roundId: round.id, roundName: round.name, kind: round.kind, startedAt: startedAt.toISOString(), places: roundPlaceLabels(places), trigger };
    let entry: RoundPassEntry;
    let created: string[] = [];
    let isTaken = false;
    try {
      const data: PassData | null = isOntologyRoundKind(round.kind)
        ? emptyPassData()
        : await readPassData((path) => workRuns.observeScheduledDocument(seatKey, path, round.kind === "consistency"));
      if (!data) throw new Error("no-manifest");
      const fromService = new Set<string>();
      if (watched.ownDocumentsOnly) {
        for (const source of data.sources) {
          if (!source.path.endsWith(".md")) continue;
          workRuns.observeScheduledDocument(seatKey, source.path, false);
          try {
            const text = await readTauriVaultText(rootPath, source.path);
            if (text && (await isFromService(text))) fromService.add(source.path);
          } catch {
            /* Unreadable here means "not proven to come from a service"; the check still judges it. */
          }
        }
      }
      const library = round.kind === "consistency"
        ? await askRoundLibrary(manifestOfPass, revisionPast, locale, {
            scope: { paths: watched.paths, ownDocumentsOnly: watched.ownDocumentsOnly ?? false, fromService: [...fromService] },
            hashes: data.hashes,
          })
        : null;
      const check = library?.check ?? null;
      let written: string[] = [];
      let refused: string[] = [];
      let called: string[] = [];
      let answer: string | null = null;
      let undone: RoundUndone[] = [];
      let leftAsIs: string[] = [];
      let failed = false;
      let turnError: string | null = null;
      let agentTurns: 0 | 1 = 0;
      let note: RoundPassEntry["note"];
      /** Service round: the documents this pass was sent to refresh — what `checked` counts there. */
      let refreshed = 0;
      let recheck: RecheckPassResult | null = null;
      const turn = async (brief: string): Promise<Awaited<ReturnType<typeof talkTurn>> & { undone: RoundUndone[]; leftAsIs: string[]; agentTurns: 0 | 1 }> => {
        const unasked = { failed: true, error: null, written: [], refused: [], called: [], answer: null, reply: null, sourceReads: [], undone: [], leftAsIs: [], agentTurns: 0 as const };
        if (claim.stopped || !allowedNow(round)) {
          claim.stopped = true;
          return unasked;
        }
        const claimed = await claimRun(store, round, passId, new Date());
        if (claimed === "taken") throw new RunTaken();
        if (claimed === "unsaved") throw new Error(`${SCHEDULE_FILE} was not saved, so no agent was asked`);
        claim.spent = true;
        if (claim.stopped) return unasked;
        const read = readOrMissing(vault, (path) => readTauriVaultText(rootPath, path));
        const landings = createLandings(data.pages, read);
        landingsRef.current = landings;
        activeRef.current = { round, claim, data, landings };
        mark("agent");
        const result = agentStarts === "on-a-press" ? await talkTurn(round, brief, aborted, (path) => {
          const at = `${path}\0${newId()}`;
          data.pages.commit(path, "");
          landings.expect(at, path);
          landings.settled(at, "completed");
        }) : await agentTurn(brief, aborted);
        activeRef.current = null;
        await landings.done();
        landingsRef.current = null;
        const settled = await settlePassPages({
          pages: data.pages,
          read,
          keep: (path, text) => keepCopy(vault, `.ontology-atlas/undone/${start.id}/${path}`, text).then(() => `.ontology-atlas/undone/${start.id}/${path}`),
          restore: (path, text, over) => replaceWikiFile(vault, path, text, over),
          remove: (path, over) => deleteWikiFile(vault, path, over),
        });
        created = data.pages.touched().filter((page) => page.start === null).map((page) => page.path);
        return { ...result, ...settled, agentTurns: 1 };
      };

      if (library && check) {
        const redraft = round.onStale !== "mark" && check.staleSources.length > 0;
        if (redraft && !(agentReady && runtimeId)) note = "no-agent";
        if (redraft && agentReady && runtimeId) {
          const brief = buildCompileBrief({
            sources: library.sources,
            existingPages: library.pages,
            locale,
            execution: "acp",
            writerId: `agent:${runtimeId}`,
            vaultRoot: rootPath,
            hashes: data.hashes,
            now: new Date(),
          });
          ({ failed, error: turnError, written, refused, called, answer, undone, leftAsIs, agentTurns } = await turn(brief));
        }
      } else if (round.kind === "service") {
        if (!agentReady || !runtimeId) {
          failed = true;
          note = "no-agent";
        } else {
          const knownSources: string[] = [];
          for (const source of data.sources) {
            if (!source.path.endsWith(".md")) continue;
            workRuns.observeScheduledDocument(seatKey, source.path, false);
            try {
              const text = await readTauriVaultText(rootPath, source.path);
              if (text && (await isFromService(text))) {
                knownSources.push(source.path);
                workRuns.observeScheduledDocument(seatKey, source.path, true);
              }
            } catch {
              /* Not readable: not a document this round refreshes. */
            }
          }
          refreshed = knownSources.length;
          const refreshing = await askRoundLibrary(manifestOfPass, revisionPast, locale, { scope: null, hashes: data.hashes, sources: knownSources });
          const brief = buildServiceRoundBrief({
            places: services,
            vaultRoot: rootPath,
            knownSources,
            vaultPaths: watched.paths,
            limit: round.limit,
            compileBrief: buildCompileBrief({
              sources: refreshing.sources,
              existingPages: refreshing.pages,
              locale,
              execution: "acp",
              writerId: `agent:${runtimeId}`,
              vaultRoot: rootPath,
              hashes: data.hashes,
              now: new Date(),
            }),
            now: new Date(),
          });
          ({ failed, error: turnError, written, refused, called, answer, undone, leftAsIs, agentTurns } = await turn(brief));
        }
      } else if (round.kind === "recheck") {
        const docs = manifestOfPass()?.docs;
        if (!docs) throw new Error("no-manifest");
        recheck = await runRecheckPass({
          ports: {
            gitState: () => gitRecheckState(rootPath),
            staleCandidates: () => readStaleCandidates(() => heldFolderOf(manifestOfPass())?.identity ?? null, revisionPast),
            uncommitted: async (vaultPaths, codePaths, source) => {
              const answer = await gitUncommittedPaths(rootPath, vaultPaths, codePaths, source);
              // A path Git was not asked about counts as changed, so its concept is skipped.
              return answer ? [...answer.changed, ...answer.unchecked] : null;
            },
            readDocument: async (path) => {
              workRuns.observeScheduledDocument(seatKey, path, true);
              // Unread, the concept is skipped this run and stays a candidate for the next.
              return readTauriVaultText(rootPath, path).catch((error: unknown) => {
                reportWebviewError("unhandledrejection", error);
                return null;
              });
            },
            diffs: (requests, maxLines) => gitRecheckDiffs(rootPath, requests, maxLines),
            agentTurn: async (brief) => {
              const result = await turn(brief);
              return { ...result, stopped: claim.stopped };
            },
            commit: (input) => gitRecheckCommit({ vaultPath: rootPath, ...input }),
          },
          roundId: round.id,
          limit: round.limit ?? DEFAULT_RECHECK_LIMIT,
          trigger,
          passId,
          vaultRoot: rootPath,
          locale,
          agentReady: Boolean(agentReady && runtimeId),
          previous,
          raised: new Set(docs.filter((doc) => doc.frontmatter.review_state === "human_decides").map((doc) => doc.slug)),
        });
      } else {
        /*
         * Ontology round: one read-only refinement review. The brief forbids every write tool,
         * so the turn's product is the answer it comes back with, not a file.
         */
        if (!agentReady || !runtimeId) {
          failed = true;
          note = "no-agent";
        } else {
          const brief = buildOntologyRoundBrief({ vaultRoot: rootPath, locale, focus: round.query });
          ({ failed, error: turnError, written, refused, called, answer, undone, leftAsIs, agentTurns } = await turn(brief));
        }
      }
      entry = recheck ? buildRecheckPassEntry({ start, endedAt: new Date(), result: recheck }) : buildFinishedPassEntry({
        round,
        start,
        endedAt: new Date(),
        check,
        changedSources: library && check ? changedSourcesOf(check.staleSources, library.sources) : undefined,
        refreshed,
        failed,
        error: turnError,
        written,
        refused,
        called,
        agentTurns,
        answer,
        undone,
        leftAsIs,
        stoppedByPerson: claim.stopped,
        note,
      });
    } catch (error) {
      isTaken = error instanceof RunTaken;
      entry = buildFailedPassEntry({ start, endedAt: new Date(), error, stoppedByPerson: claim.stopped || isTaken });
    } finally {
      activeRef.current = null;
      landingsRef.current = null;
      abortRef.current = null;
      if (seatRef.current === seat) seatRef.current = null;
    }
    const record = async () => {
      if (isTaken) return;
      const staysDue = claim.folderLeft && entry.note === "stopped" && !claim.spent;
      // The line first: closed between the two, the mark left behind is of a run the history already tells.
      const logged = await ledger.append(entry).then(() => true, () => false);
      const files = staysDue ? [] : await moveOn(round, passId, new Date(entry.endedAt));
      if (!logged) files.push(LEDGER_FILE);
      const logLine = buildWrittenPagesLogLine(round, entry, created);
      if (handle && logLine && !(await appendWikiLog(handle, logLine).then(() => true, () => false))) files.push(WIKI_LOG_FILE);
      if (isOpenFolder()) setUnrecorded((current) => {
        if (files.length === 0 && !current.has(round.id)) return current;
        const changed = new Map(current);
        if (files.length > 0) changed.set(round.id, { endedAt: entry.endedAt, outcome: entry.outcome, files });
        else changed.delete(round.id);
        return changed;
      });
    };
    try {
      // What `record` could not write it names as unrecorded; anything else it throws reaches the app
      // log, and the screen still reads what was written.
      await record().catch((error: unknown) => reportWebviewError("unhandledrejection", error));
      await refresh();
    } finally {
      underWayRef.current.delete(passId);
      releaseTurn();
      const ended = Date.parse(entry.endedAt);
      if (entry.note === "stopped") workRuns.finishScheduled(seatKey, { stopped: true }, ended);
      else if (entry.outcome !== "asleep") {
        workRuns.finishScheduled(seatKey, {
          stopped: false,
          result: { outcome: entry.outcome, checked: entry.checked, stale: entry.stale.length, written: entry.written.length, summary: entry.summary },
        }, ended);
      }
    }
  }, [agentReady, agentStarts, agentTurn, allowedNow, claimTurn, handle, isOpenFolder, ledger, locale, manifestRef, moveOn, readPassData, refresh, releaseTurn, revisionPast, rootPath, runtimeId, store, talkTurn]);

  /** An id both files use names the map check, the one of the two that can do nothing but read. */
  const findSchedule = useCallback(
    (id: string): ScheduleRecord | undefined =>
      mapChecksRef.current.find((entry) => entry.id === id) ?? stateRef.current?.rounds.find((entry) => entry.id === id),
    [],
  );

  const runSchedule = useCallback(async (schedule: ScheduleRecord, trigger: MapCheckRun["trigger"]) => {
    if (schedule.kind === "mapCheck") return runMapCheckSchedule(schedule, trigger);
    if (!settlingRef.current) return runPass(schedule, trigger);
    await settlingRef.current;
    const settled = isOpenFolder() ? findSchedule(schedule.id) : undefined;
    if (!settled || settled.kind === "mapCheck" || (trigger !== "manual" && !isRoundDue(settled, new Date()))) return;
    await runPass(settled, trigger);
  }, [findSchedule, isOpenFolder, runMapCheckSchedule, runPass]);

  const tick = useCallback(async () => {
    if (!store || !ledger || !isOpenFolder()) return;
    const now = new Date();
    const schedules: ScheduleRecord[] = [...(stateRef.current?.rounds ?? []), ...mapChecksRef.current].filter(startsByTheClock);
    const withRoom = new Set<string>();
    for (const schedule of schedules) {
      if (runningRef.current || answerHolds() || schedule.kind !== "mapCheck" || !isRoundDue(schedule, now) || !allowedNow(schedule)) continue;
      // Unanswered, the check waits for the next tick, as one without room does.
      const mayStart = await mapCheckMayStart({ overdue: isLongOverdue(schedule, now) }).catch((error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        return false;
      });
      if (mayStart) withRoom.add(schedule.id);
    }
    if (!isOpenFolder()) return;
    const running = runningRef.current !== null || answerHolds();
    const heldFrom = running ? null : answerHeldFromRef.current;
    if (!running) answerHeldFromRef.current = null;
    const plan = planTick({
      rounds: schedules,
      now,
      lastTickAt: lastTickRef.current,
      running,
      hasRoom: (check) => withRoom.has(check.id),
      allowedHere: allowedNow,
      // Before the sign-in check has answered, a run would record that no agent was ready and lose its day.
      ready: (round) => !(agentChecking && mayAskAgent(round)) && (round.kind === "ontology" || round.kind === "mapCheck" || manifestRef.current !== null),
    });
    lastTickRef.current = now;
    if (!running) showWaiting(plan.waiting.map((schedule) => schedule.id));
    if (plan.asleep) {
      await ledger.append({
        id: newId(),
        startedAt: plan.asleep.from.toISOString(),
        endedAt: plan.asleep.to.toISOString(),
        outcome: "asleep",
        checked: 0,
        stale: [],
        written: [],
        refused: [],
        called: [],
        agentTurns: 0,
        summary: "",
        trigger: "clock",
      }).catch((error: unknown) => reportWebviewError("unhandledrejection", error));
      await refresh();
    }
    for (const planned of plan.due) {
      if (runningRef.current || !isOpenFolder() || answerHolds()) break;
      const round = findSchedule(planned.id);
      if (!round || !isRoundDue(round, new Date()) || !allowedNow(round)) continue;
      await runSchedule(round, triggerFor(round, heldFrom ?? now));
    }
  }, [agentChecking, allowedNow, answerHolds, findSchedule, isOpenFolder, ledger, manifestRef, refresh, runSchedule, showWaiting, startsByTheClock, store]);

  useEffect(() => {
    tickRef.current = tick;
  }, [tick]);

  useEffect(() => {
    if (!store) {
      lastTickRef.current = null;
      return;
    }
    const first = pollAgain(() => void tickRef.current(), 2_000);
    const timer = setInterval(() => void tickRef.current(), TICK_MS);
    return () => {
      first();
      clearInterval(timer);
    };
  }, [store]);

  // Before the paint, so that a run is never told as over before the next one's time is.
  useLayoutEffect(() => {
    if (rootPath) awaitsFolderRef.current = false;
    // No folder is open: none has schedules here, unless the one this page returns to has yet to open.
    const isRead = rootPath ? state !== null : restoreAttempted && !awaitsFolderRef.current;
    const times = [...(state?.rounds ?? []), ...mapChecks]
      .filter((round) => round.enabled && startsByTheClock(round) && allowedNow(round))
      .map((round) => Date.parse(round.nextDueAt))
      .filter(Number.isFinite);
    knowForClosedWindow({ schedules: isRead ? { isRunning: running !== null, nextAt: times.length > 0 ? Math.min(...times) : null } : null });
  }, [allowedNow, mapChecks, rootPath, running, startsByTheClock, state, restoreAttempted]);
  useEffect(() => () => knowForClosedWindow({ schedules: null }), []);

  // A run held by an answer starts as the answer ends, not at the next minute.
  useEffect(() => {
    if (!store || !rootPath) return;
    let answering = answerTurns.underWay(rootPath);
    return answerTurns.subscribe(() => {
      const was = answering;
      answering = answerTurns.underWay(rootPath);
      if (was && !answering) void tickRef.current();
    });
  }, [rootPath, store]);

  useEffect(() => {
    if (!store || typeof document === "undefined") return;
    const onVisibility = () => {
      const at = new Date().toISOString();
      if (document.visibilityState === "hidden") {
        void store.markAway(at).then(() => refresh());
      } else {
        void store.markBack(at).then(() => refresh()).then(() => tickRef.current());
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [refresh, store]);

  const save = useCallback(async (round: ScheduleRecord) => {
    const file = fileOfKind(round.kind);
    if (!file) return { ok: false, startedNow: false };
    const result = await file.store.upsert(round);
    if (result.status === "saved") recordApproval("round", rootPath, round.id, roundFingerprint(round));
    await refresh();
    const startedNow = result.status === "saved" && round.kind === "consistency" && round.enabled && isOpenFolder() && !runningRef.current;
    if (startedNow) void runPass(round, "saved");
    return { ok: result.status === "saved", startedNow };
  }, [fileOfKind, isOpenFolder, refresh, rootPath, runPass]);

  const remove = useCallback(async (id: string) => {
    const file = fileOfKind(findSchedule(id)?.kind ?? "ontology");
    if (!file) return false;
    stopPassFor(id);
    file.held.delete(id);
    const result = await file.store.remove(id);
    if (result.status === "saved") forgetApproval("round", rootPath, id);
    await refresh();
    return result.status === "saved";
  }, [fileOfKind, findSchedule, refresh, rootPath, stopPassFor]);

  const update = useCallback(async (next: ScheduleRecord) => {
    const before = findSchedule(next.id);
    const from = before && fileOfKind(before.kind);
    const to = fileOfKind(next.kind);
    if (!from || !to) return false;
    const prior = readMachineApprovals().allowed("round", rootPath, next.id);
    if (roundFingerprint(before) !== roundFingerprint(next)) stopPassFor(next.id);
    recordApproval("round", rootPath, next.id, roundFingerprint(next));
    from.held.delete(next.id);
    const saved = from.path === to.path ? await changeInPlace(to.store, next) : await moveBetweenFiles(from.store, to.store, next);
    if (!saved && prior) recordApproval("round", rootPath, next.id, prior);
    else if (!saved) forgetApproval("round", rootPath, next.id);
    await refresh();
    return saved;
  }, [fileOfKind, findSchedule, refresh, rootPath, stopPassFor]);

  const setEnabled = useCallback(async (id: string, enabled: boolean) => {
    const shown = findSchedule(id);
    const file = fileOfKind(shown?.kind ?? "ontology");
    if (!file) return false;
    if (!enabled) stopPassFor(id);
    else file.held.delete(id);
    if (enabled && shown) recordApproval("round", rootPath, id, roundFingerprint(shown));
    const now = new Date();
    const change: Partial<RoundRecord> = { enabled };
    if (enabled && shown && !(Date.parse(shown.nextDueAt) > now.getTime())) {
      change.nextDueAt = nextDueAt(shown.cadence, now).toISOString();
    }
    const result = await file.store.patch(id, change);
    await refresh();
    return result.status === "saved";
  }, [fileOfKind, findSchedule, refresh, rootPath, stopPassFor]);

  // Once, as the folder opens: a recheck Atlas quit in the middle of committing is put back, then every run it quit gets its line.
  useEffect(() => {
    if (!rootPath || !ledger || !store) return;
    const putBack = async () => {
      const recovered = await gitRecheckRecover(rootPath).catch((error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        return null;
      });
      if (!recovered || recovered.restored.length === 0 || !recovered.roundId) return;
      const round = isOpenFolder() ? stateRef.current?.rounds.find((item) => item.id === recovered.roundId) : undefined;
      await ledger.append(buildInterruptedRecheckEntry({
        id: recovered.passId,
        roundId: recovered.roundId,
        roundName: round?.name,
        at: new Date(),
        restored: recovered.restored.length,
      })).catch((error: unknown) => reportWebviewError("unhandledrejection", error));
      await refresh();
    };
    const settling = putBack()
      .then(() => recordCutShort(store, ledger, underWayRef.current))
      .then((count) => (count > 0 ? refresh() : undefined))
      .catch((error: unknown) => reportWebviewError("unhandledrejection", error))
      .finally(() => {
        if (settlingRef.current === settling) settlingRef.current = null;
      });
    settlingRef.current = settling;
  }, [isOpenFolder, ledger, refresh, rootPath, store]);

  const undoRecheck = useCallback(async (runId: string, paths?: readonly string[]): Promise<RecheckUndoOutcome | null> => {
    if (!rootPath || !ledger || runningRef.current) return null;
    const passes = passesRef.current ?? NO_ENTRIES;
    const run = passes.find((entry) => entry.id === runId);
    const runCommit = run?.recheck?.commit;
    if (!run || !runCommit) return null;
    const done = recheckUndonePaths(passes, runId);
    const wanted = paths ? new Set(paths) : null;
    const chosen = run.recheck!.concepts.filter((concept) =>
      concept.outcome === "accurate" && !done.has(concept.path) && (!wanted || wanted.has(concept.path)));
    if (chosen.length === 0) return { outcome: "nothing", undone: [], skipped: [], detail: null };
    const undone = chosen.map((concept) => concept.path);
    const result = await ownWrite({ markSelfWrite, unmarkSelfWrite }, undone, () => gitRecheckUndo({
      vaultPath: rootPath,
      runCommit,
      paths: undone,
      message: recheckUndoMessage(chosen.map((concept) => concept.slug)),
    }), (answer) => answer?.undone).catch((error: unknown) => ({ outcome: "refused" as const, commit: null, undone: [], skipped: [], detail: error instanceof Error ? error.message : String(error), hold: null }));
    if (!result) return null;
    let unrecorded = false;
    if (result.outcome === "undone" && result.undone.length > 0) {
      unrecorded = await ledger.append(buildRecheckUndoEntry({ id: newId(), run, at: new Date(), commit: result.commit, undone: result.undone }))
        .then(() => false, () => true);
      await refresh();
    }
    return { outcome: result.outcome, undone: result.undone, skipped: result.skipped, detail: result.detail, hold: result.hold, ...(unrecorded ? { unrecorded } : {}) };
  }, [ledger, markSelfWrite, refresh, rootPath, unmarkSelfWrite]);

  const runNow = useCallback((id: string) => {
    const round = findSchedule(id);
    if (!round || runningRef.current) return;
    void runSchedule(round, "manual");
  }, [findSchedule, runSchedule]);

  // The clock looks at once, so an overdue round runs now rather than at the next minute.
  const allow = useCallback((id: string) => {
    const round = findSchedule(id);
    if (!round) return false;
    const allowed = recordApproval("round", rootPath, id, roundFingerprint(round));
    if (allowed) void tickRef.current();
    return allowed;
  }, [findSchedule, rootPath]);

  const rounds = state?.rounds ?? EMPTY_ROUNDS;
  const approvals = useMachineApprovals();
  const { notAllowedHere, changedSinceAllowed } = useMemo(
    () => unallowedRoundIds([...rounds, ...mapChecks], approvals, rootPath),
    [approvals, mapChecks, rootPath, rounds],
  );

  const shownStoreStatus: RoundsStoreStatus = store && storeStatus === "no-vault" ? "loading" : storeStatus;

  const agentLabel = runtime?.label ?? null;

  const readFinished = useCallback(
    (): ReturnType<MapCheckRunnerValue["readFinished"]> => finishedCheck?.read() ?? Promise.resolve({ status: "none" }),
    [finishedCheck],
  );
  const shownMapCheckStatus: RoundsStoreStatus = mapCheckStore && mapCheckStatus === "no-vault" ? "loading" : mapCheckStatus;
  const mapCheck = useMemo((): MapCheckRunnerValue => {
    const finished = [...mapCheckRuns, ...[...mapCheckUnrecorded.values()].map((held) => held.run)]
      .filter((run) => run.end === "checked")
      .sort((a, b) => Date.parse(a.endedAt) - Date.parse(b.endedAt));
    return {
      storeStatus: shownMapCheckStatus,
      schedules: mapChecks,
      runs: mapCheckRuns,
      waiting,
      unrecorded: mapCheckUnrecorded,
      finishedId: finished.at(-1)?.id ?? null,
      readFinished,
    };
  }, [mapCheckRuns, mapCheckUnrecorded, mapChecks, readFinished, shownMapCheckStatus, waiting]);

  // The provider sits above every route, so a new object here re-renders every screen that reads it.
  return useMemo(() => ({
    storeStatus: shownStoreStatus,
    state,
    rounds,
    ledger: history,
    running,
    agent,
    agentStarts,
    agentLabel,
    inRepository,
    revision,
    notAllowedHere,
    changedSinceAllowed,
    unrecorded,
    allow,
    save,
    update,
    remove,
    setEnabled,
    runNow,
    undoRecheck,
    refresh,
    mapCheck,
  }), [
    agent, agentStarts, agentLabel, allow, changedSinceAllowed, history, inRepository, mapCheck, notAllowedHere, refresh, remove, revision,
    rounds, runNow, running, save, setEnabled, shownStoreStatus, state, undoRecheck, unrecorded, update,
  ]);
}

async function changeInPlace(store: RoundStore<ScheduleRecord>, next: ScheduleRecord): Promise<boolean> {
  const result = await store.patch(next.id, {
    name: next.name,
    kind: next.kind,
    cadence: next.cadence,
    places: next.places,
    onStale: next.onStale,
    query: next.query,
    connectorId: next.connectorId,
    connectorName: next.connectorName,
    limit: next.limit,
    nextDueAt: next.nextDueAt,
  }).then((written) => written.status === "saved", () => false);
  return result;
}

/** An edit that turns a map check into another kind, or back. A refused removal takes the new record out again. */
async function moveBetweenFiles(from: RoundStore<ScheduleRecord>, to: RoundStore<ScheduleRecord>, next: ScheduleRecord): Promise<boolean> {
  if ((await to.upsert(next)).status !== "saved") return false;
  if ((await from.remove(next.id)).status === "saved") return true;
  await to.remove(next.id);
  return false;
}
