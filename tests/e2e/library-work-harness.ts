import { answerSourceText } from "./answer-source-text";
import { type CompileTurnName, installCompileTurnPlayer } from "../helpers/compile-turn-player";
import { boardAnswer } from "../helpers/work-status-answers";
import { type PlacedFiles, writeRule, writeRuleFakes } from "../helpers/write-rule-stand-in";
import { answerFlatLayouts } from "./fake-layout-command";
import { fakeOperations } from "./fake-operations";
import { serveOpenFolderFromReads } from "./fake-open-folder";
import { answerNameSearchCommands } from "./fake-name-search-commands";
import type { Page } from "@playwright/test";

import { buildCodexConfigToml } from "../../src/entities/vault-session/lib/agent-mcp-config";
import { bundledServerLaunch } from "../../src/shared/config/mcp/mcp-server-launch";
import {
  OFF_VECTOR_STATUS,
  type VectorFailure,
  type VectorFound,
  type VectorProbe,
  type VectorStatus,
} from "../../src/shared/lib/vault-folder/vault-vectors/tauri-vault-vectors";
import { seedFirstRunSeen } from "./first-run-seed";
import { pickedFolderOpens } from "./picked-folder-opens";

const VAULT_ROOT = "/Users/probe/Ontology Atlas/launch";
export const LIBRARY_WORK_MCP_BINARY = "/Applications/Ontology Atlas.app/Contents/MacOS/ontology-atlas-mcp";
export const LIBRARY_WORK_CODEX_CONFIG = buildCodexConfigToml(
  ".",
  bundledServerLaunch(LIBRARY_WORK_MCP_BINARY),
);

const RUNTIME = {
  id: "claude-code", label: "Claude Agent", description: "", website: null, license: null,
  verified: true, icon: null, brandInk: null, launchKind: "npx", state: "ready",
  cliPath: "/opt/homebrew/bin/claude", adapterPath: null,
  adapterPackage: "@agentclientprotocol/claude-agent-acp", isolated: true,
};

export type LibraryWorkRuntimeId = "claude-acp" | "codex-acp";

const ACP_RUNTIMES: Record<LibraryWorkRuntimeId, typeof RUNTIME> = {
  "claude-acp": {
    ...RUNTIME,
    id: "claude-acp",
    label: "Claude Agent",
    cliPath: "/opt/homebrew/bin/claude",
    adapterPackage: "@agentclientprotocol/claude-agent-acp@0.75.1",
  },
  "codex-acp": {
    ...RUNTIME,
    id: "codex-acp",
    label: "Codex",
    cliPath: "/opt/homebrew/bin/codex",
    adapterPackage: "@agentclientprotocol/codex-acp@1.10.0",
  },
};

const VAULT_FILES: Record<string, string> = {
  "project.md": "---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n",
  "sources/architecture.docx": "Architecture evidence\n",
  "sources/design-system.pdf": "Design system evidence\n",
  "sources/features.html": "<html><body>Features evidence</body></html>\n",
  "sources/release-dates.csv": "date,release\n2026-09-08,Launch\n",
};

const ARCHITECTURE_PAGE = "---\ntitle: Architecture evidence\ncreated_by: agent:claude-code\ncompiled_at: 2026-09-08T00:00:00.000Z\nsources:\n  - sources/architecture.docx\nsource_hash:\n  sources/architecture.docx: 0000000000000000000000000000000000000000000000000000000000000000\nstatus: draft\nsummary: Architecture evidence.\n---\n\n## Summary\n\nArchitecture evidence captured by the ACP harness.\n\n## Facts\n\n- The architecture source is available. [[src:sources/architecture.docx#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n";

const vectorStatus = (fields: Partial<VectorStatus>): VectorStatus => ({ ...OFF_VECTOR_STATUS, ...fields });
const MODEL_DOWNLOAD_BYTES = 2_288_243_938;

/**
 * Search by meaning's statuses in the order a first setup shows them, as the app sends them in
 * `vault-vectors-status` events. Data only: a spec emits them with `emitVectorStatus`.
 */
export const LIBRARY_VECTOR_SCRIPT = {
  notSetUp: vectorStatus({ phase: "notSetUp" }),
  waitingTurn: vectorStatus({ phase: "waitingTurn", filesTotal: 2000 }),
  downloading: vectorStatus({ phase: "modelDownloading", model: { doneBytes: 734_003_200, totalBytes: MODEL_DOWNLOAD_BYTES, checking: false } }),
  downloaded: vectorStatus({ phase: "modelDownloading", model: { doneBytes: MODEL_DOWNLOAD_BYTES, totalBytes: MODEL_DOWNLOAD_BYTES, checking: false } }),
  converting: vectorStatus({ phase: "modelConverting" }),
  preparing: vectorStatus({ phase: "preparing", filesDone: 312, filesTotal: 2000, passagesDone: 1480, passagesTotal: 9800, currentPath: "wiki/architecture.md", vectorsBytes: 2_072_000 }),
  preparingMeasured: vectorStatus({ phase: "preparing", filesDone: 1240, filesTotal: 2000, passagesDone: 6020, passagesTotal: 9800, currentPath: "sources/field-notes/2026-04.md", passagesPerSecond: 11.9, vectorsBytes: 8_428_000 }),
  stopped: vectorStatus({ phase: "stopped", filesDone: 1240, filesTotal: 2000, passagesDone: 6020, passagesTotal: 9800, vectorsBytes: 8_428_000 }),
  ready: vectorStatus({ phase: "ready", filesDone: 2000, filesTotal: 2000, passagesDone: 9800, passagesTotal: 9800, vectorsBytes: 13_720_000 }),
  // An update counts the changed files alone.
  updating: vectorStatus({ phase: "preparing", updating: true, filesDone: 6, filesTotal: 9, passagesDone: 30, passagesTotal: 45, currentPath: "wiki/architecture.md", vectorsBytes: 13_720_000 }),
  updatingMany: vectorStatus({ phase: "preparing", updating: true, filesDone: 4, filesTotal: 12, passagesDone: 20, passagesTotal: 60, currentPath: "sources/field-notes/2026-04-warehouse-returns-review.md", vectorsBytes: 13_720_000 }),
  off: vectorStatus({ phase: "off" }),
} as const satisfies Record<string, VectorStatus>;

/** Failures before any passage was kept are `failed`; after some were, the app says `stopped`. */
const failedBeforeWork = (failure: VectorFailure, failureDetail: string): VectorStatus =>
  vectorStatus({ phase: "failed", failure, failureDetail });
const failedAfterWork = (failure: VectorFailure, failureDetail: string): VectorStatus =>
  ({ ...LIBRARY_VECTOR_SCRIPT.stopped, failure, failureDetail });

