import { answerSourceText } from "./answer-source-text";
import { type CompileTurnName, installCompileTurnPlayer } from "../helpers/compile-turn-player";
import { boardAnswer } from "../helpers/work-status-answers";
import { answerFlatLayouts } from "./fake-layout-command";
import { type AgentCall, type AgentTalks, type AgentTalksOptions, type AgentToolCall, installAgentTalks, type PastTalk } from "./agent-talks";
import { fakeOperations } from "./fake-operations";
import { serveOpenFolderFromReads } from "./fake-open-folder";
import { answerNameSearchCommands } from "./fake-name-search-commands";
import { expect, type Page } from "@playwright/test";

import { buildCodexConfigToml } from "../../src/entities/vault-session/lib/agent-mcp-config";
import type { TalkModelsOffered } from "../../src/shared/contract/task-asks";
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
  id: "claude-acp", label: "Claude Code", description: "", website: null, license: null,
  verified: true, icon: null, brandInk: null, state: "ready",
  cliPath: "/opt/homebrew/bin/claude", 
  
};

/** The one ask that `wait` puts and `write` waits for. */
const WRITE_ASK = "write-architecture";

export type LibraryWorkRuntimeId = "claude-acp" | "codex-acp";

const AGENT_RUNTIMES: Record<LibraryWorkRuntimeId, typeof RUNTIME> = {
  "claude-acp": {
    ...RUNTIME,
    id: "claude-acp",
    label: "Claude Code",
    cliPath: "/opt/homebrew/bin/claude",
  },
  "codex-acp": {
    ...RUNTIME,
    id: "codex-acp",
    label: "Codex",
    cliPath: "/opt/homebrew/bin/codex",
  },
};

const VAULT_FILES: Record<string, string> = {
  "project.md": "---\nuid: 00000000-0000-4000-8000-000000000001\nkind: project\ntitle: Launch\nslug: launch\n---\n\n# Launch\n",
  "sources/architecture.docx": "Architecture evidence\n",
  "sources/design-system.pdf": "Design system evidence\n",
  "sources/features.html": "<html><body>Features evidence</body></html>\n",
  "sources/release-dates.csv": "date,release\n2026-09-08,Launch\n",
};

const ARCHITECTURE_PAGE = "---\ntitle: Architecture evidence\ncreated_by: agent:claude-code\ncompiled_at: 2026-09-08T00:00:00.000Z\nsources:\n  - sources/architecture.docx\nsource_hash:\n  sources/architecture.docx: 0000000000000000000000000000000000000000000000000000000000000000\nstatus: draft\nsummary: Architecture evidence.\n---\n\n## Summary\n\nArchitecture evidence captured by the harness.\n\n## Facts\n\n- The architecture source is available. [[src:sources/architecture.docx#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n";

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
    mutateSource(path: string, text: string): void;
    writeFiles(files: Record<string, string | null>): void;
    pressOutside(address: string): void;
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

export interface LibraryVectorStreamProgress {
  emitted: number;
  total: number;
}

export interface LibraryWorkHarnessSnapshot {
  files: Record<string, string>;
  writes: Array<{ relativePath: string; content: string; mtime: number }>;
  /** The native commands the page sent, then what it did to its agents. */
  calls: Array<{ method: string; params?: unknown } | AgentCall>;
  /** The files Rust read for the open folder, in order; the page asked for none of them. */
  rustReads: string[];
  events: Array<{ event: string; payload: unknown }>;
  scenario: LibraryWorkScenario;
}

