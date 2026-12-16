import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "use-intl";

import { buildLibraryModel, type VaultDoc, type VaultSourceFile } from "@/entities/docs-vault";
import {
  DEFAULT_RECHECK_LIMIT,
  type RoundLedger,
  type RoundPassEntry,
  type RoundRecord,
  type RoundState,
  type RoundStore,
  type RoundUndone,
  createVaultFileRoundStore,
  createVaultRoundLedger,
  isOntologyRoundKind,
  isRoundDue,
  nextDueAt,
  recheckUndonePaths,
  roundFingerprint,
  roundPlaceLabels,
  roundPlaces,
  servicePlaces,
  vaultPlace,
} from "@/entities/library-round";
import { useAgentServer, useLocalVault } from "@/entities/vault-session";
import { isOrganizationFolder } from "@/shared/lib/vault-folder/vault-shape";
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
import { appendWikiLog, buildCompileBrief, completedAcpReadEvent, deleteWikiFile, judgePageWrite, wikiNodeIndexOfDocs, writeWikiFile } from "@/features/library";
import {
  TICK_MS,
  afterPass,
  buildServiceRoundBrief,
  buildOntologyRoundBrief,
  citedSourcePaths,
  createLandings,
  createPassPages,
  judgeRoundScope,
  planTick,
  readOrMissing,
  runConsistencyPass,
  scanPassFolders,
  settlePassPages,
  triggerFor,
  type PassPages,
  type ScopeRequest,
} from "@/features/library-rounds";
import type { RecheckUndoOutcome, RoundUnrecorded, RoundsRunnerValue, RoundsStoreStatus } from "@/features/library-rounds";
import { useVaultConnectors } from "@/features/mcp-connectors";
import { workRuns } from "@/features/work-run";
import { isWikiFurnitureSlug } from "@/shared/lib/library/wiki-page-schema";
import { forgetApproval, readMachineApprovals, recordApproval, useMachineApprovals } from "@/shared/lib/connectors/machine-approvals";
import {
  listTauriVaultLinks,
  readTauriVaultText,
} from "@/shared/lib/vault-folder/native-vault/tauri-vault-files";
import { nativeVaultFileHashes } from "@/shared/lib/vault-folder/native-vault/tauri-vault-fingerprint";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { parseFrontmatter } from "@/shared/lib/vault-document/parse-frontmatter";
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

import { summarizeAgentTurn } from "./agent-turn-summary";
import { runHeadlessTurn } from "./headless-turn";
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
import { buildFailedPassEntry, buildFinishedPassEntry, buildRevisedPagesLogLine, type PassEntryStart } from "./round-pass-entry";
import { useGuardedAcpRuntime } from "./use-guarded-acp-runtime";

/**
 * Mounted once app-wide through `LibraryRoundsProvider`. Every minute it asks `planTick` what to do
 * and runs due rounds one at a time with a headless session. `judgeRoundScope` decides what a pass
 * may do. A round runs only once this Mac allowed its exact definition (`roundFingerprint`).
 */

interface PassData {
  sources: readonly VaultSourceFile[];
  docs: readonly VaultDoc[];
  /** The concepts a page's `describes:` may name, built once per pass. */
  concepts: ReturnType<typeof wikiNodeIndexOfDocs>;
  hashes: Map<string, string>;
  pageTexts: Map<string, string>;
  pages: PassPages;
  knownSources: Set<string>;
}

const EMPTY_ROUNDS: RoundRecord[] = [];
const NO_UNRECORDED: ReadonlyMap<string, RoundUnrecorded> = new Map();
const SCHEDULE_FILE = ".ontology-atlas/rounds.json";
const LEDGER_FILE = ".ontology-atlas/rounds-ledger.jsonl";

const emptyPassData = (): PassData => ({
  sources: [],
  docs: [],
  concepts: wikiNodeIndexOfDocs([]),
  hashes: new Map<string, string>(),
  pageTexts: new Map<string, string>(),
  pages: createPassPages([]),
  knownSources: new Set<string>(),
});

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}