/** One status per failure, each with the coded detail the app sends with it. */
export const LIBRARY_VECTOR_FAILURES: Record<VectorFailure, VectorStatus> = {
  download: { ...failedBeforeWork("download", "embed-request-failed"), model: { doneBytes: 734_003_200, totalBytes: MODEL_DOWNLOAD_BYTES, checking: false } },
  modelCheck: failedBeforeWork("modelCheck", "embed-download-hash-mismatch"),
  needsDirect: failedBeforeWork("needsDirect", "embed-download-no-direct-connection"),
  diskShort: failedBeforeWork("diskShort", "embed-model-disk-space"),
  modelGone: { ...LIBRARY_VECTOR_SCRIPT.ready, phase: "failed", failure: "modelGone", failureDetail: "embed-model-not-ready" },
  runnerDown: failedAfterWork("runnerDown", "embed-request-failed"),
  modelMissing: failedBeforeWork("modelMissing", "embed-model-missing"),
  modelFailed: failedAfterWork("modelFailed", "worker-exited"),
  write: failedAfterWork("write", "vectors-store-failed"),
  auditBlocked: failedBeforeWork("auditBlocked", "embed-audit-blocked"),
  auditEndFailed: failedBeforeWork("auditEndFailed", "embed-audit-end-failed"),
  unreadable: failedBeforeWork("unreadable", "vectors-walk-failed"),
};

/** `modelFailed` before any passage was kept (the model could not load) and after (its worker ended). */
export const LIBRARY_VECTOR_MODEL_FAILED = {
  load: failedBeforeWork("modelFailed", "load"),
  workerExited: failedAfterWork("modelFailed", "worker-exited"),
} as const satisfies Record<string, VectorStatus>;

/** What the setup dialog reads: the model not yet on this computer, Ollama offering bge-m3. */
export const LIBRARY_VECTOR_PROBE: VectorProbe = {
  files: 2000,
  builtin: {
    onDisk: false,
    modelBytes: 0,
    downloadBytes: MODEL_DOWNLOAD_BYTES,
    keptBytes: 1_150_553_036,
    neededFreeBytes: 2_312_000_000,
    freeBytes: 182_000_000_000,
    memoryBytes: 1_800_000_000,
    accelerated: true,
    modelDir: "/Users/person/Library/Application Support/dev.jinan.ontology-atlas/models/bge-m3",
  },
  runner: { state: "reachable", address: "http://localhost:11434", models: ["bge-m3:latest"] },
};

/** A search by meaning over a folder still preparing: one hit dropped because its file changed. */
export const LIBRARY_VECTOR_FOUND: VectorFound = {
  state: "ok",
  failure: null,
  hits: [
    { path: "wiki/architecture.md", lineStart: 12, lineEnd: 16, heading: "Facts", score: 0.82 },
    { path: "project.md", lineStart: 7, lineEnd: 8, heading: "Launch", score: 0.61 },
  ],
  staleDropped: 1,
  filesReady: 1240,
  filesTotal: 2000,
  busy: true,
};

export interface LibraryVectorsScript {
  probe?: VectorProbe;
  /**
   * What status and prepare answer until a spec emits another status. Stop answers it as
   * `stopped` and delete as `notSetUp`, as the app does from the moment either is pressed.
   */
  status?: VectorStatus;
  /** What `vault_vectors_search` answers for a question `foundByQuestion` does not name. */
  found?: VectorFound;
  /** Scripted answers by the exact question asked. */
  foundByQuestion?: Record<string, VectorFound>;
  /** How long a search by meaning takes to answer, so a recording sees the list wait for it. */
  searchDelayMs?: number;
  /** Commands that refuse, as the app does for a folder not granted or while it closes. */
  refuse?: readonly string[];
  /** How long the probe takes to answer, so a spec can see the dialog before it does. */
  probeDelayMs?: number;
  /**
   * Whether the built-in model is ready. By default it is when the probe says so or the status has
   * prepared files. As in the app, a prepare without `download` on a missing model answers `modelGone`.
   */
  modelReady?: boolean;
}

type JsonRecord = Record<string, unknown>;
type JsonRpcId = number | string;
type EventCallback = (event: { event: string; payload: unknown }) => void;

interface HarnessWindow extends Window {
  isTauri?: boolean;
  __TAURI_INTERNALS__?: {
    transformCallback(callback: EventCallback): number;
    invoke(command: string, args?: JsonRecord): Promise<unknown>;
  };
  __TAURI_EVENT_PLUGIN_INTERNALS__: {
    unregisterListener(event: string, id: number): void;
  };
  __atlasLibraryWorkHarness?: {
    emitRead(): void;
    moveMode(modeId: string): void;
    /** One `usage_update` with the fields an adapter sends: `used`, `size`, `cost`, `_meta`. */
    usage(fields: Record<string, unknown>): void;
    emitWait(): void;
    emitWrite(): void;
    finish(): void;
    answer(text: string): void;
    refuse(why: string): void;
    stream(chunks: string[], perSecond: number, endTurn: boolean): void;
    streamed(): LibraryWorkStreamProgress;
    think(text: string): void;
    mutateSource(path: string, text: string): void;
    writeFiles(files: Record<string, string | null>): void;
    tool(call: LibraryWorkToolCall): void;
    toldWork(message: Record<string, unknown>): void;
    ask(call: LibraryWorkToolCall): void;
    emitVectorStatus(status: VectorStatus): void;
    streamVectorStatus(base: VectorStatus, count: number, perSecond: number): void;
    vectorStream(): LibraryVectorStreamProgress;
    setVectorFound(found: VectorFound): void;
    snapshot(): LibraryWorkHarnessSnapshot;
  };
}

export interface LibraryWorkStreamProgress {
  emitted: number;
  total: number;
}

export type LibraryWorkScenario = "successful-write" | "failed-unknown-target";

/** One `tool_call` row as the adapter reports it, such as an Atlas read the agent made in its turn. */
export interface LibraryWorkToolCall {
  toolCallId: string;
  title: string;
  kind: string;
  status: "pending" | "in_progress" | "completed" | "failed";
  rawInput: Record<string, unknown>;
  /** What the tool answered, once it has. */
  rawOutput?: unknown;
}

export interface LibraryVectorStreamProgress {
  emitted: number;
  total: number;
}

export interface LibraryWorkHarnessSnapshot {
  files: Record<string, string>;
  writes: Array<{ relativePath: string; content: string; mtime: number }>;
  calls: Array<{ method: string; params?: unknown }>;
  /** The files Rust read for the open folder, in order; the page asked for none of them. */
  rustReads: string[];
  events: Array<{ event: string; payload: unknown }>;
  scenario: LibraryWorkScenario;
}