export interface LibraryWorkHarness {
  snapshot(page: Page): Promise<LibraryWorkHarnessSnapshot>;
  read(page: Page): Promise<void>;
  /** The agents the page talks with, for what only they do. */
  agents: AgentTalks;
  wait(page: Page): Promise<void>;
  write(page: Page): Promise<void>;
  finish(page: Page): Promise<void>;
  answer(page: Page, text: string): Promise<void>;
  /** The open turn fails on the provider's side. */
  fail(page: Page): Promise<void>;
  /** Words that grow by `chunks` on a wall-clock schedule. The turn stays open unless `endTurn`. */
  stream(page: Page, chunks: readonly string[], options: { perSecond: number; endTurn?: boolean }): Promise<void>;
  streamed(page: Page): Promise<LibraryWorkStreamProgress>;
  mutateSource(page: Page, path: string, text: string): Promise<void>;
  /** Writes every file, then sends one `vault-changed`, as the watcher reports an agent's batch of writes. */
  /** Writes the files; one given as null is deleted. */
  writeFiles(page: Page, files: Record<string, string | null>): Promise<void>;
  /** Reports one tool call in the open turn, or a later status of one it already reported. */
  tool(page: Page, call: AgentToolCall): Promise<void>;
  /** Asks the person to allow a tool call of the open turn, as the agent does before it runs one; any number, one after another. */
  ask(page: Page, call: AgentToolCall): Promise<void>;
  /** Sends one `vault-vectors-status` event for the vault; later status commands answer it too. */
  /** A press outside the page, in the menu bar or the hand's control: `address` waits for the page to take it. */
  pressOutside(page: Page, address: string): Promise<void>;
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
 * A protocol-level installed-app bridge. It answers the actual Tauri command shapes, with the
 * agents of `agent-talks.ts` below them, never a product-only event or Library state. Each work phase is explicit so a headed capture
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
    runtimeId?: LibraryWorkRuntimeId;
    /**
     * Detect every one of these runtimes instead of the one `runtimeId` names. Two or more turn
     * the footer's runtime name into a picker, which is the only way to render that picker beside
     * the mode picker — the pair whose overlap no single-runtime fixture could reach.
     */
    runtimeIds?: readonly LibraryWorkRuntimeId[];
    /** Installed and signed out: nobody answers. */
    isSignedOut?: boolean;
    /** A local model is set up and no agent; Compile plays the app's recorded turn over its folder. */
    localTurn?: CompileTurnName;
    /** Vendors whose key the keychain reports as stored; none unless a spec says so. */
    storedKeys?: ReadonlyArray<"anthropic" | "openai" | "gemini">;
    /** Why no terminal opens for an agent, by the code Rust refuses with. */
    refuses?: () => string | undefined;
    /** Whether a command that the agent started runs on after its turn. */
    /** Whether a command is left running, or its own words. */
    /** What Codex tells of the models of its account. */
    models?: TalkModelsOffered;
    /** The person's own commands, as Claude Code wrote them down. */
    commands?: { name: string; what: string }[];
    leftRunning?: boolean | (() => string | boolean);
    /** Whether a Stop reaches the agent. */
    hearsStop?: () => boolean;
    /** Whether each turn's writes can be undone, as Rust tells it with the turn. */
    undo?: AgentTalksOptions["undo"];
    permissionKind?: 'wiki' | 'ontology-patch';
    /** The ask is this shell command, run in the vault, instead of a write. */
    permissionCommand?: string;
    /** `false` leaves out the folder the command runs in, as Claude Code does. */
    permissionNamesFolder?: boolean;
    /** Conversations of before Atlas was opened, the newest first. */
    past?: readonly Omit<PastTalk, "folder">[];
    readsPast?: AgentTalksOptions["reads"];
    /** Search by meaning's answers; without it the folder is not set up and the model is not here. */
    vectors?: LibraryVectorsScript;
  } = {},
): Promise<LibraryWorkHarness> {
  const scenario = options.scenario ?? "successful-write";
  const runtime = options.runtimeId ? AGENT_RUNTIMES[options.runtimeId] : RUNTIME;
  const installed = options.runtimeIds?.length ? options.runtimeIds.map((id) => AGENT_RUNTIMES[id]) : [runtime];
  const runtimes = options.isSignedOut ? installed.map((one) => ({ ...one, state: "login-needed" })) : installed;
  await page.addInitScript(
    ({ initialFiles, initialScenario, vaultRoot, runtimes, writeMode, writesNow, askBeforeEveryWrite, mcpBinary, localTurn, storedKeys, vectors }) => {
      const fixtureWindow = window as unknown as HarnessWindow;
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
      let nextMtime = 1_727_000_000_000;
      let currentVectorStatus = vectors.status;
      let vectorStreamProgress = { emitted: 0, total: 0 };
      let currentFound: VectorFound | null = null;
      let currentProbe = vectors.probe;
      let modelReady = vectors.modelReady;
      for (const path of Object.keys(files)) mtimes[path] = nextMtime;

      let waitingAddress: string | null = null;
      const emit = (event: string, payload: unknown) => {
        events.push({ event, payload });
        for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ event, payload });
      };
      const relative = (value: unknown) => {
        if (typeof value !== "string") return "";
        if (value === vaultRoot) return "";
        return value.startsWith(`${vaultRoot}/`) ? value.slice(vaultRoot.length + 1) : value;
      };
      /** A path under the folder that is read, which may stand inside the one that was picked. */
      const readPath = ({ rootPath, relativePath }: Record<string, unknown>) => {
        const path = relative(relativePath);
        const inside = typeof rootPath === "string" && rootPath.startsWith(`${vaultRoot}/`) ? relative(rootPath) : "";
        return [inside, path].filter(Boolean).join("/");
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
      const invoke = (command: string, args: JsonRecord = {}): Promise<unknown> => {
        if (!args.readByRust) calls.push({ method: command, params: args });
        else if (typeof args.relativePath === "string" && command !== "list_vault_directory") rustReads.push(args.relativePath);
        if (command === "plugin:event|listen") { const id = Number(args.handler); const event = String(args.event); if (!callbacks.has(id)) return Promise.reject(new Error("missing event callback")); const set = listeners.get(event) ?? new Set<number>(); set.add(id); listeners.set(event, set); return Promise.resolve(id); }
        if (command === "plugin:event|unlisten") { const event = String(args.event); listeners.get(event)?.delete(Number(args.eventId)); callbacks.delete(Number(args.eventId)); return Promise.resolve(); }
        if (command === "take_install_link") { const address = waitingAddress; waitingAddress = null; return Promise.resolve(address); }
        if (command === "read_project_source_bindings") return Promise.resolve({ status: "missing", bindings: [], gone: [] });
        if (command === "acp_detect_runtimes") return Promise.resolve(localTurn ? [] : runtimes);
        if (command === "agent_sign_in") return Promise.resolve({ is: "program", path: null, version: null, signIn: { is: runtimes[0]?.state === "ready" ? "signedIn" : "signedOut", address: null }, before: null, sameAs: null });
        if (command === "secret_status") {
          const stored = (storedKeys as readonly string[]).includes(String(args.provider));
          return Promise.resolve({ provider: args.provider, stored, last4: stored ? "abcd" : null });
        }
        if (command === "start_vault_watch" || command === "ensure_vault_directory") return Promise.resolve(null);
        // No turn here changes a file that the undo store lists.
        if (command === "agent_undo_tracks") return Promise.resolve((args.paths as unknown[]).map(() => true));
        if (command === "agent_undo_changes") return Promise.resolve({ conversationId: args.conversationId, groups: [], unrecorded: false, cutShort: null, changedByOthers: [], cannotTell: [] });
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
        if (command === "list_vault_directory") { const directory = readPath(args); const prefix = directory ? `${directory}/` : ""; const entries = new Map<string, "file" | "directory">(); for (const file of Object.keys(files)) { if (!file.startsWith(prefix)) continue; const rest = file.slice(prefix.length); if (!rest) continue; const [name, child] = rest.split("/"); entries.set(name, child ? "directory" : "file"); } return Promise.resolve([...entries].map(([name, kind]) => ({ name, kind }))); }
        if (command === "read_vault_text_file") { const path = readPath(args); if (!(path in files)) return Promise.reject(new Error(`missing ${path}`)); return Promise.resolve({ text: files[path], lastModified: mtimes[path] ?? nextMtime }); }
        if (command === "read_vault_binary_file") { const path = readPath(args); if (!(path in files)) return Promise.reject(new Error(`missing ${path}`)); const body = new TextEncoder().encode(files[path]); const stamped = new Uint8Array(8 + body.length); new DataView(stamped.buffer).setBigUint64(0, BigInt(mtimes[path] ?? nextMtime), true); stamped.set(body, 8); return Promise.resolve(stamped.buffer); }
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
      fixtureWindow.__atlasLibraryWorkHarness = { mutateSource: write, writeFiles, pressOutside: (address: string) => { waitingAddress = address; emit("install-link-waiting", null); }, emitVectorStatus: (status: VectorStatus) => { currentVectorStatus = status; if (status.failure === "modelGone") modelReady = false; else if (status.phase === "ready" || status.phase === "preparing") modelReady = true; emit("vault-vectors-status", { rootPath: vaultRoot, status }); }, streamVectorStatus: (base: VectorStatus, count: number, perSecond: number) => {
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
    { initialFiles: options.files ?? VAULT_FILES, initialScenario: scenario, vaultRoot: VAULT_ROOT, runtimes, writeMode: options.writeMode ?? 'ask', writesNow: options.writesNow ?? false, askBeforeEveryWrite: options.askBeforeEveryWrite ?? true, mcpBinary: LIBRARY_WORK_MCP_BINARY, localTurn: options.localTurn, storedKeys: [...(options.storedKeys ?? [])], vectors: { probe: options.vectors?.probe ?? { ...LIBRARY_VECTOR_PROBE, runner: null }, status: options.vectors?.status ?? LIBRARY_VECTOR_SCRIPT.notSetUp, found: options.vectors?.found ?? { ...LIBRARY_VECTOR_FOUND, state: "notReady", hits: [], staleDropped: 0, filesReady: 0, filesTotal: 0 }, refuse: [...(options.vectors?.refuse ?? [])], probeDelayMs: options.vectors?.probeDelayMs ?? 0, foundByQuestion: options.vectors?.foundByQuestion ?? {}, searchDelayMs: options.vectors?.searchDelayMs ?? 0, modelReady: options.vectors?.modelReady ?? ((options.vectors?.probe?.builtin.onDisk ?? false) || ((options.vectors?.status?.filesDone ?? 0) > 0 && options.vectors?.status?.failure !== "modelGone")) } },
  );
  await pickedFolderOpens(page);
  // The folder is in no Git repository, so it has no sessions to list.
  await fakeOperations(page, {
    // In no repository, so the Wiki opens on its pages and sources.
    wiki_recent: () => ({ kind: "unread", why: "no-repository" }),
    acts_cut_off: () => [],
    work_status_read: () => boardAnswer({ status: "not-repository", root: "", repository: "", baseBranch: null }),
  });
  const runsOn = () => (typeof options.leftRunning === "function" ? options.leftRunning() : options.leftRunning ?? false);
  const agents = await installAgentTalks(page, {
    refuses: options.refuses,
    models: options.models,
    commands: options.commands,
    hearsStop: options.hearsStop,
    undo: options.undo,
    leftRunning: () => {
      const runs = runsOn();
      return runs === false ? { kind: "nothing" } : { kind: "commands", names: [runs === true ? "pnpm dev" : runs] };
    },
    past: options.past?.map((talk) => ({ ...talk, folder: VAULT_ROOT })),
    reads: options.readsPast,
  });
  await page.exposeFunction("__agentAnswers", (text: string) => agents.now.answers(text));
  if (options.localTurn) await installCompileTurnPlayer(page, options.localTurn);
  await answerSourceText(page);
  await answerFlatLayouts(page);
  await serveOpenFolderFromReads(page);
  await answerNameSearchCommands(page);
  const isWritten = () => scenario === "successful-write";
  let phase: "idle" | "read" | "waiting" | "written" = "idle";
  const writeAsk = (): AgentToolCall => {
    const common = { toolCallId: "write-architecture", status: "pending" } as const;
    if (options.permissionCommand) return { ...common, title: options.permissionCommand, kind: "execute", rawInput: { command: options.permissionCommand } };
    if (options.permissionKind === "ontology-patch") {
      return { ...common, title: "mcp__atlas-vault__patch_concept", kind: "edit", rawInput: options.permissionInput ?? {
        slug: "capabilities/task-review",
        expected_mtime: 1_727_000_000_000,
        body: options.permissionText ?? "## Definition\n\nReview the selected proposal.\n\n## Includes\n\n- Only the exact current request and selected item are under review.\n\n## Excludes\n\n- Allow once does not accept meaning.\n",
      } };
    }
    const target = isWritten() ? options.permissionFile ?? "wiki/architecture.md" : "outside/unknown.md";
    return { ...common, title: `Write ${target}`, kind: "edit", rawInput: { file_path: `${VAULT_ROOT}/${target}`, content: options.permissionText ?? ARCHITECTURE_PAGE } };
  };
  const mutateSource: LibraryWorkHarness["mutateSource"] = (currentPage, path, text) =>
    currentPage.evaluate(({ path, text }) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.mutateSource(path, text), { path, text });
  return { agents, snapshot: async (currentPage) => {
    const taken = await currentPage.evaluate(() => {
    const harness = (window as unknown as HarnessWindow).__atlasLibraryWorkHarness;
    if (!harness) throw new Error("Library work harness is not installed");
    return harness.snapshot();
    });
    return { ...taken, calls: [...taken.calls, ...agents.calls] };
  }, read: async () => {
    if (phase !== "idle" && phase !== "written") return;
    phase = "read";
    await agents.told();
    agents.now.tool({ toolCallId: "read-architecture", title: "mcp__atlas-vault__read_source", kind: "read", status: "pending", rawInput: { path: "sources/architecture.docx" } });
  }, wait: async () => {
    if (phase !== "read") return;
    phase = "waiting";
    agents.now.became("read-architecture", "done");
    agents.now.ask(writeAsk(), WRITE_ASK);
  }, write: async (currentPage) => {
    await expect.poll(() => agents.calls.some((call) => call.method === "answered" && call.params.ask === WRITE_ASK && call.params.answer.kind !== "refuse")).toBe(true);
    if (phase !== "waiting" || !isWritten()) return;
    await mutateSource(currentPage, "wiki/architecture.md", ARCHITECTURE_PAGE);
    phase = "written";
    agents.now.became("write-architecture", "done");
  }, finish: async () => {
    phase = "idle";
    agents.now.answers("Work finished.");
  },
  answer: async (_page, text) => { phase = "idle"; await agents.told(); agents.now.answers(text); },
  fail: async () => { phase = "idle"; await agents.told(); agents.now.fails("server"); },
  stream: async (_page, chunks, { perSecond, endTurn = false }) => { await agents.told(); return agents.now.stream(chunks, perSecond, endTurn); },
  streamed: async () => ({ ...agents.streamed }),
  mutateSource,
  writeFiles: (currentPage, files) => currentPage.evaluate((files) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.writeFiles(files), files),
  ask: async (_page, toolCall) => { await agents.told(); agents.now.ask(toolCall); },
  tool: async (_page, toolCall) => { await agents.told(); agents.now.tool(toolCall); },
  pressOutside: (currentPage, address) => currentPage.evaluate((address) => (window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.pressOutside(address), address),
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
  // The conversation stands beside the list of pages; a window too narrow for both keeps the list and puts it away.
  const isBesideTheList = await page.evaluate(() => matchMedia("(min-width: 1280px)").matches);
  await expect(page.getByTestId("library-agent-dock-frame")).toHaveAttribute("data-dock-state", isBesideTheList ? "open" : "put-away");
  await page.getByTestId("library-agent-dock").getByTestId("agent-talk-panel").waitFor({ state: "attached" });
  await expect.poll(() => harness.agents.count("asked")).toBeGreaterThan(0);
  return harness;
}