export function useRoundsRunner(): RoundsRunnerValue {
  const vault = useLocalVault("agentConfigStatus", "handle", "manifest", "status");
  const locale = useLocale();
  const handle = selectOpenVaultHandle(vault.status, vault.handle);
  const rootPath = handle ? getTauriVaultRootPath(handle) ?? null : null;
  const store: RoundStore | null = useMemo(() => (handle && rootPath ? createVaultFileRoundStore(handle) : null), [handle, rootPath]);
  const ledger: RoundLedger | null = useMemo(() => (handle && rootPath ? createVaultRoundLedger(handle) : null), [handle, rootPath]);

  const [storeStatus, setStoreStatus] = useState<RoundsStoreStatus>("no-vault");
  const [state, setState] = useState<RoundState | null>(null);
  const [entries, setEntries] = useState<RoundPassEntry[]>([]);
  const entriesRef = useLatestRef(entries);
  const [running, setRunning] = useState<RoundsRunnerValue['running']>(null);
  const [revision, setRevision] = useState(0);
  const [inRepository, setInRepository] = useState<boolean | null>(null);

  const stateRef = useRef<RoundState | null>(null);
  const runningRef = useRef<RoundsRunnerValue['running']>(null);
  const lastTickRef = useRef<Date | null>(null);
  const heldDueRef = useRef(new Map<string, string>());
  const [unrecorded, setUnrecorded] = useState<ReadonlyMap<string, RoundUnrecorded>>(NO_UNRECORDED);
  const manifestRef = useLatestRef(vault.manifest);
  const codexRegisteredCommand = vault.agentConfigStatus?.codexRegisteredCommand ?? null;
  const codexConfigValid = vault.agentConfigStatus?.codexConfigValid === true;

  const refresh = useCallback(async () => {
    await Promise.resolve();
    if (!store || !ledger) {
      setStoreStatus("no-vault");
      setState(null);
      stateRef.current = null;
      setEntries([]);
      return;
    }
    const [read, lines, git] = await Promise.all([
      store.read(),
      ledger.read().catch(() => [] as RoundPassEntry[]),
      rootPath ? gitRecheckState(rootPath).catch(() => null) : Promise.resolve(null),
    ]);
    setInRepository(git ? git.repository : null);
    const now = new Date();
    const rounds = await reconcileRoundDueTimes(read.state.rounds, heldDueRef.current, store, now);
    const current: RoundState = { ...read.state, rounds };
    setStoreStatus(read.status);
    setState(current);
    stateRef.current = current;
    setEntries(lines);
    setRevision((value) => value + 1);
  }, [ledger, rootPath, store]);

  useEffect(() => {
    void (async () => {
      await refresh();
    })();
  }, [refresh]);

  const agentServer = useAgentServer();
  const connectors = useVaultConnectors(handle);
  const runtime = useGuardedAcpRuntime(rootPath);
  const runtimeId = runtime?.id ?? null;
  // Read per render: a memo keyed on the manifest keeps a switched-away folder alive (`vault-switch-release`).
  const organizationFolder = isOrganizationFolder(vault.manifest?.docs ?? []);
  const mcpServers = useMemo(() => {
    const registration =
      vaultSelfReadSlot(runtimeId) === "codex-config"
        ? {
            command: codexRegisteredCommand,
            validForCurrentVault: codexConfigValid,
          }
        : null;
    return [
      ...vaultMcpServers(agentServer.launch, rootPath, registration, { ownsWriteGate: runtimeOwnsWriteGate(runtimeId), organizationFolder }),
      ...connectorAcpServers(connectors.connectors, runtimeId, connectors.allowedHere),
    ];
  }, [agentServer.launch, connectors.allowedHere, connectors.connectors, organizationFolder, rootPath, runtimeId, codexConfigValid, codexRegisteredCommand]);

  // Read live, not from a render's snapshot, so a stale closure cannot run an unallowed round.
  const allowedNow = useCallback(
    (round: RoundRecord) => readMachineApprovals().approves("round", rootPath, round.id, roundFingerprint(round)),
    [rootPath],
  );

  const agentReady = Boolean(runtimeId && rootPath && agentServer.launch);

  const activeRef = useRef<{ round: RoundRecord; data: PassData; landings: ReturnType<typeof createLandings> } | null>(null);
  const completionRef = useRef<((completion: AcpTurnCompletion) => void) | null>(null);
  const landingsRef = useRef<ReturnType<typeof createLandings> | null>(null);

  const autoDecide = useCallback((request: ScopeRequest & { title?: string | null; toolCallId?: string | null }) => {
    const active = activeRef.current;
    if (!active || !rootPath) return { reject: "no-round" };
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
      judgeWrite: (request) => {
        const page = judgePageWrite({
          request,
          vaultRoot: rootPath,
          currentText: (slug) => active.data.pages.current(`${slug}.md`),
          knownSources: active.data.knownSources,
          nodes: active.data.concepts,
        });
        return page && !active.data.pages.conflict(page.path) ? page : null;
      },
      node: (relative) => active.data.pages.node(relative),
      unsafe: (relative) => active.data.pages.unsafe(relative),
    });
    if (verdict.decision !== "allow") return { reject: verdict.reason };
    if (verdict.wrote?.text != null) {
      active.data.pages.commit(verdict.wrote.path, verdict.wrote.text);
      active.landings.expect(request.toolCallId, verdict.wrote.path);
    } else if (verdict.wrote) active.data.knownSources.add(verdict.wrote.path);
    return verdict.note;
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

  const abortRef = useRef<{ roundId: string; stop: () => void } | null>(null);

  const stopPassFor = useCallback((roundId: string) => {
    const abort = abortRef.current;
    if (!abort || abort.roundId !== roundId) return false;
    abort.stop();
    return true;
  }, []);

  const agentTurn = useCallback(async (
    brief: string,
    aborted: Promise<void>,
  ): Promise<{ failed: boolean } & ReturnType<typeof summarizeAgentTurn>> => {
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
    return { failed, ...summarizeAgentTurn(completion?.events ?? []) };
  }, []);

  const readPassData = useCallback(async (observePage: (path: string) => void): Promise<PassData | null> => {
    const manifest = manifestRef.current;
    if (!manifest || !rootPath || !handle) return null;
    const docs = manifest.docs;
    const sources = manifest.sources ?? [];
    const hashes = (await nativeVaultFileHashes(rootPath, citedSourcePaths(docs))) ?? new Map<string, string>();
    const scan = await scanPassFolders(handle, (directory) => listTauriVaultLinks(rootPath, directory));
    const nodes = docs.filter((doc) => typeof doc.frontmatter.kind === "string").map((doc) => doc.path);
    const pageTexts = new Map<string, string>();
    for (const page of scan.pages) {
      if (page.text === null) continue;
      const slug = page.path.slice(0, -3);
      pageTexts.set(slug, page.text);
      if (!isWikiFurnitureSlug(slug)) observePage(page.path);
    }
    return { sources, docs, concepts: wikiNodeIndexOfDocs(docs), hashes, pageTexts, pages: createPassPages({ ...scan, complete: true, nodes }), knownSources: new Set(sources.map((source) => source.path)) };
  }, [handle, manifestRef, rootPath]);

  const runPass = useCallback(async (round: RoundRecord, trigger: RoundPassEntry["trigger"]) => {
    if (!store || !ledger || !rootPath || !handle || runningRef.current) return;
    if (!allowedNow(round)) return;
    const vault = handle;
    const startedAt = new Date();
    const passId = newId();
    const seatKey = workRuns.beginScheduled({
      id: passId,
      roundId: round.id,
      name: round.name,
      lane: isOntologyRoundKind(round.kind) ? "ontology" : "documents",
      folder: workRuns.read().folder,
      startedAt: startedAt.getTime(),
    });
    // Each kind counts what its ledger line calls checked; an ontology review, the files its agent read.
    const seat = { key: seatKey, counts: round.kind === "ontology", settled: [] as string[] };
    seatRef.current = seat;
    const mark = (phase: NonNullable<RoundsRunnerValue['running']>['phase']) => {
      const next: NonNullable<RoundsRunnerValue['running']> = { roundId: round.id, roundName: round.name, startedAt: startedAt.toISOString(), phase };
      runningRef.current = next;
      setRunning(next);
      workRuns.observeScheduledStep(seatKey, phase);
    };
    mark("checking");
    let stoppedByPerson = false;
    const aborted = new Promise<void>((resolve) => {
      const stop = () => {
        stoppedByPerson = true;
        resolve();
      };
      abortRef.current = { roundId: round.id, stop };
      workRuns.setScheduledStop(seatKey, stop);
    });
    const places = roundPlaces(round);
    const watched = vaultPlace(places);
    const services = servicePlaces(places);
    const start: PassEntryStart = { v: 1, id: passId, roundId: round.id, roundName: round.name, kind: round.kind, startedAt: startedAt.toISOString(), places: roundPlaceLabels(places), trigger };
    let entry: RoundPassEntry;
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
            if (text && typeof parseFrontmatter(text).frontmatter.source_url === "string") fromService.add(source.path);
          } catch {
            /* Unreadable here means "not proven to come from a service"; the check still judges it. */
          }
        }
      }
      const check =
        round.kind === "consistency"
          ? runConsistencyPass({ ...data, paths: watched.paths, ownDocumentsOnly: watched.ownDocumentsOnly, fromService })
          : null;
      const model = isOntologyRoundKind(round.kind)
        ? null
        : buildLibraryModel({ sources: data.sources, docs: data.docs, hashes: data.hashes });
      let written: string[] = [];
      let refused: string[] = [];
      let called: string[] = [];
      let answer: string | null = null;
      let undone: RoundUndone[] = [];
      let leftAsIs: string[] = [];
      let failed = false;
      let agentTurns: 0 | 1 = 0;
      let note: RoundPassEntry["note"];
      /** Service round: the documents this pass was sent to refresh — what `checked` counts there. */
      let refreshed = 0;
      let recheck: RecheckPassResult | null = null;
      const turn = async (brief: string): Promise<Awaited<ReturnType<typeof agentTurn>> & { undone: RoundUndone[]; leftAsIs: string[]; agentTurns: 0 | 1 }> => {
        if (stoppedByPerson || !allowedNow(round)) {
          stoppedByPerson = true;
          return { failed: true, written: [], refused: [], called: [], answer: null, reply: null, sourceReads: [], undone: [], leftAsIs: [], agentTurns: 0 };
        }
        const read = readOrMissing(vault, (path) => readTauriVaultText(rootPath, path));
        const landings = createLandings(data.pages, read);
        landingsRef.current = landings;
        activeRef.current = { round, data, landings };
        mark("agent");
        const result = await agentTurn(brief, aborted);
        activeRef.current = null;
        await landings.done();
        landingsRef.current = null;
        const settled = await settlePassPages({
          pages: data.pages,
          read,
          keep: (path, text) => writeWikiFile(vault, `.ontology-atlas/undone/${start.id}/${path}`, text).then(() => `.ontology-atlas/undone/${start.id}/${path}`),
          restore: (path, text) => writeWikiFile(vault, path, text),
          remove: (path) => deleteWikiFile(vault, path),
        });
        return { ...result, ...settled, agentTurns: 1 };
      };

      if (round.kind === "consistency" && check) {
        const redraft = round.onStale !== "mark" && check.staleSources.length > 0;
        if (redraft && !(agentReady && runtimeId)) note = "no-agent";
        if (redraft && agentReady && runtimeId) {
          const brief = buildCompileBrief({
            sources: model!.sources.filter((row) => check.staleSources.includes(row.path)),
            existingPages: model!.wikiPages,
            locale,
            execution: "acp",
            writerId: `agent:${runtimeId}`,
            vaultRoot: rootPath,
            hashes: data.hashes,
            now: new Date(),
          });
          ({ failed, written, refused, called, answer, undone, leftAsIs, agentTurns } = await turn(brief));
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
              if (text && typeof parseFrontmatter(text).frontmatter.source_url === "string") {
                knownSources.push(source.path);
                workRuns.observeScheduledDocument(seatKey, source.path, true);
              }
            } catch {
              /* Not readable: not a document this round refreshes. */
            }
          }
          refreshed = knownSources.length;
          const roundSources = new Set(knownSources);
          const brief = buildServiceRoundBrief({
            places: services,
            vaultRoot: rootPath,
            knownSources,
            vaultPaths: watched.paths,
            limit: round.limit,
            compileBrief: buildCompileBrief({
              sources: model!.sources.filter((row) => roundSources.has(row.path)),
              existingPages: model!.wikiPages,
              locale,
              execution: "acp",
              writerId: `agent:${runtimeId}`,
              vaultRoot: rootPath,
              hashes: data.hashes,
              now: new Date(),
            }),
            now: new Date(),
          });
          ({ failed, written, refused, called, answer, undone, leftAsIs, agentTurns } = await turn(brief));
        }
      } else if (round.kind === "recheck") {
        const docs = manifestRef.current?.docs;
        if (!docs) throw new Error("no-manifest");
        recheck = await runRecheckPass({
          ports: {
            gitState: () => gitRecheckState(rootPath),
            staleCandidates: () => readStaleCandidates(rootPath, docs),
            uncommitted: async (vaultPaths, repoPaths) => {
              const answer = await gitUncommittedPaths(rootPath, vaultPaths, repoPaths);
              // A path Git was not asked about counts as changed, so its concept is skipped.
              return answer ? [...answer.changed, ...answer.unchecked] : null;
            },
            readDocument: async (path) => {
              workRuns.observeScheduledDocument(seatKey, path, true);
              return readTauriVaultText(rootPath, path).catch(() => null);
            },
            diffs: (requests, maxLines) => gitRecheckDiffs(rootPath, requests, maxLines),
            agentTurn: async (brief) => {
              const result = await turn(brief);
              return { ...result, stopped: stoppedByPerson };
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
          previous: entriesRef.current,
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
          ({ failed, written, refused, called, answer, undone, leftAsIs, agentTurns } = await turn(brief));
        }
      }
      entry = recheck ? buildRecheckPassEntry({ start, endedAt: new Date(), result: recheck }) : buildFinishedPassEntry({
        round,
        start,
        endedAt: new Date(),
        check,
        refreshed,
        failed,
        written,
        refused,
        called,
        agentTurns,
        answer,
        undone,
        leftAsIs,
        stoppedByPerson,
        note,
      });
    } catch (error) {
      entry = buildFailedPassEntry({ start, endedAt: new Date(), error, stoppedByPerson });
    } finally {
      activeRef.current = null;
      landingsRef.current = null;
      abortRef.current = null;
      if (seatRef.current === seat) seatRef.current = null;
    }
    const record = async () => {
      const endedAt = new Date(entry.endedAt);
      let next = afterPass(round, endedAt);
      const advanced = await store
        .patch(round.id, (current) => {
          next = afterPass(current, endedAt);
          return { lastPassAt: next.lastPassAt, nextDueAt: next.nextDueAt };
        })
        .catch(() => null);
      const files: string[] = [];
      if (advanced?.status === "saved") heldDueRef.current.delete(round.id);
      else {
        heldDueRef.current.set(round.id, next.nextDueAt);
        files.push(SCHEDULE_FILE);
      }
      const logged = await ledger.append(entry).then(() => true, () => false);
      if (!logged) files.push(LEDGER_FILE);
      setUnrecorded((current) => {
        if (files.length === 0 && !current.has(round.id)) return current;
        const changed = new Map(current);
        if (files.length > 0) changed.set(round.id, { endedAt: entry.endedAt, outcome: entry.outcome, files });
        else changed.delete(round.id);
        return changed;
      });
      const logLine = buildRevisedPagesLogLine(round, entry);
      if (handle && logLine) await appendWikiLog(handle, logLine).catch(() => undefined);
    };
    try {
      await record().catch(() => undefined);
      await refresh();
    } finally {
      runningRef.current = null;
      setRunning(null);
      const ended = Date.parse(entry.endedAt);
      if (entry.note === "stopped") workRuns.finishScheduled(seatKey, { stopped: true }, ended);
      else if (entry.outcome !== "asleep") {
        workRuns.finishScheduled(seatKey, {
          stopped: false,
          result: { outcome: entry.outcome, checked: entry.checked, stale: entry.stale.length, written: entry.written.length, summary: entry.summary },
        }, ended);
      }
    }
  }, [agentReady, agentTurn, allowedNow, entriesRef, handle, ledger, locale, manifestRef, readPassData, refresh, rootPath, runtimeId, store]);

  const tick = useCallback(async () => {
    if (!store || !ledger) return;
    const now = new Date();
    const plan = planTick({
      rounds: stateRef.current?.rounds ?? [],
      now,
      lastTickAt: lastTickRef.current,
      running: runningRef.current !== null,
      allowedHere: allowedNow,
      ready: (round) => round.kind === "ontology" || manifestRef.current !== null,
    });
    lastTickRef.current = now;
    if (plan.asleep) {
      await ledger.append({
        v: 1,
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
      }).catch(() => undefined);
      await refresh();
    }
    for (const planned of plan.due) {
      if (runningRef.current) break;
      const round = stateRef.current?.rounds.find((entry) => entry.id === planned.id);
      if (!round || !isRoundDue(round, new Date()) || !allowedNow(round)) continue;
      await runPass(round, triggerFor(round, now));
    }
  }, [allowedNow, ledger, manifestRef, refresh, runPass, store]);

  const tickRef = useRef(tick);
  useEffect(() => {
    tickRef.current = tick;
  }, [tick]);

  useEffect(() => {
    if (!store) {
      lastTickRef.current = null;
      return;
    }
    const first = setTimeout(() => void tickRef.current(), 2_000);
    const timer = setInterval(() => void tickRef.current(), TICK_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [store]);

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

  const save = useCallback(async (round: RoundRecord) => {
    if (!store) return { ok: false, startedNow: false };
    const result = await store.upsert(round);
    if (result.status === "saved") recordApproval("round", rootPath, round.id, roundFingerprint(round));
    await refresh();
    const startedNow = result.status === "saved" && round.kind === "consistency" && round.enabled && !runningRef.current;
    if (startedNow) void runPass(round, "manual");
    return { ok: result.status === "saved", startedNow };
  }, [refresh, rootPath, runPass, store]);

  const remove = useCallback(async (id: string) => {
    if (!store) return false;
    stopPassFor(id);
    heldDueRef.current.delete(id);
    const result = await store.remove(id);
    if (result.status === "saved") forgetApproval("round", rootPath, id);
    await refresh();
    return result.status === "saved";
  }, [refresh, rootPath, stopPassFor, store]);

  const update = useCallback(async (next: RoundRecord) => {
    if (!store) return false;
    const before = stateRef.current?.rounds.find((entry) => entry.id === next.id);
    if (!before) return false;
    const prior = readMachineApprovals().allowed("round", rootPath, next.id);
    if (roundFingerprint(before) !== roundFingerprint(next)) stopPassFor(next.id);
    recordApproval("round", rootPath, next.id, roundFingerprint(next));
    heldDueRef.current.delete(next.id);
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
    }).catch(() => null);
    const saved = result?.status === "saved";
    if (!saved && prior) recordApproval("round", rootPath, next.id, prior);
    else if (!saved) forgetApproval("round", rootPath, next.id);
    await refresh();
    return saved;
  }, [refresh, rootPath, stopPassFor, store]);

  const setEnabled = useCallback(async (id: string, enabled: boolean) => {
    if (!store) return false;
    if (!enabled) stopPassFor(id);
    else heldDueRef.current.delete(id);
    const shown = stateRef.current?.rounds.find((entry) => entry.id === id);
    if (enabled && shown) recordApproval("round", rootPath, id, roundFingerprint(shown));
    const now = new Date();
    const change: Partial<RoundRecord> = { enabled };
    if (enabled && shown && !(Date.parse(shown.nextDueAt) > now.getTime())) {
      change.nextDueAt = nextDueAt(shown.cadence, now).toISOString();
    }
    const result = await store.patch(id, change);
    await refresh();
    return result.status === "saved";
  }, [refresh, rootPath, stopPassFor, store]);

  // A run Atlas quit in the middle of committing is put back once, when its folder opens.
  useEffect(() => {
    if (!rootPath || !ledger) return;
    void (async () => {
      const recovered = await gitRecheckRecover(rootPath).catch(() => null);
      if (!recovered || recovered.restored.length === 0 || !recovered.roundId) return;
      const round = stateRef.current?.rounds.find((item) => item.id === recovered.roundId);
      await ledger.append(buildInterruptedRecheckEntry({
        id: newId(),
        roundId: recovered.roundId,
        roundName: round?.name,
        at: new Date(),
        restored: recovered.restored.length,
      })).catch(() => undefined);
      await refresh();
    })();
  }, [ledger, refresh, rootPath]);

  const undoRecheck = useCallback(async (runId: string, paths?: readonly string[]): Promise<RecheckUndoOutcome | null> => {
    if (!rootPath || !ledger || runningRef.current) return null;
    const run = entriesRef.current.find((entry) => entry.id === runId);
    const runCommit = run?.recheck?.commit;
    if (!run || !runCommit) return null;
    const done = recheckUndonePaths(entriesRef.current, runId);
    const wanted = paths ? new Set(paths) : null;
    const chosen = run.recheck!.concepts.filter((concept) =>
      concept.outcome === "accurate" && !done.has(concept.path) && (!wanted || wanted.has(concept.path)));
    if (chosen.length === 0) return { outcome: "nothing", undone: [], skipped: [], detail: null };
    const result = await gitRecheckUndo({
      vaultPath: rootPath,
      runCommit,
      paths: chosen.map((concept) => concept.path),
      message: recheckUndoMessage(chosen.map((concept) => concept.slug)),
    }).catch((error: unknown) => ({ outcome: "refused" as const, commit: null, undone: [], skipped: [], detail: error instanceof Error ? error.message : String(error) }));
    if (!result) return null;
    if (result.outcome === "undone" && result.undone.length > 0) {
      await ledger.append(buildRecheckUndoEntry({ id: newId(), run, at: new Date(), commit: result.commit, undone: result.undone })).catch(() => undefined);
      await refresh();
    }
    return { outcome: result.outcome, undone: result.undone, skipped: result.skipped, detail: result.detail };
  }, [entriesRef, ledger, refresh, rootPath]);

  const runNow = useCallback((id: string) => {
    const round = stateRef.current?.rounds.find((entry) => entry.id === id);
    if (!round || runningRef.current) return;
    void runPass(round, "manual");
  }, [runPass]);

  // The clock looks at once, so an overdue round runs now rather than at the next minute.
  const allow = useCallback((id: string) => {
    const round = stateRef.current?.rounds.find((entry) => entry.id === id);
    if (!round) return false;
    const allowed = recordApproval("round", rootPath, id, roundFingerprint(round));
    if (allowed) void tickRef.current();
    return allowed;
  }, [rootPath]);

  const rounds = state?.rounds ?? EMPTY_ROUNDS;
  const approvals = useMachineApprovals();
  const { notAllowedHere, changedSinceAllowed } = useMemo(() => unallowedRoundIds(rounds, approvals, rootPath), [approvals, rootPath, rounds]);
  const connectorIsOnHere = connectors.isOnHere;
  const connectorRows = useMemo(
    () => connectors.connectors.map((connector) => ({ id: connector.id, name: connector.name, enabled: connectorIsOnHere(connector) })),
    [connectorIsOnHere, connectors.connectors],
  );

  const shownStoreStatus: RoundsStoreStatus = store && storeStatus === "no-vault" ? "loading" : storeStatus;

  const agentLabel = runtime?.label ?? null;

  // The provider sits above every route, so a new object here re-renders every screen that reads it.
  return useMemo(() => ({
    storeStatus: shownStoreStatus,
    state,
    rounds,
    ledger: entries,
    running,
    agentReady,
    agentLabel,
    connectors: connectorRows,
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
  }), [
    agentLabel, agentReady, allow, changedSinceAllowed, connectorRows, entries, inRepository, notAllowedHere, refresh, remove, revision,
    rounds, runNow, running, save, setEnabled, shownStoreStatus, state, undoRecheck, unrecorded, update,
  ]);
}