export interface LibraryWorkHarness {
  snapshot(page: Page): Promise<LibraryWorkHarnessSnapshot>;
  read(page: Page): Promise<void>;
  moveMode(page: Page, modeId: string): Promise<void>;
  wait(page: Page): Promise<void>;
  write(page: Page): Promise<void>;
  finish(page: Page): Promise<void>;
  answer(page: Page, text: string): Promise<void>;
  /** Ends the open turn with the adapter's error `why`, as a request the program gives up on does. */
  refuse(page: Page, why: string): Promise<void>;
  /**
   * One `agent_message_chunk` task per chunk on a wall-clock schedule, as the bridge delivers them;
   * a page that falls behind gets the backlog at once. The turn stays open unless `endTurn`.
   */
  stream(page: Page, chunks: readonly string[], options: { perSecond: number; endTurn?: boolean }): Promise<void>;
  streamed(page: Page): Promise<LibraryWorkStreamProgress>;
  /** Emit one chunk of the agent's thinking, which the transcript folds into its work trace. */
  think(page: Page, text: string): Promise<void>;
  mutateSource(page: Page, path: string, text: string): Promise<void>;
  /** Writes every file, then sends one `vault-changed`, as the watcher reports an agent's batch of writes. */
  /** Writes the files; one given as null is deleted. */
  writeFiles(page: Page, files: Record<string, string | null>): Promise<void>;
  /** Reports one tool call in the open turn, or a later status of one it already reported. */
  tool(page: Page, call: LibraryWorkToolCall): Promise<void>;
  /** Claude's agent speaks of its own work, as `tests/fixtures/acp-agent-own-turn.ts` recorded it. */
  toldWork(page: Page, message: Record<string, unknown>): Promise<void>;
  /** Asks the person to allow a tool call of the open turn, as the adapter does before it runs one; any number, one after another. */
  ask(page: Page, call: LibraryWorkToolCall): Promise<void>;
  /** Sends one `vault-vectors-status` event for the vault; later status commands answer it too. */
  emitVectorStatus(page: Page, status: VectorStatus): Promise<void>;
  /** What every later `vault_vectors_search` answers, whatever the question. */
  setVectorFound(page: Page, found: VectorFound): Promise<void>;
  /**
   * `count` preparing statuses on a wall-clock schedule, each one file further than the last from
   * `base`, as the app sends them for hours. Unlike `emitVectorStatus` none is kept in the
   * snapshot's events, so a long stream measures the page and not the stub.
   */
  streamVectorStatus(page: Page, base: VectorStatus, options: { count: number; perSecond: number }): Promise<void>;
  vectorStream(page: Page): Promise<LibraryVectorStreamProgress>;
}

/**
 * A protocol-level installed-app bridge. It drives ACP lines and actual Tauri command shapes,
 * never a product-only event or Library state. Each work phase is explicit so a headed capture
 * can hold a genuine read or permission wait without a fabricated timer.
 */
export async function installLibraryWorkHarness(
  page: Page,
  options: {
    scenario?: LibraryWorkScenario;
    files?: Record<string, string>;
    permissionFile?: string;
    permissionText?: string;
    permissionInput?: Record<string, unknown>;
    writeMode?: 'ask' | 'auto';
    filePermission?: boolean;
    /**
     * Stamps a write with the time it is made, as the disk does: that is how the page tells its own
     * agent's write from an outside one. Without it every write reads as made outside.
     */
    writesNow?: boolean;
    /**
     * Settings → Agents → Ask before every write. On unless a spec says otherwise: these specs
     * drive the permission card, which an in-vault Markdown write skips once undo is ready.
     */
    askBeforeEveryWrite?: boolean;
    /** Where Rust places a file the agent asks for; outside the folder unless a spec says otherwise. */
    placed?: PlacedFiles;
    runtimeId?: LibraryWorkRuntimeId;
    /**
     * Detect every one of these runtimes instead of the one `runtimeId` names. Two or more turn
     * the footer's runtime name into a picker, which is the only way to render that picker beside
     * the mode picker — the pair whose overlap no single-runtime fixture could reach.
     */
    runtimeIds?: readonly LibraryWorkRuntimeId[];
    /** The modes `session/new` offers, and the one it reports as current. */
    modes?: ReadonlyArray<{ id: string; name: string }>;
    currentModeId?: string;
    /** A local model is set up and no agent; Compile plays the app's recorded turn over its folder. */
    localTurn?: CompileTurnName;
    /** Vendors whose key the keychain reports as stored; none unless a spec says so. */
    storedKeys?: ReadonlyArray<"anthropic" | "openai" | "gemini">;
    /**
     * Make `acp_start` refuse, with this exact message.
     *
     * The panel reads a failing start through `readAcpTrouble`, so the message decides which
     * trouble card is drawn: `spawn npx ENOENT` is the `launch` kind, the one that offers no
     * retry. Without this there was no way to render any of the seven error cards at all.
     */
    startError?: string;
    /** What the app answers of a command the agent left running; given, each agent also has a pid, as in the app. */
    leftRunning?: boolean | (() => boolean);
    permissionKind?: 'wiki' | 'ontology-patch';
    /** The ask is this shell command, run in the vault, instead of a write. */
    permissionCommand?: string;
    /** `false` leaves out the folder the command runs in, as Claude Code does. */
    permissionNamesFolder?: boolean;
    /**
     * Past conversations `session/list` answers with; their folder is filled in by the harness. One
     * with `told`, what it heard before the app started, is told again by `session/load` and answers
     * as an agent does: with its modes, and to `session/set_mode` once its history is on screen.
     */
    pastSessions?: ReadonlyArray<{ sessionId: string; title?: string; updatedAt?: string; told?: ReadonlyArray<Record<string, unknown>> }>;
    /**
     * Each `session/new` opens a conversation of its own id, titled by its first request as the
     * planted agent's choice of title, and `session/list` names them newest first.
     */
    listsConversations?: boolean;
    /** Commands the adapter announces mid-session, which is what the `/` menu reads. */
    slashCommands?: ReadonlyArray<{ name: string; description?: string }>;
    /** Search by meaning's answers; without it the folder is not set up and the model is not here. */
    vectors?: LibraryVectorsScript;
  } = {},
): Promise<LibraryWorkHarness> {
  const scenario = options.scenario ?? "successful-write";
  const runtime = options.runtimeId ? ACP_RUNTIMES[options.runtimeId] : RUNTIME;
  const runtimes = options.runtimeIds?.length ? options.runtimeIds.map((id) => ACP_RUNTIMES[id]) : [runtime];
  // Codex lists the mode Atlas sets it to; one that is not listed does not count as asking.
  const modes = options.modes ?? [{ id: "default", name: "Default" }, ...(runtimes.some((row) => row.id === "codex-acp") ? [{ id: "read-only", name: "Read only" }] : [])];
  const currentModeId = options.currentModeId ?? modes[0]?.id ?? "default";
  await page.addInitScript(
    ({ initialFiles, initialScenario, vaultRoot, runtimes, modes, currentModeId, architecturePage, permissionFile, permissionText, permissionInput, permissionKind, permissionCommand, permissionNamesFolder, writeMode, filePermission, writesNow, askBeforeEveryWrite, mcpBinary, localTurn, storedKeys, pastSessions, listsConversations, slashCommands, startError, tellsLeftRunning, vectors }) => {
      const fixtureWindow = window as unknown as HarnessWindow;
      const record = (value: unknown): JsonRecord | null => typeof value === "object" && value !== null && !Array.isArray(value)
        ? value as JsonRecord
        : null;
      const jsonRpcId = (value: unknown): JsonRpcId | null => typeof value === "number" || typeof value === "string"
        ? value
        : null;
      window.localStorage.setItem("library.wikiWriteMode", writeMode);
      window.localStorage.setItem("atlas.agents.askBeforeEveryWrite", askBeforeEveryWrite ? "on" : "off");
      if (localTurn) window.localStorage.setItem("ontology-atlas:local-endpoint", JSON.stringify({ baseUrl: "http://127.0.0.1:11434/v1", model: "fixture-local" }));
      const files: Record<string, string> = { ...initialFiles };
      const mtimes: Record<string, number> = {};
      const directories = new Set([".", ".ontology-atlas", "sources", "wiki"]);
      const callbacks = new Map<number, EventCallback>();
      const listeners = new Map<string, Set<number>>();
      const calls: Array<{ method: string; params?: unknown }> = [];
      const rustReads: string[] = [];
      const events: Array<{ event: string; payload: unknown }> = [];
      const writes: Array<{ relativePath: string; content: string; mtime: number }> = [];
      let callbackId = 1;
      const bridgeSessionId = "library-acp-session";
      let sessionId = bridgeSessionId;
      // The native bridge names each adapter it starts afresh (`acp-{seq}-{pid}`): a stale start's stop must reach only its own.
      let bridgeStarts = 0;
      const conversations: Array<{ sessionId: string; title?: string; updatedAt: string }> = [];
      let nextMtime = 1_727_000_000_000;
      let promptId: number | string | null = null;
      let permissionId: number | string | null = null;
      let phase: "idle" | "read" | "waiting" | "approved" | "rejected" | "written" | "finished" = "idle";
      let currentVectorStatus = vectors.status;
      let vectorStreamProgress = { emitted: 0, total: 0 };
      let currentFound: VectorFound | null = null;
      let currentProbe = vectors.probe;
      let modelReady = vectors.modelReady;
      for (const path of Object.keys(files)) mtimes[path] = nextMtime;

      const emit = (event: string, payload: unknown) => {
        events.push({ event, payload });
        for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ event, payload });
      };
      let acpChannel: { id: number } | null = null;
      let acpChannelIndex = 0;
      const acp = (line: Record<string, unknown>) => {
        const message = { kind: "message", line: JSON.stringify(line) };
        events.push({ event: "acp:message", payload: message });
        const deliver = acpChannel ? (callbacks.get(acpChannel.id) as unknown as ((raw: { message: unknown; index: number }) => void) | undefined) : undefined;
        deliver?.({ message, index: acpChannelIndex++ });
      };
      const result = (id: JsonRpcId, value: unknown) => acp({ jsonrpc: "2.0", id, result: value });
      /** What each conversation heard, its prompts included: an agent tells it again before it answers `session/load`. */
      const told: Array<{ sessionId: string; update: Record<string, unknown> }> = pastSessions.flatMap(
        ({ sessionId: past, told: before = [] }) => before.map((update) => ({ sessionId: past, update })),
      );
      let isToldFromBefore = false;
      const tell = (line: { sessionId: string; update: Record<string, unknown> }) => acp({ jsonrpc: "2.0", method: "session/update", params: line });
      const update = (value: Record<string, unknown>) => {
        const line = { sessionId, update: value };
        told.push(line);
        tell(line);
      };
      const relative = (value: unknown) => {
        if (typeof value !== "string") return "";
        if (value === vaultRoot) return "";
        return value.startsWith(`${vaultRoot}/`) ? value.slice(vaultRoot.length + 1) : value;
      };
      const store = (path: string, content: string) => {
        nextMtime = writesNow ? Math.max(nextMtime + 1, Date.now()) : nextMtime + 1;
        files[path] = content;
        mtimes[path] = nextMtime;
        writes.push({ relativePath: path, content, mtime: nextMtime });
      };
      const write = (path: string, content: string) => {
        store(path, content);
        emit("vault-changed", {});
      };
      const writeFiles = (batch: Record<string, string | null>) => {
        for (const [path, content] of Object.entries(batch)) {
          if (content !== null) store(path, content);
          else { delete files[path]; delete mtimes[path]; nextMtime += 1; }
        }
        emit("vault-changed", {});
      };
      const emitRead = () => {
        if (phase !== "idle") return;
        phase = "read";
        update({ sessionUpdate: "tool_call", toolCallId: "read-architecture", title: "mcp__atlas-vault__read_source", kind: "read", status: "pending", rawInput: { file_path: "sources/architecture.docx" } });
      };
      const emitWait = () => {
        if (phase !== "read") return;
        update({ sessionUpdate: "tool_call_update", toolCallId: "read-architecture", status: "completed", rawInput: { file_path: "sources/architecture.docx" }, rawOutput: { text: "Architecture evidence" } });
        phase = "waiting";
        const targetPath = initialScenario === "successful-write" ? `${vaultRoot}/${permissionFile ?? 'wiki/architecture.md'}` : `${vaultRoot}/outside/unknown.md`;
        /* `permissionText` reaches both permission kinds, so an ontology patch gets the caller's own body. */
        const rawInput = permissionKind === 'ontology-patch'
          ? permissionInput ?? {
              slug: 'capabilities/task-review',
              expected_mtime: 1_727_000_000_000,
              body: permissionText ?? '## Definition\n\nReview the selected proposal.\n\n## Includes\n\n- Only the exact current request and selected item are under review.\n\n## Excludes\n\n- Allow once does not accept meaning.\n',
            }
          : { file_path: targetPath, content: permissionText ?? architecturePage };
        const title = permissionKind === 'ontology-patch'
          ? 'mcp__atlas-vault__patch_concept'
          : filePermission ? `Write ${targetPath}` : 'mcp__atlas-vault__write_wiki_file';
        /*
         * ⚠️ **The correlated tool name follows `permissionKind`.** It was hardcoded to the wiki
         * tool while the title said `patch_concept`, and `toPermissionRequest` derives the tool
         * name from this correlation rather than the title — so a test asking for an ontology
         * patch handed the card a `write_wiki_file` request and the card classified it through the
         * generic branch. The mode existed and drove the wrong thing, which is worse than not
         * existing: every assertion written against it passed for the wrong reason.
         */
        if (permissionCommand) {
          const shellCall = { toolCallId: "write-architecture", title: permissionCommand, kind: "execute", rawInput: { command: permissionCommand, ...(permissionNamesFolder ? { cwd: vaultRoot } : {}) } };
          update({ sessionUpdate: "tool_call", status: "pending", ...shellCall });
          permissionId = 902;
          acp({ jsonrpc: "2.0", id: permissionId, method: "session/request_permission", params: { sessionId, options: [{ kind: "reject_once", optionId: "reject", name: "Reject" }, { kind: "allow_once", optionId: "allow", name: "Allow once" }], toolCall: shellCall } });
          return;
        }
        const mcpTool = permissionKind === 'ontology-patch' ? 'patch_concept' : 'write_wiki_file';
        update({ sessionUpdate: "tool_call", toolCallId: "write-architecture", title, kind: "edit", status: "pending", _meta: { is_mcp_tool_call: !filePermission }, rawInput: filePermission ? rawInput : { server: "atlas-vault", tool: mcpTool, arguments: rawInput } });
        permissionId = 902;
        acp({ jsonrpc: "2.0", id: permissionId, method: "session/request_permission", params: { sessionId, _meta: { is_mcp_tool_approval: !filePermission }, options: [{ kind: "reject_once", optionId: "reject", name: "Reject" }, { kind: "allow_once", optionId: "allow", name: "Allow once" }], toolCall: { toolCallId: "write-architecture", title, kind: "edit", rawInput } } });
      };
      const emitWrite = () => {
        if (phase !== "approved" || initialScenario !== "successful-write") return;
        write("wiki/architecture.md", architecturePage);
        phase = "written";
        update({ sessionUpdate: "tool_call_update", toolCallId: "write-architecture", status: "completed", rawOutput: { ok: true } });
      };
      const finish = () => {
        if (phase === "finished" || promptId === null) return;
        if (phase !== "written") {
          update({ sessionUpdate: "tool_call_update", toolCallId: "write-architecture", status: "failed", rawOutput: { error: "write rejected or not observed" } });
        }
        phase = "finished";
        update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Work finished." } });
        result(promptId, { stopReason: initialScenario === "successful-write" && Object.keys(files).includes("wiki/architecture.md") ? "end_turn" : "tool_rejected" });
        promptId = null;
      };
      let asked = 0;
      const ask = (toolCall: LibraryWorkToolCall) => {
        update({ sessionUpdate: "tool_call", ...toolCall });
        acp({ jsonrpc: "2.0", id: 1_000 + (asked += 1), method: "session/request_permission", params: { sessionId, options: [{ kind: "reject_once", optionId: "reject", name: "Reject" }, { kind: "allow_once", optionId: "allow", name: "Allow once" }], toolCall } });
      };
      /** One chunk of the agent's thinking, which the transcript folds into its work trace. */
      const think = (text: string) => {
        if (promptId === null) return;
        update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text } });
      };
      const answer = (text: string) => {
        if (promptId === null) return;
        phase = "finished";
        update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
        result(promptId, { stopReason: "end_turn" });
        promptId = null;
      };
      const refuse = (why: string) => {
        if (promptId === null) return;
        acp({ jsonrpc: "2.0", id: promptId, error: { code: -32000, message: why } });
        phase = "finished";
        promptId = null;
      };
      let streamProgress = { emitted: 0, total: 0 };
      const stream = (chunks: string[], perSecond: number, endTurn: boolean) => {
        if (promptId === null || chunks.length === 0) return;
        const interval = 1000 / perSecond;
        const startedAt = performance.now();
        const progress = { emitted: 0, total: chunks.length };
        streamProgress = progress;
        const tick = () => {
          if (promptId === null || streamProgress !== progress) return;
          update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: chunks[progress.emitted] } });
          progress.emitted += 1;
          if (progress.emitted < chunks.length) {
            window.setTimeout(tick, Math.max(0, startedAt + progress.emitted * interval - performance.now()));
            return;
          }
          if (!endTurn) return;
          phase = "finished";
          result(promptId, { stopReason: "end_turn" });
          promptId = null;
        };
        window.setTimeout(tick, 0);
      };
      const handleClientMessage = (message: JsonRecord) => {
        const method = typeof message.method === "string" ? message.method : undefined;
        const id = jsonRpcId(message.id);
        calls.push({ method: method ?? "response", params: message });
        // History, slash commands and thinking use the shapes the client already parses.
        if (method === "initialize" && id !== null) return result(id, { protocolVersion: 1, agentCapabilities: { loadSession: pastSessions.length > 0 || listsConversations, promptCapabilities: {} } });
        if (method === "session/list" && id !== null) {
          // A row whose folder is unknown is discarded by the client, so the harness fills it in.
          return result(id, { sessions: [...[...conversations].reverse(), ...pastSessions].map((row) => ({ ...row, cwd: vaultRoot })) });
        }
        if (method === "session/load" && id !== null) {
          const loaded = record(message.params)?.sessionId;
          told.filter((line) => line.sessionId === loaded).forEach(tell);
          isToldFromBefore = pastSessions.some((past) => past.sessionId === loaded && past.told !== undefined);
          if (!isToldFromBefore) return result(id, {});
          sessionId = String(loaded);
          return result(id, { modes: { availableModes: modes, currentModeId } });
        }
        if (method === "session/new" && id !== null) {
          if (listsConversations) {
            sessionId = `${bridgeSessionId}-${conversations.length + 1}`;
            conversations.push({ sessionId, updatedAt: new Date(Date.UTC(2026, 10, 23, 10, conversations.length)).toISOString() });
          }
          const answer = result(id, { sessionId, modes: { availableModes: modes, currentModeId }, models: { availableModels: [], currentModelId: null } });
          /*
           * ⚠️ **After the client has the session, not in the same tick as the answer.** Every
           * `session/update` is dropped unless its session id matches the one the client is
           * holding, and the client only stores that id when its `session/new` promise resolves —
           * a microtask later. Sent synchronously here the command list vanished with no error,
           * and the `/` menu stayed empty while the line was provably on the wire. The real
           * adapter sends it mid-session, which is what this defer models.
           */
          if (slashCommands.length > 0) {
            setTimeout(() => update({ sessionUpdate: "available_commands_update", availableCommands: slashCommands }), 0);
          }
          return answer;
        }
        if (method === 'session/cancel') {
          if (id !== null) result(id, {});
          if (promptId !== null) { result(promptId, { stopReason: 'cancelled' }); promptId = null; phase = 'finished'; }
          return;
        }
        if (method === "session/set_mode" && id !== null && isToldFromBefore) {
          requestAnimationFrame(() => requestAnimationFrame(() => result(id, {})));
          return;
        }
        if ((method === "session/set_mode" || method === "session/set_model") && id !== null) return result(id, {});
        if (method === "session/prompt" && id !== null) {
          const conversation = conversations.find((row) => row.sessionId === sessionId);
          const firstBlock = record(Array.isArray(record(message.params)?.prompt) ? (record(message.params)?.prompt as unknown[])[0] : null);
          if (conversation && conversation.title === undefined && typeof firstBlock?.text === "string") conversation.title = firstBlock.text;
          told.push({ sessionId, update: { sessionUpdate: "user_message_chunk", content: firstBlock } });
          promptId = id;
          phase = "idle";
          return;
        }
        if (id === permissionId && phase === "waiting") {
          const response = record(message.result);
          const outcome = record(response?.outcome);
          const allowed = outcome?.optionId === "allow" && initialScenario === "successful-write";
          phase = allowed ? "approved" : "rejected";
        }
      };
      const invoke = (command: string, args: JsonRecord = {}): Promise<unknown> => {
        if (!args.readByRust) calls.push({ method: command, params: args });
        else if (typeof args.relativePath === "string" && command !== "list_vault_directory") rustReads.push(args.relativePath);
        if (command === "plugin:event|listen") { const id = Number(args.handler); const event = String(args.event); if (!callbacks.has(id)) return Promise.reject(new Error("missing event callback")); const set = listeners.get(event) ?? new Set<number>(); set.add(id); listeners.set(event, set); return Promise.resolve(id); }
        if (command === "plugin:event|unlisten") { const event = String(args.event); listeners.get(event)?.delete(Number(args.eventId)); callbacks.delete(Number(args.eventId)); return Promise.resolve(); }
        if (command === "acp_prepare_adapter") return Promise.resolve("ready");
        if (command === "read_project_source_bindings") return Promise.resolve({ status: "missing", bindings: [], gone: [] });
        if (command === "acp_detect_runtimes") return Promise.resolve(localTurn ? [] : runtimes);
        if (command === "secret_status") {
          const stored = (storedKeys as readonly string[]).includes(String(args.provider));
          return Promise.resolve({ provider: args.provider, stored, last4: stored ? "abcd" : null });
        }
        if (command === "acp_start") { if (startError) return Promise.reject(new Error(startError)); acpChannel = args.onEvent as { id: number }; acpChannelIndex = 0; bridgeStarts += 1; return Promise.resolve(!tellsLeftRunning ? `library-acp-bridge-${bridgeStarts}` : `acp-${bridgeStarts}-${4000 + bridgeStarts}`); }
        if (command === "acp_stop" || command === "start_vault_watch" || command === "ensure_vault_directory") return Promise.resolve(null);
        // The installed app's undo store: each turn's snapshot is taken, and no turn here changes a file it lists.
        if (command === "agent_undo_begin_turn") return Promise.resolve({ turnId: "1", cost: { files: 0, readFiles: 0, readBytes: 0, storedBytes: 0 }, elapsedMs: 0, storeBytes: 0 });
        if (command === "agent_undo_close_group") return Promise.resolve(0);
        if (command === "agent_undo_end_turn") return Promise.resolve(null);
        if (command === "agent_undo_tracks") return Promise.resolve((args.paths as unknown[]).map(() => true));
        if (command === "agent_undo_changes") return Promise.resolve({ conversationId: args.conversationId, groups: [], unrecorded: false, cutShort: null, changedByOthers: [], cannotTell: [] });
        if (command === "acp_send") { try { const message: unknown = JSON.parse(String(args.line ?? "")); const parsed = record(message); if (parsed) handleClientMessage(parsed); } catch {} return Promise.resolve(null); }
        if (command.startsWith("vault_vectors_") && vectors.refuse.includes(command)) return Promise.reject(new Error(`${command} refused`));
        if (command === "vault_vectors_probe") return new Promise((resolve) => window.setTimeout(() => resolve(currentProbe), vectors.probeDelayMs));
        const stopRunning = () => {
          const running = ["waitingTurn", "modelDownloading", "modelConverting", "preparing"].includes(currentVectorStatus.phase);
          // As the app does, a download cut short leaves no model, and says what it kept.
          if (currentVectorStatus.phase === "modelDownloading") {
            modelReady = false;
            currentVectorStatus = { ...currentVectorStatus, phase: "failed", failure: "modelGone", failureDetail: "embed-model-not-ready", updating: false, currentPath: null, passagesPerSecond: null };
          } else if (running) currentVectorStatus = { ...currentVectorStatus, phase: "stopped", updating: false, currentPath: null, passagesPerSecond: null, model: null };
          return Promise.resolve(currentVectorStatus);
        };
        // `calls` records `paused` as sent; a paused folder is reported stopped, as the app does.
        if (command === "vault_vectors_status") return args.paused === true ? stopRunning() : Promise.resolve(currentVectorStatus);
        if (command === "vault_vectors_prepare") {
          // Only a prepare with `download` fetches the built-in model; without it a missing model is `modelGone`.
          const source = args.source as { kind?: string } | undefined;
          if (source?.kind === "builtin" && !modelReady) {
            if (args.download === true) {
              modelReady = true;
              currentVectorStatus = { ...currentVectorStatus, phase: "modelDownloading", failure: null, failureDetail: null, updating: false, currentPath: null, passagesPerSecond: null, model: { doneBytes: 0, totalBytes: currentProbe.builtin.downloadBytes, checking: false } };
            } else {
              currentVectorStatus = { ...currentVectorStatus, phase: "failed", failure: "modelGone", failureDetail: "embed-model-not-ready", updating: false, currentPath: null, passagesPerSecond: null, model: null };
            }
          }
          return Promise.resolve(currentVectorStatus);
        }
        if (command === "vault_vectors_stop") return stopRunning();
        if (command === "vault_vectors_delete") {
          currentVectorStatus = { ...currentVectorStatus, phase: "notSetUp", failure: null, failureDetail: null, filesDone: 0, passagesDone: 0, updating: false, currentPath: null, passagesPerSecond: null, model: null, vectorsBytes: 0 };
          return Promise.resolve(currentVectorStatus);
        }
        if (command === "vault_vectors_search") {
          const scripted = currentFound ?? vectors.foundByQuestion[String(args.question)] ?? vectors.found;
          // As in the app, only the passages under one of the prefixes count; none means every file.
          const prefixes = Array.isArray(args.prefixes) ? args.prefixes.map(String) : [];
          const answer = prefixes.length === 0 ? scripted : { ...scripted, hits: scripted.hits.filter((hit) => prefixes.some((prefix) => hit.path.startsWith(prefix))) };
          // A missing model is the folder's status from then on; a runner that did not answer is not.
          if (answer.state === "failed" && answer.failure === "modelGone") {
            modelReady = false;
            currentVectorStatus = { ...currentVectorStatus, phase: "failed", failure: "modelGone", failureDetail: "embed-model-not-ready", updating: false, currentPath: null, passagesPerSecond: null };
          }
          return new Promise((resolve) => window.setTimeout(() => resolve(answer), vectors.searchDelayMs));
        }
        if (command === "vault_vectors_delete_model") {
          modelReady = false;
          currentProbe = { ...currentProbe, builtin: { ...currentProbe.builtin, onDisk: false, modelBytes: 0 } };
          return Promise.resolve(null);
        }
        if (command === "vault_vectors_reveal_model") return Promise.resolve(null);
        if (command === "vault_vectors_warm") return Promise.resolve(null);
        if (command === "mcp_bundled_server") return Promise.resolve({ path: mcpBinary, available: true, reason: null });
        if (command === "discover_mcp_connectors") return Promise.resolve({ servers: [], problems: [] });
        if (command === "discover_source_candidates") return Promise.resolve({ candidates: [], truncated: false, unreadableRoots: [], walkedRoots: [] });
        if (command === "pick_vault_directory") return Promise.resolve(vaultRoot);
        if (command === "vault_path_exists") { const path = relative(args.relativePath); return Promise.resolve(args.kind === "directory" ? path === "" || [...directories].some((directory) => directory === path) || Object.keys(files).some((file) => file.startsWith(`${path}/`)) : path in files); }
        if (command === "wiki_judge_page_write") {
          // Judged by the app's own Rust over the harness's files (`site-data serve`).
          const isSource = (path: string) => path.startsWith("sources/");
          const pages = Object.fromEntries(Object.entries(files).filter(([path]) => path.endsWith(".md") && !isSource(path)));
          const ask = (window as unknown as { __readSourceText(request: Record<string, unknown>): Promise<{ ok: unknown } | { error: string }> }).__readSourceText;
          return ask({ command, request: args.request, files: pages, sources: Object.keys(files).filter(isSource) }).then((answered) => ("ok" in answered ? answered.ok : Promise.reject(answered.error)));
        }
        if (command === "hash_vault_files") return Promise.all((args.relativePaths as string[]).map(async (relativePath) => {
          const text = files[relativePath];
          if (text === undefined) return { relativePath, sha256: null };
          const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
          return { relativePath, sha256: [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("") };
        }));
        if (command === "list_vault_directory") { const directory = relative(args.relativePath); const prefix = directory ? `${directory}/` : ""; const entries = new Map<string, "file" | "directory">(); for (const file of Object.keys(files)) { if (!file.startsWith(prefix)) continue; const rest = file.slice(prefix.length); if (!rest) continue; const [name, child] = rest.split("/"); entries.set(name, child ? "directory" : "file"); } return Promise.resolve([...entries].map(([name, kind]) => ({ name, kind }))); }
        if (command === "read_vault_text_file") { const path = relative(args.relativePath); if (!(path in files)) return Promise.reject(new Error(`missing ${path}`)); return Promise.resolve({ text: files[path], lastModified: mtimes[path] ?? nextMtime }); }
        if (command === "read_vault_binary_file") { const path = relative(args.relativePath); if (!(path in files)) return Promise.reject(new Error(`missing ${path}`)); const body = new TextEncoder().encode(files[path]); const stamped = new Uint8Array(8 + body.length); new DataView(stamped.buffer).setBigUint64(0, BigInt(mtimes[path] ?? nextMtime), true); stamped.set(body, 8); return Promise.resolve(stamped.buffer); }
        if (command === "create_vault_text_file") {
          const path = relative(args.relativePath);
          if (Object.prototype.hasOwnProperty.call(files, path)) return Promise.resolve(false);
          write(path, String(args.content ?? ""));
          return Promise.resolve(true);
        }
        if (command === "write_vault_text_file" || command === "remove_vault_entry") {
          const path = relative(args.relativePath);
          const over = args.over as { text: string } | "newFile" | "uncheckedAppRecord";
          const asStated = over === "uncheckedAppRecord" || (over === "newFile" ? !(path in files) : files[path] === over.text);
          if (!asStated) return Promise.reject(`Vault conflict: "${path}" was modified externally (changed on disk) between read and write. expectedMtime=null currentMtime=null.`);
        }
        if (command === "write_vault_text_file") { write(relative(args.relativePath), String(args.content ?? "")); return Promise.resolve(null); }
        if (command === "remove_vault_entry") {
          const path = relative(args.relativePath);
          delete files[path]; delete mtimes[path]; nextMtime += 1;
          emit("vault-changed", {});
          return Promise.resolve(null);
        }
        return Promise.reject(new Error(`no stub for ${command}`));
      };
      fixtureWindow.isTauri = true;
      fixtureWindow.__TAURI_INTERNALS__ = { transformCallback: (callback: EventCallback) => { const id = callbackId++; callbacks.set(id, callback); return id; }, invoke };
      fixtureWindow.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: (event: string, id: number) => { listeners.get(event)?.delete(id); callbacks.delete(id); } };
      fixtureWindow.__atlasLibraryWorkHarness = { moveMode: (modeId: string) => update({ sessionUpdate: "current_mode_update", currentModeId: modeId }), toldWork: (message: Record<string, unknown>) => acp({ jsonrpc: "2.0", method: "_claude/sdkMessage", params: { sessionId, message: { type: "system", ...message } } }), usage: (fields: Record<string, unknown>) => update({ ...fields, sessionUpdate: "usage_update" }), emitRead, emitWait, emitWrite, finish, answer, refuse, stream, streamed: () => ({ ...streamProgress }), think, mutateSource: write, writeFiles, ask, tool: (call: LibraryWorkToolCall) => update({ sessionUpdate: told.some((line) => line.update.toolCallId === call.toolCallId) ? "tool_call_update" : "tool_call", ...call }), emitVectorStatus: (status: VectorStatus) => { currentVectorStatus = status; if (status.failure === "modelGone") modelReady = false; else if (status.phase === "ready" || status.phase === "preparing") modelReady = true; emit("vault-vectors-status", { rootPath: vaultRoot, status }); }, streamVectorStatus: (base: VectorStatus, count: number, perSecond: number) => {
        const progress = { emitted: 0, total: count };
        vectorStreamProgress = progress;
        const startedAt = performance.now();
        const tick = () => {
          if (vectorStreamProgress !== progress) return;
          const done = Math.min(base.filesTotal, base.filesDone + progress.emitted + 1);
          // A fresh object per event, as each one arrives over IPC.
          const status: VectorStatus = { ...base, filesDone: done, passagesDone: Math.round(base.passagesDone + progress.emitted * 4.9), currentPath: `wiki/notes/page-${done}.md` };
          currentVectorStatus = status;
          for (const id of listeners.get("vault-vectors-status") ?? []) callbacks.get(id)?.({ event: "vault-vectors-status", payload: { rootPath: vaultRoot, status } });
          progress.emitted += 1;
          if (progress.emitted < progress.total) window.setTimeout(tick, Math.max(0, startedAt + (progress.emitted * 1000) / perSecond - performance.now()));
        };
        window.setTimeout(tick, 0);
      }, vectorStream: () => ({ ...vectorStreamProgress }), setVectorFound: (found: VectorFound) => { currentFound = found; }, snapshot: () => ({ files: { ...files }, writes: [...writes], calls: [...calls], rustReads: [...rustReads], events: [...events], scenario: initialScenario }) };
    },
    { initialFiles: options.files ?? VAULT_FILES, initialScenario: scenario, vaultRoot: VAULT_ROOT, runtimes, modes, currentModeId, architecturePage: ARCHITECTURE_PAGE, permissionFile: options.permissionFile, permissionText: options.permissionText, permissionInput: options.permissionInput, permissionKind: options.permissionKind ?? 'wiki', permissionCommand: options.permissionCommand, permissionNamesFolder: options.permissionNamesFolder ?? true, writeMode: options.writeMode ?? 'ask', filePermission: options.filePermission ?? false, writesNow: options.writesNow ?? false, askBeforeEveryWrite: options.askBeforeEveryWrite ?? true, mcpBinary: LIBRARY_WORK_MCP_BINARY, localTurn: options.localTurn, storedKeys: [...(options.storedKeys ?? [])], pastSessions: options.pastSessions ?? [], listsConversations: options.listsConversations ?? false, slashCommands: options.slashCommands ?? [], startError: options.startError, tellsLeftRunning: options.leftRunning !== undefined, vectors: { probe: options.vectors?.probe ?? { ...LIBRARY_VECTOR_PROBE, runner: null }, status: options.vectors?.status ?? LIBRARY_VECTOR_SCRIPT.notSetUp, found: options.vectors?.found ?? { ...LIBRARY_VECTOR_FOUND, state: "notReady", hits: [], staleDropped: 0, filesReady: 0, filesTotal: 0 }, refuse: [...(options.vectors?.refuse ?? [])], probeDelayMs: options.vectors?.probeDelayMs ?? 0, foundByQuestion: options.vectors?.foundByQuestion ?? {}, searchDelayMs: options.vectors?.searchDelayMs ?? 0, modelReady: options.vectors?.modelReady ?? ((options.vectors?.probe?.builtin.onDisk ?? false) || ((options.vectors?.status?.filesDone ?? 0) > 0 && options.vectors?.status?.failure !== "modelGone")) } },
  );
  await pickedFolderOpens(page);
  // The folder is in no Git repository, so it has no sessions to list.
  writeRule.placed = options.placed ?? 'elsewhere';
  await fakeOperations(page, {
    ...writeRuleFakes,
    acts_cut_off: () => [],
    work_status_read: () => boardAnswer({ status: "not-repository", root: "", repository: "", baseBranch: null }),
    work_status_left_running: () => (typeof options.leftRunning === 'function' ? options.leftRunning() : options.leftRunning ?? null),
  });
  if (options.localTurn) await installCompileTurnPlayer(page, options.localTurn);
  await answerSourceText(page);
  await answerFlatLayouts(page);
  await serveOpenFolderFromReads(page);
  await answerNameSearchCommands(page);
  const call = (currentPage: Page, method: "emitRead" | "emitWait" | "emitWrite" | "finish") => currentPage.evaluate((name) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.[name](), method);
  return { snapshot: (currentPage) => currentPage.evaluate(() => {
    const harness = (window as unknown as HarnessWindow).__atlasLibraryWorkHarness;
    if (!harness) throw new Error("Library work harness is not installed");
    return harness.snapshot();
  }), read: (currentPage) => call(currentPage, "emitRead"), wait: (currentPage) => call(currentPage, "emitWait"), write: async (currentPage) => {
    await currentPage.waitForFunction(() => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.snapshot().calls.some((entry) => {
      const asRecord = (value: unknown): JsonRecord | null => typeof value === "object" && value !== null && !Array.isArray(value)
        ? value as JsonRecord
        : null;
      const response = asRecord(entry.params);
      const outcome = asRecord(response?.result);
      const decision = asRecord(outcome?.outcome);
      return entry.method === "response" && decision?.optionId === "allow";
    }));
    await call(currentPage, "emitWrite");
  }, finish: (currentPage) => call(currentPage, "finish"),
  moveMode: (currentPage, modeId) => currentPage.evaluate((id) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.moveMode(id), modeId),
  answer: (currentPage, text) => currentPage.evaluate((text) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.answer(text), text),
  refuse: (currentPage, why) => currentPage.evaluate((why) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.refuse(why), why),
  stream: (currentPage, chunks, { perSecond, endTurn = false }) => currentPage.evaluate(
    ({ chunks, perSecond, endTurn }) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.stream(chunks, perSecond, endTurn),
    { chunks: [...chunks], perSecond, endTurn },
  ),
  streamed: (currentPage) => currentPage.evaluate(() => {
    const harness = (window as unknown as HarnessWindow).__atlasLibraryWorkHarness;
    if (!harness) throw new Error("Library work harness is not installed");
    return harness.streamed();
  }),
  think: (currentPage, text) => currentPage.evaluate((text) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.think(text), text),
  mutateSource: (currentPage, path, text) => currentPage.evaluate(({ path, text }) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.mutateSource(path, text), { path, text }),
  writeFiles: (currentPage, files) => currentPage.evaluate((files) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.writeFiles(files), files),
  ask: (currentPage, toolCall) => currentPage.evaluate((toolCall) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.ask(toolCall), toolCall),
  toldWork: (currentPage, message) => currentPage.evaluate((message) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.toldWork(message), message),
  tool: (currentPage, call) => currentPage.evaluate((call) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.tool(call), call),
  emitVectorStatus: (currentPage, status) => currentPage.evaluate((status) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.emitVectorStatus(status), status),
  streamVectorStatus: (currentPage, base, { count, perSecond }) => currentPage.evaluate(
    ({ base, count, perSecond }) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.streamVectorStatus(base, count, perSecond),
    { base, count, perSecond },
  ),
  vectorStream: (currentPage) => currentPage.evaluate(() => {
    const harness = (window as unknown as HarnessWindow).__atlasLibraryWorkHarness;
    if (!harness) throw new Error("Library work harness is not installed");
    return harness.vectorStream();
  }),
  setVectorFound: (currentPage, found) => currentPage.evaluate((found) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.setVectorFound(found), found),
  };
}

/** Takes every harness option, so none is silently unreachable through this door. */
export async function openLibraryWorkScenario(
  page: Page,
  options: Parameters<typeof installLibraryWorkHarness>[1] = {},
): Promise<LibraryWorkHarness> {
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, options);
  await page.goto("/en/");
  await page.getByTestId("first-run-open").click();
  await page.getByRole("heading", { name: "Map", exact: true, level: 1 }).waitFor();
  await page.goto("/en/library/?guides=off&e2e=1");
  await page.getByTestId("library-progress-continue").click();
  await page.getByTestId("library-agent-dock").waitFor();
  // A narrow window keeps the list of pages in view and the conversation put away.
  await page.getByTestId("acp-chat-panel").waitFor({ state: "attached" });
  await page.waitForFunction(
    () => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.snapshot().calls.some((call) => call.method === "session/prompt"),
  );
  return harness;
}
