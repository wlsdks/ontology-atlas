import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import type { AccountRow } from "../../src/shared/lib/agent-accounts/agent-accounts-link";
import type {
  AgentSessionRow, AgentSessionState, AgentSessionsReadStatus, AgentSteps, AgentStep, Amount, BuildOutputRead, BuildOutputStep, CommandLineRead, FilePulseRead, LastWords, LoadAnswer, LoadGroup, LoadRead, ProjectPicture, StepKind, SnapshotStatus, StepTrailRead, SubagentRun, TerminalProgram,
  WorktreeActivity, WorktreeLock, WorktreeProcess, WorktreeRow, ServerEnded,
} from "../../src/shared/contract/work-status";
import type { ServerStop } from "../../src/shared/lib/work-status/tauri-work-status";
import type { Operations } from "../../src/shared/lib/atlas-client/call";
import type { AgentStanding, EarlierLines, GivenAnswer, KeptDetail, SettledAs, TalkChange, TalkPassInput, TalkView, TaskAsk, TaskAsksItem, TaskEnd, TaskTalkItem } from "../../src/shared/contract/task-asks";
import type { StartedWorkChangesOutput, StartedWorkFileOutput, WorktreeFileCompareOutput } from "../../src/shared/contract/work-changes";
import type { StartedTask } from "../../src/shared/lib/started-work/started-work-link";
import type { CleanupPlan } from "../../src/shared/contract/work-status";
import "../../src/shared/contract/ended-sessions";
import type { Became, Step } from "../../src/shared/lib/atlas-client/act";
import type { Acts } from "../../src/shared/lib/atlas-client/call";
import type { ListedRefs } from "../../src/shared/contract/git-history";
import type { ActFakes, OperationFakes, StreamFakes } from "../helpers/fake-operations";
import { refsWith } from "../helpers/repository-refs";
import { answerWithoutAutoPull } from "./no-auto-pull";
import { answerWithoutMacHand } from "./no-mac-hand";

import { agentsOf } from "./agent-talks";
import { LISTED_RUNTIMES, taskAgents } from "./task-agents-fixture";
import { seedFirstRunSeen } from "./first-run-seed";
import { pickedFolderOpens } from "./picked-folder-opens";

/**
 * **Work status's desktop bridge, stubbed** — shared by every Work status spec.
 *
 * The installed app runs this same static export, so answering the commands the screen calls
 * exercises the real page model and list. It lives beside the specs because several specs need it,
 * and a second copy is a second fixture that drifts. Each `window.__workStatus*` hook changes what
 * the next answer holds; `__workStatusCalls` counts what the page asked, keeps every argument it
 * sent, and records every command it invoked, so a spec can prove what never left the screen.
 *
 * Over another stub (`over: true`) it answers only Work status's own commands and hands every
 * other command to the stub already installed, recording both: that is how an Atlas conversation
 * from the Library harness and the Running list share one page.
 */

export const NOW_S = Math.floor(Date.now() / 1000);
export const CLAUDE = { pid: 101, start: NOW_S - 3 * 3600 };
export const CLAUDE_LATER = { pid: 102, start: NOW_S - 2 * 3600 };
/** The repository every row stands in unless a spec names another. */
export const REPO_ROOT = "/Users/probe/repo";

/** The clock of the answers in `src-tauri/crates/<crate>/src/contract_samples/`. */
const SAMPLE_NOW_MS = 1_766_400_000_000;

/** The crate that answers each sampled read. */
const SAMPLED_BY = {
  "step-trail": "session-reading",
  "load-ports": "computer-load",
} as const;

/** One full answer of a Monitor read, the same file Rust and TypeScript compare with, its times moved to `nowMs`. */
function sampleAnswer<T>(name: keyof typeof SAMPLED_BY, nowMs = Date.now()): T {
  const file = path.join(process.cwd(), "src-tauri/crates", SAMPLED_BY[name], "src/contract_samples", `${name}.json`);
  return JSON.parse(readFileSync(file, "utf8"), (key, value: unknown) =>
    typeof value === "number" && /(?:At|Since)Ms$/.test(key) ? value - SAMPLE_NOW_MS + nowMs : value) as T;
}

/** What the step trail and the stop answer from; the steps switch is the stub's own. */
export interface MonitorAnswers {
  trail: StepTrailRead | null;
  /** What the opened session's file says, by its process. */
  words?: Record<number, LastWords>;
  stop: ServerStop;
  /** The servers that ended since Atlas started, the newest first. */
  ended: ServerEnded[];
}

const monitorAnswers = (): MonitorAnswers => ({
  trail: sampleAnswer("step-trail"),
  stop: { kind: "stopped", memoryBytes: 512 * 1024 ** 2 },
  ended: [],
});

export type Row = WorktreeRow;

export function row(branch: string, patch: Partial<Row> = {}, root = REPO_ROOT): Row {
  const id = branch.replace(/[^a-z0-9]+/gi, "-");
  return {
    id, path: `${root}/.claude/worktrees/${id}`, branch, head: "abc1234", mainCheckout: false, missing: false,
    standing: "ahead", ahead: 2, lastCommitAt: NOW_S - 600, lastCommitAuthor: "stark", lock: null, agentProcesses: [],
    ...patch,
  };
}

export const mainRow = (root = REPO_ROOT): Row => row("main", { id: "main", path: root, mainCheckout: true, standing: "base", ahead: 0 }, root);
export const main = mainRow();
export const lock = (session: typeof CLAUDE): WorktreeLock => ({
  state: "live", tool: "claudeCode", agentId: `a${session.pid}`, pid: session.pid, sessionStartedAt: session.start, lockedAt: (NOW_S - 1800) * 1000,
});
/** A Claude Code program in a worktree, and the terminal program it runs under (`null`: not known). */
export const agentProcess = (session: typeof CLAUDE, terminal: TerminalProgram | null = null): WorktreeProcess => ({ pid: session.pid, tool: "claudeCode", startedAt: session.start, standsHere: true, terminal });
export const working = (branch: string, session: typeof CLAUDE, root = REPO_ROOT) =>
  row(branch, { lock: lock(session), agentProcesses: [agentProcess(session)] }, root);

/** One worktree's read, as `work_status_activity` answers it; the fields left out answer as nothing to say. */
export type ActivityRead = Partial<Omit<WorktreeActivity, "stamp">>;
export type Activity = Record<string, ActivityRead>;

/** One command the page invoked, in the order it did. */
export interface Invoked {
  command: string;
  /** The arguments as JSON; a channel reads as `__CHANNEL__:<id>`. */
  args: string;
  /** The page's own clock when it invoked. */
  atMs: number;
  /** The page was hidden when it invoked. */
  hidden: boolean;
}

/** What the page asked of the bridge since it opened. */
export interface BridgeCalls {
  asks: number;
  forgets: number;
  /** The pid of each server a stop was asked for, in order. */
  stopsAsked: number[];
  pulseAsks: number;
  pulsePauses: number;
  loadSamples: number;
  /** The last `on` the page told Rust for names, the pulse, load and steps; `null` before any. */
  namesOn: boolean | null;
  pulseOn: boolean | null;
  loadOn: boolean | null;
  stepsOn: boolean | null;
  /** Every command the page sent to `work_status_command_line`, in order. */
  commandLines: string[];
  /** Every argument object the page sent to a Work status command, as JSON. */
  sent: string[];
  /** Each press that went on with a task, and what its agent was told. */
  continued: { task: string; message: string }[];
  /** Every command the page invoked, Work status's or another stub's, while recorded. */
  invoked: Invoked[];
  /** Each answer the page gave to a request of an agent, in order. */
  answers: { ask: string; answer: GivenAnswer }[];
  /** Each message the page handed over for an agent, and each terminal whose agent it had stopped, in order. */
  sends: { terminal: string; id: string; text: string }[];
  stops: string[];
  /** Each answer the page passed on to another task, in order. */
  passes: TalkPassInput[];
  /** Every key and word the page wrote into a terminal. */
  typed: { id: string; text: string }[];
  /** Animation frames the page asked for while it was hidden. */
  hiddenFrames: number;
}

/** One command reduced as Rust's `work_status_command_line` answers it, shown whole. */
export type CommandLineAnswer = Pick<CommandLineRead, "line" | "push">;

/** What a cleanup and a clear do, step by step, each folder in `stepMs`. */
export interface CleanUpFake {
  /** What the plan says without a fetch. */
  plan: CleanupPlan;
  /** What the fetch finds, where that differs. */
  found?: CleanupPlan;
  /** The bytes each removed worktree gives back; a branch gives none. */
  removedBytes: number[];
  /** The worktree of each folder the clear turns to. */
  worktreeIds: string[];
  /** The bytes each of those gives back. */
  bytes: number[];
  /** The worktree whose build output cannot be deleted. */
  failsAt?: string;
  /** The removal stays at this target for a look. */
  removalHoldsAt?: number;
  /** The clear stays at this folder for a look. */
  holdsAt?: number;
  stepMs?: number;
  /** The other repositories opened in Atlas, each with the build cache that can go there. */
  others?: { path: string; cacheBytes: number; isRefused?: boolean; /** The size on the page is known no more at the first press. */ isChanged?: boolean }[];
}

export interface OpenOptions {
  /** The first answer of the file-change pulse; `null` answers as a system without one. */
  pulse?: FilePulseRead | null;
  /** The first load sample; `{ kind: "unknown", why: "no-source" }` answers as a system without load. */
  load?: LoadAnswer | null;
  /** What `work_status_read` says of the folder from the first ask; a word other than ready comes with no worktree. */
  readStatus?: SnapshotStatus;
  /** What `work_status_read` says of the agent-process read; known by default. */
  agentProcessesRead?: { kind: "known" } | { kind: "unknown"; why: "no-source" | "refused" };
  /** What `build_output_read` answers first, one of `buildOutputAnswers`; as another system than macOS by default. */
  buildOutput?: BuildOutputRead;
  /** The cleanup of merged worktrees and the clear of build output, which end as said here; without it both go on for a look. */
  cleanUp?: CleanUpFake;
  /** What the session list says from the first read. */
  sessions?: AgentSessionRow[];
  /** How the read of the session list went; `read` by default, and `unsupported` is every answer on Linux. */
  sessionsRead?: AgentSessionsReadStatus;
  /** The tasks started in Atlas, as `started_work_list` answers them; none by default. */
  tasks?: StartedTask[];
  /** The numbers of the programs that run in the first terminal opened in a project's own folder; none by default. */
  inOwnTerminal?: number[];
  /** A session that runs in the first terminal of another project's folder, once one is open there. */
  inOtherProject?: { folder: string; session: AgentSessionRow };
  /** The task a session that ended elsewhere goes on as, under the id the page gives it, once `refused` was said to one press each. */
  goesOnAs?: { task: StartedTask; refused: Acts["ended_session_go_on"]["code"][] };
  /** How many terminals may be open at once, for Continue; no limit by default. */
  mostTerminals?: number;
  /** The folder a session that ended in the project's own folder goes on in, in a terminal there and as no task. */
  goesOnInFolder?: string;
  /** What each task changed, as `started_work_changes` answers it; no file by default. */
  changes?: StartedWorkChangesOutput;
  /** What came of each task, as `task_ends` answers it; nothing by default. */
  ends?: TaskEnd[];
  /** What `started_work_file` answers, by path; a path without an answer is never answered. */
  files?: Record<string, StartedWorkFileOutput>;
  /** What `worktree_file_compare` answers, by path; a path without an answer is never answered. */
  compared?: Record<string, WorktreeFileCompareOutput>;
  /** What each terminal's program wrote before the page listened, by terminal. */
  output?: Record<string, string>;
  /** What the agents of `tasks` ask from the start, as the stream `task_asks` tells it; nothing by default. */
  asks?: TaskAsk[];
  /** How the agents that can be heard stand from the start, as the same stream tells it; none by default. */
  standings?: AgentStanding[];
  /** What was said to and by the agent of each terminal, as the stream `task_talk` tells it; no conversation by default. */
  talks?: Record<string, TalkView>;
  /** By task that no agent runs, the name in `talks` of what was said in it; nothing was by default. */
  earlierTalks?: Record<string, string>;
  /** By the line they stand before, the lines `task_talk_before` answers. */
  talkBefore?: Record<string, EarlierLines>;
  /** By step, what `task_talk_step` answers. */
  talkSteps?: Record<string, KeptDetail>;
  /** The branches a new worktree can be made of; `main` alone by default. */
  refs?: ListedRefs;
  /** The repository's root, as `work_status_read` names it; `REPO_ROOT` by default. */
  root?: string;
  /** Answers for `work_status_command_line` by command; any other command is reduced by a small stand-in rule. */
  commandLines?: Record<string, CommandLineAnswer>;
  /** Answer only Work status's commands and hand the rest to the stub installed before this one. */
  over?: boolean;
  width?: number;
  height?: number;
  /** What stands open from the start, the panel of this computer among them; Work alone by default. */
  view?: "chart" | "resources" | "worktrees";
  /** macOS by default. Linux has the same Work and tabs, and says of Timeline and Resources that it reads neither. Figures come from `load` on both. */
  system?: "macos" | "linux";
  /** The icon each project ships, by its folder; none by default, so that its letter stands. */
  pictures?: Record<string, ProjectPicture>;
  /** The Claude accounts of Atlas's list, whose use of their plans the bar shows; none by default. */
  accounts?: AccountRow[];
  /** The agents other than Claude Code that are on this computer; none by default. */
  agentsHere?: string[];
  /** Codex is on this computer too; Claude Code alone by default. */
  hasCodex?: boolean;
  /** The page's locale; English by default. */
  locale?: "en" | "ko" | "ja" | "zh";
}

interface InitArgs {
  otherAgents: ReturnType<typeof taskAgents>;
  listedAgents: typeof LISTED_RUNTIMES;
  accounts: AccountRow[];
  hasCodex: boolean;
  readStatus: SnapshotStatus;
  initial: Row[];
  reads: Activity;
  pulse: FilePulseRead | null;
  load: LoadAnswer | null;
  agentProcessesRead: NonNullable<OpenOptions["agentProcessesRead"]>;
  buildOutput: BuildOutputRead;
  cleanUp: CleanUpFake | null;
  sessions: AgentSessionRow[];
  sessionsRead: AgentSessionsReadStatus;
  tasks: StartedTask[];
  inOwnTerminal: number[];
  inOtherProject: OpenOptions["inOtherProject"] | null;
  goesOnAs: OpenOptions["goesOnAs"] | null;
  mostTerminals: number | null;
  goesOnInFolder: string | null;
  changes: StartedWorkChangesOutput;
  ends: TaskEnd[];
  files: Record<string, StartedWorkFileOutput>;
  compared: Record<string, WorktreeFileCompareOutput>;
  output: Record<string, string>;
  asks: TaskAsk[];
  standings: AgentStanding[];
  talks: Record<string, TalkView>;
  talkBefore: Record<string, EarlierLines>;
  earlierTalks: Record<string, string>;
  talkSteps: Record<string, KeptDetail>;
  refs: ListedRefs;
  root: string;
  pictures: Record<string, ProjectPicture>;
  commandLines: Record<string, CommandLineAnswer>;
  over: boolean;
  system: "macos" | "linux";
  monitor: MonitorAnswers;
}

const noChanges = (tasks: readonly StartedTask[]): StartedWorkChangesOutput => ({
  kind: "read",
  map: "not-asked",
  tasks: tasks.map(({ id }) => ({ task: id, read: { kind: "read", since: "a".repeat(40), total: { files: 0, added: 0, removed: 0, extent: "whole" }, uncommitted: null, landed: "not-seen", files: [], places: [] } })),
});

/**
 * Installs the stubbed bridge for every page the test opens from now on. `openWorkStatus` adds the
 * first visit; a spec that opens the page another way, such as through a Library conversation,
 * calls this alone before it.
 */
export async function installWorkStatusBridge(page: Page, rows: Row[], activity: Activity = {}, options: OpenOptions = {}) {
  const args: InitArgs = {
    otherAgents: taskAgents(options.agentsHere),
    listedAgents: LISTED_RUNTIMES,
    accounts: options.accounts ?? [],
    readStatus: options.readStatus ?? "ready",
    initial: rows,
    reads: activity,
    pulse: options.pulse !== undefined ? options.pulse : { worktrees: {} },
    load: options.load !== undefined ? options.load : { status: "read", sessions: {}, mac: null, ports: null, outsidePrograms: null, weights: [] },
    agentProcessesRead: options.agentProcessesRead ?? { kind: "known" },
    buildOutput: options.buildOutput ?? { kind: "not-offered", why: "system" },
    cleanUp: options.cleanUp ?? null,
    sessions: options.sessions ?? [],
    sessionsRead: options.sessionsRead ?? "read",
    tasks: options.tasks ?? [],
    inOwnTerminal: options.inOwnTerminal ?? [],
    inOtherProject: options.inOtherProject ?? null,
    goesOnAs: options.goesOnAs ?? null,
    mostTerminals: options.mostTerminals ?? null,
    goesOnInFolder: options.goesOnInFolder ?? null,
    changes: options.changes ?? noChanges(options.tasks ?? []),
    ends: options.ends ?? [],
    files: options.files ?? {},
    compared: options.compared ?? {},
    output: options.output ?? {},
    asks: options.asks ?? [],
    standings: options.standings ?? [],
    talks: options.talks ?? {},
    talkBefore: options.talkBefore ?? {},
    earlierTalks: options.earlierTalks ?? {},
    talkSteps: options.talkSteps ?? {},
    refs: options.refs ?? refsWith(),
    hasCodex: options.hasCodex ?? false,
    root: options.root ?? REPO_ROOT,
    pictures: options.pictures ?? {},
    commandLines: options.commandLines ?? {},
    over: options.over ?? false,
    system: options.system ?? "macos",
    monitor: monitorAnswers(),
  };
  await page.addInitScript(({ otherAgents, listedAgents, accounts, hasCodex, readStatus, initial, reads, pulse, load, agentProcessesRead, buildOutput, cleanUp, sessions: firstSessions, sessionsRead, tasks, inOwnTerminal, inOtherProject, goesOnAs, mostTerminals, goesOnInFolder, changes, ends, files, compared, output, asks: firstAsks, standings, talks, talkBefore, earlierTalks, talkSteps, refs, pictures, root, commandLines, over, system, monitor }: InitArgs) => {
    type Args = Record<string, unknown> & { on?: boolean };
    type Internals = { invoke: (command: string, args?: Args, options?: unknown) => Promise<unknown>; transformCallback?: unknown; unregisterCallback?: unknown };
    const state = { rows: initial, version: 1, activity: reads, activityVersion: 1, sessionStatus: sessionsRead, pulse, load, buildOutput };
    const calls = {
      asks: 0, forgets: 0, stopsAsked: [] as number[], pulseAsks: 0, pulsePauses: 0, loadSamples: 0,
      namesOn: null as boolean | null, pulseOn: null as boolean | null, loadOn: null as boolean | null, stepsOn: null as boolean | null,
      passes: [] as TalkPassInput[], typed: [] as { id: string; text: string }[], commandLines: [] as string[], sent: [] as string[], continued: [] as { task: string; message: string }[], invoked: [] as { command: string; args: string; atMs: number; hidden: boolean }[], answers: [] as { ask: string; answer: GivenAnswer }[], sends: [] as { terminal: string; id: string; text: string }[], stops: [] as string[], hiddenFrames: 0,
    };
    const target = window as unknown as Record<string, unknown>;
    const hidden = () => document.visibilityState !== "visible";
    // How the session-list read went, and what the page asked of the bridge.
    target.__workStatusInstalls = (id: string) => { otherAgents.find((agent) => agent.id === id)!.isHere = true; };
    target.__workStatusSessionRead = (status: AgentSessionsReadStatus) => { state.sessionStatus = status; };
    target.__workStatusSessionCalls = () => ({ asks: calls.asks, forgets: calls.forgets });
    target.__workStatusCalls = () => structuredClone(calls);
    target.__workStatusRows = (next: Row[]) => { state.rows = next; state.version += 1; };
    // Rows held back until `when` says so. While they wait every tick reads anew, so the page keeps its one-second watch.
    let held: { rows: Row[]; when: () => boolean } | null = null;
    let waits = 0;
    target.__workStatusRowsWhen = (rows: Row[], when: () => boolean) => { held = { rows, when }; };
    target.__workStatusActivity = (next: Activity) => { state.activity = next; state.activityVersion += 1; };
    target.__workStatusPulse = (next: FilePulseRead | null) => { state.pulse = next; };
    target.__workStatusLoad = (next: LoadAnswer | null) => { state.load = next; };
    target.__workStatusBuildOutput = (next: BuildOutputRead) => { state.buildOutput = next; };
    target.__workStatusMonitor = (next: Partial<MonitorAnswers>) => { Object.assign(monitor, next); };
    // What each Claude Code session says of itself, as the session-list read returns it.
    let sessions = firstSessions;
    target.__workStatusSessions = (next: AgentSessionRow[]) => { sessions = next; };
    let sessionsSaid = "";
    let sessionsSerial = 0;
    // A hidden page asks for no frame; one it asks for anyway is counted.
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback: FrameRequestCallback) => {
      if (hidden()) calls.hiddenFrames += 1;
      return frame(callback);
    };
    // The page is hidden or shown as macOS hides and shows the app's window.
    target.__workStatusHide = (on: boolean) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (on ? "hidden" : "visible") });
      Object.defineProperty(document, "hidden", { configurable: true, get: () => on });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    target.isTauri = true;

    /** Steps off, or an ask that did not ask for them (every screen but Running): no answer carries one. */
    const withoutSteps = (each: AgentSessionRow, asked: boolean): AgentSessionRow => {
      if (calls.stepsOn !== false && asked) return each;
      const { steps: _steps, ...rest } = each;
      const { subagents } = rest;
      if (!subagents) return rest;
      return { ...rest, subagents: { ...subagents, running: subagents.running.map(({ steps: _runSteps, task: _task, id: _id, ...run }) => run) } };
    };
    /**
     * A stand-in for Rust's reduction: the lead-in (`cd`, `export`) dropped, the first command left
     * shown as whole words, and a `git push` read for its remote and refspecs.
     */
    const commandLineOf = (command: string): CommandLineRead => {
      if (commandLines[command]) return { whole: true, ...structuredClone(commandLines[command]) };
      const parts = command.split("&&").map((part) => part.trim()).filter(Boolean);
      const shown = parts.find((part) => !/^(cd|export)\s/.test(part)) ?? parts.at(-1) ?? command;
      const words = shown.split(/\s+/).filter(Boolean);
      let push: { remote: string; refspecs: string[] } | null = null;
      if (words[0] === "git" && words[1] === "push") {
        const named = words.slice(2).filter((word) => !word.startsWith("-"));
        if (named.length > 0) push = { remote: named[0]!, refspecs: named.slice(1) };
      }
      // Whole only when one plain command is shown as sent: nothing dropped, cut or folded.
      const whole = parts.length === 1 && shown === command && !/[\n<>|;`$]/.test(command);
      return { line: { words, full: command, description: null, scriptLines: null, kind: null }, push, whole };
    };

    const cleanupItem = (branch: string, index: number, worktree = true) => ({
      key: `branch:${branch}`, branch, sha: `${(index + 10).toString(16)}c4e1f9a7b20d3`, worktree: worktree ? branch.replace("/", "-") : null, place: worktree ? `.claude/worktrees/${branch.replace("/", "-")}` : null, lastCommitAt: new Date((1_766_200_000 + index) * 1_000).toISOString(), isWithoutWork: false,
    });
    const cleanupPlan = (): CleanupPlan => ({
      stopId: "stop",
      baseBranch: "main",
      fetch: "fetched",
      fetchedAt: new Date(Date.now() - 4_000).toISOString(),
      remove: Array.from({ length: 11 }, (_, index) => cleanupItem(`feat/workarounds-lens-${String.fromCharCode(97 + index)}`, index, index !== 10)),
      kept: [
        { item: cleanupItem("refactor/timers-4", 20), reason: { kind: "in-other", branch: "integration/workarounds-lens" } },
        { item: cleanupItem("docs/workarounds-lens-d", 21), reason: { kind: "in-other", branch: "integration/workarounds-lens" } },
        { item: cleanupItem("integration/workarounds-lens", 22), reason: { kind: "uncommitted" } },
        { item: cleanupItem("docs/lens-experiment-posts", 23), reason: { kind: "not-seen-in-base" } },
        { item: cleanupItem("fix/landing-train", 24), reason: { kind: "terminal" } },
      ],
    });
    const nothingToSay: Omit<WorktreeActivity, "stamp" | "readAtMs"> = { commits: [], uncommitted: 0, latestFile: null, onBase: false, files: [], removedFiles: [], behind: 0, unpushed: 0, committedFiles: [], committedCount: 0, inBase: false, whole: true };

    /** As Rust: everything for a page that holds nothing, nothing for the serial it holds, else what the spec set. */
    const sinceSerial = <T extends { serial: number; whole: boolean }>(held: T, since: unknown, nothing: Partial<T>): T =>
      since === held.serial ? { ...held, whole: false, ...nothing } : since == null ? { ...held, whole: true } : held;

    /** The clear goes on, or is stopped, until the spec says how it ended. */
    let pressedStep: BuildOutputStep = "incremental";
    let pickedAmount: Amount | null = null;
    const clearing = (phase: "clearing" | "stopping", step?: BuildOutputStep) => {
      if (state.buildOutput.kind !== "offered") return;
      const pressed = step ?? state.buildOutput.clearing?.step;
      if (pressed) state.buildOutput = { ...state.buildOutput, clearing: { phase, step: pressed, clearId: "clear" } };
    };

    const waitFor = (ms: number) => new Promise<void>((next) => { setTimeout(next, ms); });
    const others = new Map((cleanUp?.others ?? []).map((each) => [each.path, { ...each, readAt: null as string | null }]));
    let clearsIn = "";
    const otherDisk = (path: string, readsFigure: boolean): BuildOutputRead | null => {
      const other = others.get(path);
      if (!other || state.buildOutput.kind !== "offered") return null;
      if (readsFigure) other.readAt = new Date().toISOString();
      const figure = other.readAt === null ? null : { incrementalBytes: 0, wholeProfileBytes: other.cacheBytes, hasOutput: other.cacheBytes > 0, worktrees: null, readAt: other.readAt, readingId: `of ${path}` };
      return { ...state.buildOutput, figure, isMeasuring: false, clearing: null, lastClear: null };
    };
    const clearOther = async (other: { cacheBytes: number; isRefused?: boolean }, tell: (step: Step<"build_output_clear">) => void): Promise<Became<"build_output_clear">[]> => {
      tell({ n: 0, became: null });
      await waitFor(cleanUp?.stepMs ?? 40);
      if (other.isRefused || state.buildOutput.kind !== "offered") return [{ kind: "not-done", failure: { code: "build-output-delete-failed", class: "not-now", retry: { kind: "ask" } } }];
      const freeBytes = state.buildOutput.freeBytes + other.cacheBytes;
      state.buildOutput = { ...state.buildOutput, freeBytes };
      other.cacheBytes = 0;
      return [{ kind: "done", did: { freeBytes, extent: "whole" } }];
    };
    let isRemovalStopped = false;
    const removeAsSaid = async ({ plan, removedBytes, removalHoldsAt, stepMs = 40 }: CleanUpFake, tell: (step: Step<"work_status_cleanup">) => void) => {
      const ends: Became<"work_status_cleanup">[] = [];
      for (const n of plan.remove.keys()) {
        if (isRemovalStopped) {
          const stopped = { kind: "not-done", failure: { code: "cleanup-stopped", class: "not-now", retry: { kind: "ask" } } } as const;
          tell({ n, became: stopped });
          ends.push(stopped);
          continue;
        }
        tell({ n, became: null });
        if (n === removalHoldsAt) return new Promise<never>(() => {});
        await waitFor(stepMs);
        const freeBeforeBytes = state.buildOutput.kind === "offered" ? state.buildOutput.freeBytes : 0;
        const freeAfterBytes = freeBeforeBytes + (removedBytes[n] ?? 0);
        if (state.buildOutput.kind === "offered") state.buildOutput = { ...state.buildOutput, freeBytes: freeAfterBytes };
        const became = { kind: "done", did: { left: "nothing", freeBeforeBytes, freeAfterBytes } } as const;
        tell({ n, became });
        ends.push(became);
      }
      return ends;
    };
    const clearAsSaid = async ({ worktreeIds, bytes, failsAt, holdsAt, stepMs = 40 }: CleanUpFake, tell: (step: Step<"build_output_clear">) => void) => {
      const ends: Became<"build_output_clear">[] = [];
      for (const [n, id] of worktreeIds.entries()) {
        if (state.buildOutput.kind !== "offered") break;
        if (state.buildOutput.clearing?.phase === "stopping") {
          const stopped: Became<"build_output_clear"> = { kind: "not-done", failure: { code: "build-output-stopped", class: "not-now", retry: { kind: "ask" } } };
          tell({ n, became: stopped });
          ends.push(stopped);
          continue;
        }
        tell({ n, became: null });
        if (n === holdsAt) return new Promise<never>(() => {});
        await waitFor(stepMs);
        const freeBytes = state.buildOutput.freeBytes + (id === failsAt ? 0 : bytes[n]!);
        state.buildOutput = { ...state.buildOutput, freeBytes };
        const became: Became<"build_output_clear"> = id === failsAt
          ? { kind: "not-done", failure: { code: "build-output-delete-failed", class: "not-now", retry: { kind: "ask" } } }
          : { kind: "done", did: { freeBytes, extent: "whole" } };
        tell({ n, became });
        ends.push(became);
      }
      if (state.buildOutput.kind === "offered") state.buildOutput = { ...state.buildOutput, clearing: null, figure: null };
      return ends;
    };

    /** Deleting a task and putting it back, as Rust changes its line. */
    let pressedTask = "";
    const onTask = ({ task }: { task: string }) => {
      pressedTask = task;
      return { shown: null };
    };
    const change = (task: string, patch: Partial<StartedTask>) => tasks.splice(tasks.findIndex(({ id }) => id === task), 1, { ...tasks.find(({ id }) => id === task)!, ...patch });
    let wantedTask = "";
    let letBe: readonly string[] = [];
    const acts: ActFakes = {
      ended_session_go_on: {
        offer: ({ task }) => {
          wantedTask = task;
          return { shown: null };
        },
        press: () => {
          const code = goesOnAs?.refused.shift();
          if (code !== undefined) return [{ kind: "not-done", failure: { code, class: "not-now", retry: { kind: "ask" } } }];
          if (goesOnInFolder !== null) {
            const terminal = `own-folder:${goesOnInFolder}-${ownTerminals.length + 1}`;
            ownTerminals.push(terminal);
            return [{ kind: "done", did: { kind: "in-own-folder", folder: goesOnInFolder, terminal } }];
          }
          tasks.push({ ...goesOnAs!.task, id: wantedTask });
          return [{ kind: "done", did: { kind: "in-a-terminal" } }];
        },
      },
      cut_off_tasks_let_be: {
        offer: (given) => {
          letBe = given.tasks;
          return { shown: null };
        },
        press: () => {
          for (const task of letBe) change(task, { cutOff: null });
          return letBe.map(() => ({ kind: "done" as const, did: null }));
        },
      },
      task_folder_tidy: {
        offer: (given) => ({ ...onTask(given), shown: { files: 5 } }),
        press: () => {
          change(pressedTask, { place: { is: "gone", branchIsThere: true }, tidied: { at: Date.now(), files: 5, name: "refs/atlas/held/sample" } });
          return [{ kind: "done", did: { kind: "whole" } }];
        },
      },
      task_folder_bring_back: {
        offer: onTask,
        press: () => {
          change(pressedTask, { place: null, tidied: null });
          return [{ kind: "done", did: { kind: "whole" } }];
        },
      },
      task_folder_let_go: {
        offer: onTask,
        press: () => {
          tasks.splice(tasks.findIndex(({ id }) => id === pressedTask), 1);
          return [{ kind: "done", did: "whole" }];
        },
      },
      work_status_cleanup: {
        offer: () => ({ shown: cleanUp?.found ?? cleanUp?.plan ?? cleanupPlan() }),
        // Three removed, the fourth removing, and the run holds there for a look.
        press: async (tell) => {
          if (cleanUp) return removeAsSaid(cleanUp, tell);
          const became = { kind: "done", did: { left: "nothing", freeBeforeBytes: null, freeAfterBytes: null } } as const;
          const steps = [0, 1, 2].flatMap((n) => [{ n, became: null }, { n, became }]);
          [...steps, { n: 3, became: null }].forEach((step, index) => setTimeout(() => tell(step), 20 * (index + 1)));
          return new Promise(() => {});
        },
      },
      build_output_rule_set: {
        offer: ({ amount }) => {
          pickedAmount = amount ?? null;
          return { shown: null };
        },
        press: () => {
          const { buildOutput } = state;
          if (buildOutput.kind === "offered" && buildOutput.rule) {
            const checkedAt = pickedAmount && new Date().toISOString();
            state.buildOutput = { ...buildOutput, rule: { ...buildOutput.rule, keepsFree: pickedAmount, checkedAt } };
          }
          return [{ kind: "done", did: { keepsFree: pickedAmount } }];
        },
      },
      work_status_cleanup_put_back: {
        offer: () => ({ shown: { keys: (cleanUp?.found ?? cleanUp?.plan ?? cleanupPlan()).remove.map(({ key }) => key).reverse() } }),
        press: () => (cleanUp?.found ?? cleanUp?.plan ?? cleanupPlan()).remove.map(() => ({ kind: "done", did: "whole" }) as const),
      },
      build_output_clear: {
        offer: ({ step, repositoryPath }) => {
          pressedStep = step;
          clearsIn = repositoryPath;
          const other = others.get(clearsIn);
          if (other?.isChanged) {
            other.isChanged = false;
            other.cacheBytes += 4_000_000_000;
            return { refused: { code: "build-output-reading-unknown", class: "changed", retry: { kind: "never" } } };
          }
          if (other) return { shown: { worktreeIds: ["main"], clearId: "clear" } };
          return { shown: { worktreeIds: cleanUp?.worktreeIds ?? [], clearId: "clear" } };
        },
        press: async (tell) => {
          const other = others.get(clearsIn);
          if (other) return clearOther(other, tell);
          clearing("clearing", pressedStep);
          if (cleanUp) return clearAsSaid(cleanUp, tell);
          return [{ kind: "done", did: { freeBytes: null, extent: "whole" } }];
        },
      },
      server_stop: {
        offer: ({ pid }) => {
          calls.stopsAsked.push(pid);
          return { shown: null };
        },
        press: () => {
          const { stop } = monitor;
          if (stop.kind === "unknown") return [{ kind: "unknown" }];
          if (stop.kind !== "not-stopped") return [{ kind: "done", did: structuredClone(stop) }];
          return [{ kind: "not-done", failure: { code: stop.code as "server-changed", class: "changed", retry: { kind: "never" } } }];
        },
      },
    };
    /** As Rust: a request goes once it is answered, and an answer that comes later finds nothing. */
    let asks = structuredClone(firstAsks);
    let endsAs: "done" | "failed" | "never" = "done";
    let asksTold: { item: (item: TaskAsksItem) => void } | null = null;
    const takeAsk = (id: string) => {
      const waited = asks.some((ask) => ask.id === id);
      asks = asks.filter((ask) => ask.id !== id);
      if (waited) asksTold?.item({ kind: "went", id });
      return waited;
    };
    target.__workStatusAsks = {
      came: (ask: TaskAsk) => {
        asks.push(ask);
        asksTold?.item({ kind: "came", ask });
      },
      went: takeAsk,
      stands: (standing: AgentStanding) => {
        standingOf[standing.terminal] = standing;
        asksTold?.item({ kind: "stands", standing });
      },
      endAs: (next: typeof endsAs) => { endsAs = next; },
    };
    const standingOf: Record<string, AgentStanding> = Object.fromEntries(standings.map((standing) => [standing.terminal, standing]));
    const talkTold: Record<string, (item: TaskTalkItem) => void> = {};
    const becameTalk = (terminal: string, now: TalkView, changes: TalkChange[]) => {
      talks[terminal] = now;
      for (const change of changes) talkTold[terminal]?.({ change });
    };
    target.__workStatusTalk = becameTalk;
    const notHeld = <Code extends string>(code: Code) => ({ refused: { code, class: "changed" as const, retry: { kind: "never" as const } } });
    const streams: StreamFakes = {
      task_talk: {
        open: ({ terminal }, tell) => {
          const talk = talks[terminal];
          if (!talk) return notHeld("task-talk-no-talk");
          talkTold[terminal] = tell.item;
          tell.snapshot({ talk: structuredClone(talk) });
          return undefined;
        },
      },
      task_asks: {
        open: (_, tell) => {
          asksTold = tell;
          tell.snapshot({ asks: structuredClone(asks), standings: Object.values(standingOf) });
        },
      },
    };
    /** Each frame has its place, as Rust numbers them. */
    const answerStream = (name: keyof StreamFakes, asked: { ask: string; input?: unknown; frames?: { onmessage: (frame: unknown) => void } }): unknown => {
      if (asked.ask !== "open") return asked.ask === "acknowledge" ? true : null;
      let at = 0;
      const send = (kind: "snapshot" | "item", body: unknown) => asked.frames!.onmessage({ kind, at: (at += 1), body });
      const { open } = streams[name] as { open: (input: unknown, tell: object) => unknown };
      return open(asked.input, { snapshot: (body: unknown) => send("snapshot", body), item: (body: unknown) => send("item", body), end: () => asked.frames!.onmessage({ kind: "end" }) }) ?? null;
    };
    let settling: { task: string; end: string; settled: SettledAs } | null = null;
    acts.task_end_settle = {
      offer: (given) => {
        settling = given;
        return { shown: null };
      },
      press: () => {
        const held = told.ends.find(({ task, came }) => task === settling!.task && came.id === settling!.end);
        if (!held) return [{ kind: "not-done", failure: { code: "task-end-settle-no-such-end", class: "changed", retry: { kind: "never" } } }];
        held.came.settled = settling!.settled;
        return [{ kind: "done", did: null }];
      },
    };
    acts.task_ask_answer = {
      offer: (given) => {
        calls.answers.push(given);
        return { shown: null };
      },
      press: () => {
        if (endsAs === "never") return new Promise(() => {});
        if (endsAs === "failed") return [{ kind: "not-done", failure: { code: "cannot-record", class: "outside", retry: { kind: "never" } } }] as never;
        const { ask } = calls.answers.at(-1)!;
        return takeAsk(ask) ? [{ kind: "done", did: null }] : [{ kind: "not-done", failure: { code: "task-ask-not-waiting", class: "changed", retry: { kind: "never" } } }];
      },
    };
    /** How the next message and the next stop end; a message is entered and a stop asked for by default. */
    const talkEnds: Required<TalkEnds> = { send: { kind: "done", did: { kind: "entered" } }, stop: { kind: "done", did: null }, pass: { kind: "done", did: "typed" } };
    target.__workStatusTalkEnds = (next: TalkEnds) => { Object.assign(talkEnds, next); };
    acts.talk_send = {
      offer: (given) => {
        calls.sends.push(given);
        return { shown: null };
      },
      press: () => (talkEnds.send === "never" ? new Promise(() => {}) : [talkEnds.send]),
    };
    let passHeld: Promise<void> = Promise.resolve();
    target.__workStatusHoldPass = () => { passHeld = new Promise((go) => { target.__workStatusLetPass = go; }); };
    acts.talk_pass = {
      offer: (given) => {
        calls.passes.push(given);
        return { shown: null };
      },
      press: async () => {
        await passHeld;
        const { terminal, id, intro, text, part } = calls.passes.at(-1)!;
        const talk = talks[terminal];
        if (talk && talkEnds.pass.kind === "done" && talk.sending?.id !== id) {
          const message = { id, text: `${intro}\n${part ?? text}`, state: { kind: "not-entered", why: "left-to-the-person" } } as const;
          becameTalk(terminal, { ...talk, sending: message }, [{ kind: "sending", message }]);
          output[terminal] = `${output[terminal] ?? ""}\r\n\u276f ${message.text.replaceAll("\n", "\r\n  ")}`;
        }
        return [talkEnds.pass];
      },
    };
    acts.talk_stop = {
      offer: ({ terminal }) => {
        calls.stops.push(terminal);
        return { shown: null };
      },
      press: () => (talkEnds.stop === "never" ? new Promise(() => {}) : [talkEnds.stop]),
    };
    const answerAct = (name: keyof ActFakes, asked: { ask?: string; input?: unknown; steps?: { onmessage: (step: unknown) => void } }): unknown => {
      const fake = acts[name] as { offer: (input: unknown) => object; press: (tell: (step: unknown) => void) => unknown };
      return asked.ask === "press" ? fake.press((step) => asked.steps?.onmessage(step)) : { act: name, id: `${name}-look`, ...fake.offer(asked.input) };
    };

    /** Those the page opened, each in a project's own folder: `own-folder:<path>-<number>`. */
    const ownTerminals: string[] = [];
    /** What Rust answers a read with, for the rows and figures the spec set. */
    const operations: OperationFakes = {
      task_ends: () => ({ ends: structuredClone(told.ends) }),
      task_earlier_talk: ({ task }) => ({ terminal: earlierTalks[task] ?? null }),
      // The masking itself is proven in Rust; here one made-up value stands for what it takes out.
      talk_part_shown: ({ part }) => ({ shown: part.includes("swordfish") ? part.replaceAll("swordfish", "••••") : null }),
      task_talk_before: ({ line }) => structuredClone(talkBefore[line]) ?? notHeld("task-talk-before-not-held"),
      task_talk_step: ({ step }) => structuredClone(talkSteps[step]) ?? notHeld("task-talk-step-not-held"),
      project_start: ({ folder }) => ({ kind: "read", project: { id: `own-folder:${String(folder)}`, folder, branch: "main", commands: [{ line: "pnpm dev", text: "vite" }], terminals: ownTerminals.filter((terminal) => terminal.startsWith(`own-folder:${String(folder)}-`)).map((terminal) => ({ terminal, isOnAccount: true })), isAccountUnknown: false } }),
      terminal_place: () => ({ kind: "read", branch: "main", commands: [{ line: "pnpm dev", text: "vite" }], checks: [{ line: "pnpm test", text: "vitest run" }, { line: "pnpm typecheck", text: "tsc --noEmit" }] }),
      terminal_ports: () => ({ ports: [3000] }),
      project_terminals: () => ({ terminals: ownTerminals.slice(0, 1).map((terminal) => ({ terminal, programs: inOwnTerminal })) }),
      tickets_list: () => ({ kind: "read", rows: [], stamp: "none", hasMore: false, isStillReading: false }) as never,
      tickets_stamp: () => ({ stamp: "none" }),
      started_work_places: () => ({ kind: "read", places: [] }),
      task_folder_facts: () => ({ uncommitted: { files: 3, named: { paths: ["README.md", "docs/install.md"], more: 1 } }, goes: { kind: "folder", ignored: { files: 2, named: { paths: [".DS_Store", "notes/draft.md"], more: 0 } } } }),
      task_branch_facts: () => ({ branch: { kind: "goes", tip: "a1b2c3", onlyHere: 2, isMadeHere: true }, heldOnly: 0 }),
      terminal_awaits_line: () => ({ awaits: true }),
      code_folder_refs: () => ({ kind: "read", refs: structuredClone(refs) }),
      rule_versions: () => ({ kind: "read", rules: { versions: [], next: 1, folder: { kind: "new" }, canBeUsedHere: true } }),
      new_task_agents: () => ({ agents: structuredClone(otherAgents) }),
      new_task_settings: ({ repositoryPath }) => ({
        kind: "read",
        settings: {
          file: "read", unreadable: [], prefix: null, place: { kept: null, beside: `${repositoryPath}-worktrees` },
          startingPoint: { kept: null, automatic: "origin/main", branches: refs.branches.map(({ name }) => ({ reference: `refs/heads/${name}`, name, isRemote: false })) },
        },
      }),
      build_output_read: ({ repositoryPath, readsFigure }) => otherDisk(repositoryPath, readsFigure) ?? structuredClone(state.buildOutput),
      work_status_cleanup_plan: () => cleanUp?.plan ?? cleanupPlan(),
      build_output_elsewhere: () => ({ repositories: [...others.keys()].map((path) => ({ path, name: path.split("/").at(-1)!, shownPath: path.replace("/Users/probe", "~"), isOnSameDisk: true })), hasMore: false }),
      build_output_rule_news: () => ({ isOn: false, shortFreeBytes: null, gainedBytes: 0 }),
      work_status_cleanup_stop: () => {
        isRemovalStopped = true;
        return null;
      },
      build_output_stop: () => {
        clearing("stopping");
        return null;
      },
      // No change was cut off by a stop of the app.
      acts_cut_off: () => [],
      work_status_fingerprint: () => {
        if (held?.when()) {
          state.rows = held.rows;
          state.version += 1;
          held = null;
        } else if (held) waits += 1;
        return `v${state.version}.${waits}`;
      },
      work_status_agent_sessions: (args) => {
        calls.asks += 1;
        // Names off: Rust keeps none, so no answer carries one.
        const listed = structuredClone(sessions).map((each) => withoutSteps(calls.namesOn === false ? { ...each, name: undefined } : each, args.steps));
        // Rust raises the serial when what it says changes, and leaves the rows out for the serial the page holds.
        const opened = inOtherProject && ownTerminals.find((terminal) => terminal.startsWith(`own-folder:${inOtherProject.folder}-`));
        const inTasks = opened ? [{ ...inOtherProject.session, worktreeId: opened }] : undefined;
        const said = JSON.stringify({ status: state.sessionStatus, rows: listed, inTasks });
        if (said !== sessionsSaid) {
          sessionsSaid = said;
          sessionsSerial += 1;
        }
        const answer = { status: state.sessionStatus, readSerial: sessionsSerial };
        return args.readSerial === sessionsSerial ? answer : { ...answer, rows: listed, inTasks };
      },
      work_status_command_line: ({ command }) => {
        calls.commandLines.push(command);
        return commandLineOf(command);
      },
      work_status_file_pulse: () => {
        calls.pulseAsks += 1;
        return structuredClone(state.pulse);
      },
      work_status_load: (args) => {
        calls.loadSamples += 1;
        // As Rust does: a session's figures come back only for a pid the page sent.
        const read = structuredClone(state.load);
        const sent = new Set((args.sessionPids ?? []).map(String));
        if (read && "sessions" in read) read.sessions = Object.fromEntries(Object.entries(read.sessions).filter(([pid]) => sent.has(pid)));
        return read;
      },
      project_picture: ({ repositoryPath }) => pictures[repositoryPath] ?? null,
      work_status_app_icon: () => ({ png: null }),
      airplay_settings_open: () => null,
      work_status_servers_ended: () => structuredClone(monitor.ended),
      work_status_ports_next: ({ worktreeIds }) => worktreeIds.map((worktreeId, n) => ({ worktreeId, port: 3001 + n })),
      work_status_ports_free: ({ ports }) => ports.map((port) => ({ port, state: state.load && "ports" in state.load && state.load.ports?.some((row) => row.ports.includes(port)) ? "taken" : "free" })),
      work_status_this_computer: () => {
        const { load } = state;
        if (system === "linux") return { kind: "unread", why: "no-source" };
        if (!load || !("sessions" in load) || load.mac === null) return { kind: "unread", why: "failed" };
        const { cpuCores, coreCount, memoryUsedBytes, memoryTotalBytes, pressure } = load.mac;
        return { kind: "read", cpuCores, coreCount, memoryUsedBytes, memoryTotalBytes, isMemoryShort: pressure !== "normal", ports: load.ports && new Set(load.ports.flatMap(({ ports }) => ports)).size };
      },
      work_status_step_trail: (args) => (calls.stepsOn === false || monitor.trail === null ? null : sinceSerial(monitor.trail, args.since, { hands: [], gone: [] })),
      work_status_last_words: ({ openedPid }) => (openedPid == null ? undefined : monitor.words?.[openedPid]) ?? { kind: "not-read" },
      work_status_activity_stamps: () => Object.fromEntries(Object.keys(state.activity).map((id) => [id, `s${state.activityVersion}`])),
      work_status_activity: ({ worktreeId }) => {
        const read = state.activity[worktreeId];
        return read ? { stamp: `s${state.activityVersion}`, readAtMs: Date.now(), ...nothingToSay, ...structuredClone(read) } : null;
      },
      work_status_read: () => ({ status: readStatus, root, repository: root.split("/").at(-1)!, host: "github.com", hasRemote: true, baseBranch: "main", agentProcessesRead, loadRead: state.load && typeof state.load === "object" && "kind" in state.load ? state.load : system === "linux" ? { kind: "unknown", why: "no-source" } : { kind: "known" }, worktrees: readStatus === "ready" ? structuredClone(state.rows) : [], whole: true }),
    };

    /** What the Work screen asks while it only stands there: a spec that starts or ends a task needs an answer of its own. */
    const told = { changes, files, compared, ends };
    target.__workStatusTold = (next: Partial<typeof told>) => { Object.assign(told, next); };
    const reportRequest = "When the work is over, end your last message with these four headings, in English exactly as here: `Did:`, `Decided:`, `Left out:`, `Not checked:`. Under each write a short list in the language of this message: what you did, what you decided for me, what I asked for that you left out and why, and what you did not check. Write `- None` where there is nothing. Put the name of a file in backticks.";
    const startedWork: Record<string, (args: Args) => unknown> = {
      started_work_list: () => ({ is: "done", value: structuredClone(tasks) }),
      started_work_lost: () => ({ is: "done", value: [] }),
      started_work_end: ({ task }) => {
        const { terminals } = tasks.find(({ id }) => id === task)!;
        change(String(task), { terminals: terminals.map((terminal) => ({ ...terminal, isRunning: false, agent: terminal.agent && { is: "ended", status: 0 } })), canContinue: true });
        return { is: "done", value: { is: "over", stillRun: 0 } };
      },
      // The first task again, as what was asked for; a page without one has nothing to make it of.
      started_work_start: ({ task, branch, agent: codex, otherAgent }) => {
        const like = tasks[0]!;
        const agent = otherAgents.find(({ id }) => id === otherAgent);
        const name = String(branch ?? "feat/started");
        const started = { ...structuredClone(like), id: String(task), name, branch: name, folder: `${like.folder}-started`, startedAt: Date.now(), program: String(otherAgent ?? codex ?? "claude"), otherAgent: agent ? { ...agent, opened: { at: Date.now(), hasWords: true } } : null, terminals: [{ id: `started-${String(task)}`, kind: "agent" as const, isRunning: true, agent: { is: "running" as const }, told: otherAgent ? { state: null, since: null, drewAt: null } : null }] };
        tasks.push(started);
        return { is: "started", task: started };
      },
      started_work_continue: async ({ task, message }) => {
        calls.continued.push({ task: String(task), message: String(message) });
        await target.__workStatusContinueWaits;
        const open = tasks.flatMap(({ terminals }) => terminals).filter(({ isRunning }) => isRunning).length;
        if (mostTerminals !== null && open >= mostTerminals) return { is: "refused", why: { is: "tooManyTerminals", most: mostTerminals } };
        const terminal = `again-${String(task)}`;
        change(String(task), { terminals: [{ id: terminal, kind: "agent", isRunning: true, agent: { is: "running" }, told: null }], canContinue: false, cutOff: null, fromEarlierRun: null });
        return { is: "done", value: terminal };
      },
      started_work_open_terminal: ({ task }) => {
        const id = `${String(task)}-${ownTerminals.length + 1}`;
        ownTerminals.push(id);
        return { is: "done", value: id };
      },
      started_work_changes: () => structuredClone(told.changes),
      started_work_file: ({ path }) => structuredClone(told.files[String(path)]) ?? new Promise(() => undefined),
      worktree_file_compare: ({ path }) => structuredClone(told.compared[String(path)]) ?? new Promise(() => undefined),
      started_work_preview: ({ branch, message, goesOnWith }) => {
        const there = refs.branches.find(({ name }) => goesOnWith === `refs/heads/${name}`);
        const isRemoteOnly = String(goesOnWith ?? "").startsWith("refs/remotes/");
        const named = branch ?? (String(message).trim().replace(/[.!?]+$/, "").split(/\s+/).slice(0, 5).join("-") || "work-1");
        const name = goesOnWith ? String(goesOnWith).replace(/^refs\/(heads|remotes\/[^/]+)\//, "") : String(named);
        const isTaken = !goesOnWith && refs.branches.some((each) => each.name === name);
        return {
          is: "would", branch: name, folder: there?.openIn ?? `${root}-worktrees/${name.replaceAll("/", "-")}`, leftOut: "nothing", baseGone: null, settingsFile: "read", unreadable: [],
          problem: isTaken ? { is: "nameTaken", name, free: `${name}-2` } : null,
          makes: there?.openIn ? "nothing" : there ? "worktree" : isRemoteOnly ? "followingBranchAndWorktree" : "branchAndWorktree",
          uncommitted: there?.openIn ? (Object.entries(state.activity).find(([id]) => id === there.openInWorktreeId)?.[1]?.uncommitted ?? null) : null,
          reportRequest: /^\s*(\/|$)/.test(String(message)) ? null : reportRequest,
          agentMissing: false,
          from: { name: "origin/main", isRemote: true, commit: "a".repeat(40), committedAt: Date.now() - 3_600_000, fetchedAt: Date.now() - 60_000 },
        };
      },
      terminal_attach: ({ id, output: channel }) => {
        const wrote = output[String(id)];
        if (wrote !== undefined) (channel as { onmessage: (bytes: ArrayBuffer) => void }).onmessage(new TextEncoder().encode(wrote).buffer);
        return { attach: 1, cols: 100, rows: 30 };
      },
      git_fetch_code_folder: () => true,
      terminal_write: (given) => {
        calls.typed.push(given as { id: string; text: string });
        return null;
      },
      // Asked some seconds after a program began, so only a slow run gets here.
      terminal_runs_program: () => true,
      terminal_detach: () => null,
      terminal_resize: () => null,
      terminal_drawn: () => null,
      // Whether quitting must ask here first, for terminals that run and words not sent.
      quit_words_held: () => null,
    };

    /** Work status's own answer, or `undefined` for a command it leaves to the stub below. */
    const workStatusAnswer = (command: string, args: Args): Promise<unknown> | undefined => {
      const answer = (value: unknown) => new Promise((resolve, reject) => setTimeout(() => {
        if (typeof value === "object" && value !== null && "refused" in value) reject(value.refused);
        else resolve(value);
      }, 60));
      // Where no conversation or request is told here, they are those of the stub below.
      if (over && command.startsWith("task_talk") && Object.keys(talks).length === 0) return undefined;
      if (over && command.startsWith("task_ask_") && asks.length === 0) return undefined;
      if (Object.hasOwn(streams, command)) return answer(answerStream(command as keyof StreamFakes, args as unknown as Parameters<typeof answerStream>[1]));
      if (Object.hasOwn(startedWork, command)) return answer(startedWork[command]!(args));
      // The menu bar's choice, told on every screen.
      if (command === "plan_use_set_read") return answer(null);
      if (command === "agent_accounts_list") return answer({ is: "done", value: { accounts, chosen: { is: "account", id: "computer", isOwn: false } } });
      if (!command.startsWith("work_status_") && !Object.hasOwn(operations, command) && !Object.hasOwn(acts, command) && command !== "pick_source_directory") return undefined;
      calls.sent.push(JSON.stringify(args ?? {}));
      if (Object.hasOwn(acts, command)) return answer(answerAct(command as keyof ActFakes, args as Parameters<typeof answerAct>[1]));
      if (Object.hasOwn(operations, command)) return answer((operations as Record<string, (input: unknown) => unknown>)[command]!(args));
      if (command === "pick_source_directory") return answer(root);
      if (command === "work_status_set_agent_sessions_read") {
        if (!args.on) calls.forgets += 1;
        return answer(null);
      }
      if (command === "work_status_set_session_names") {
        calls.namesOn = Boolean(args.on);
        return answer(null);
      }
      if (command === "work_status_set_steps_read") {
        calls.stepsOn = Boolean(args.on);
        return answer(null);
      }
      if (command === "work_status_pause_file_pulse") {
        calls.pulsePauses += 1;
        return answer(null);
      }
      if (command === "work_status_set_file_pulse") {
        calls.pulseOn = Boolean(args.on);
        return answer(null);
      }
      if (command === "work_status_set_load") {
        if (args.of === "work") calls.loadOn = Boolean(args.on);
        return answer(null);
      }
      return Promise.reject(new Error(`unstubbed native command: ${command}`));
    };
    const record = (command: string, args: Args = {}) => {
      let json: string;
      try {
        json = JSON.stringify(args ?? {});
      } catch {
        json = "{}";
      }
      calls.invoked.push({ command, args: json, atMs: Date.now(), hidden: hidden() });
    };

    if (!over) {
      target.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
      let callbacks = 0;
      target.__TAURI_INTERNALS__ = {
        // Each stream is told by its own number, as in the app.
        transformCallback: () => (callbacks += 1),
        // A stream that ended gives its channel back.
        unregisterCallback: () => undefined,
        invoke(command: string, args: Args = {}) {
          record(command, args);
          const answered = workStatusAnswer(command, args);
          if (answered) return answered;
          const answer = (value: unknown) => new Promise(resolve => setTimeout(() => resolve(value), 60));
          // The shell listens for a pressed install link on every page; none is pressed here.
          if (command === "plugin:event|listen") return answer(1);
          if (command === "plugin:event|unlisten") return answer(null);
          if (command === "take_install_link") return answer(null);
          // What Monitor asks when no session is on the page: this computer has Claude Code.
          if (command === "acp_detect_runtimes") return answer(listedAgents.map((agent) => (agent.id === "codex-acp" && hasCodex ? { ...agent, cliPath: "/usr/local/bin/codex" } : agent)));
          // This page draws no map; a layout is refused as outside the app, with the client's code.
          if (command === "open_vault_layout") return Promise.reject("no-runtime");
          return Promise.reject(new Error(`unstubbed native command: ${command}`));
        },
      };
      return;
    }
    // Over another stub: its internals are in place once every init script has run.
    const wrap = () => {
      const internals = target.__TAURI_INTERNALS__ as (Internals & { __workStatusOver?: boolean }) | undefined;
      if (!internals || internals.__workStatusOver) return;
      const below = internals.invoke.bind(internals);
      internals.__workStatusOver = true;
      internals.invoke = (command: string, args: Args = {}, options?: unknown) => {
        record(command, args);
        // Of the map and the tickets the stub below knows more, where it knows anything.
        if (/^(tickets_|started_work_places$)/.test(command)) return below(command, args, options).catch(() => workStatusAnswer(command, args));
        return workStatusAnswer(command, args) ?? below(command, args, options);
      };
    };
    setTimeout(wrap, 0);
    document.addEventListener("DOMContentLoaded", wrap, { once: true });
  }, args);
  if (options.over) return;
  await answerWithoutMacHand(page);
  await answerWithoutAutoPull(page);
  await pickedFolderOpens(page);
}

/** Chooses another folder for a new task, on the page it starts on. */
export async function chooseOtherFolder(page: Page): Promise<void> {
  await page.getByTestId("work-new").click();
  await page.getByTestId("work-status-choose").click();
  await page.getByRole("option", { name: "Choose another folder" }).click();
}

export async function openWorkStatus(page: Page, rows: Row[], activity: Activity = {}, options: OpenOptions = {}) {
  await seedFirstRunSeen(page);
  await installWorkStatusBridge(page, rows, activity, options);
  await page.setViewportSize({ width: options.width ?? 1920, height: options.height ?? 1080 });
  await page.goto(`/${options.locale ?? "en"}/work-status/${options.view === "worktrees" ? "?view=worktrees" : ""}`);
  // Where a work was started before, Work stands in its repository by itself.
  if ((options.tasks?.length ?? 0) === 0) await page.getByTestId("work-status-choose").click();
  // Tasks stand in a list before a folder is chosen too; only a folder's own Work tells the bar how many worktrees it has.
  if (options.view !== "worktrees" && (options.readStatus ?? "ready") === "ready" && options.agentProcessesRead?.kind !== "unknown") await expect(page.getByTestId("work-worktrees")).toHaveAttribute("title", /\d/);
  if (options.view === "resources" || options.view === "chart") await openView(page, options.view);
  // The list holds its rows still while the pointer is in it, and the button just pressed stood where it now draws.
  await page.mouse.move(0, 0);
}

/** Opens what the bar at the foot of the window leads to: the worktrees, the panel of this computer over Work, or from it its page, with the chart. */
export async function openView(page: Page, view: "chart" | "resources" | "worktrees") {
  if (view === "worktrees") {
    // Where this computer is not read, nothing leads to it.
    if ((await page.locator('[data-testid="work-computer"][aria-expanded="true"]').count()) > 0) await page.keyboard.press("Escape");
    const trees = page.getByTestId("work-worktrees");
    // Pressed again, the place that is open gives way to the work.
    if ((await trees.getAttribute("aria-current")) !== "page") await trees.click();
    await expect(trees).toHaveAttribute("aria-current", "page");
    return;
  }
  const isOnPage = (await page.getByTestId("this-computer").count()) > 0;
  if (view === "chart" && isOnPage) return page.getByTestId("computer-views").getByRole("tab").first().click();
  // Over its own page the panel does not stand.
  if (isOnPage) await page.getByTestId("app-nav-rail-item-workStatus").click();
  await expect(page.getByTestId("this-computer")).toHaveCount(0);
  const computer = page.getByTestId("work-computer");
  if ((await computer.getAttribute("aria-expanded")) !== "true") await computer.click();
  await expect(page.getByTestId("monitor-resources")).toBeVisible();
  if (view !== "chart") return;
  await page.getByTestId("monitor-see-all").click();
  await page.getByTestId("computer-views").getByRole("tab").first().click();
}

export const setRows = (page: Page, next: Row[]) =>
  page.evaluate((rows) => (window as unknown as { __workStatusRows: (rows: unknown[]) => void }).__workStatusRows(rows), next);

export const setSessions = (page: Page, next: AgentSessionRow[]) =>
  page.evaluate((rows) => (window as unknown as { __workStatusSessions: (rows: unknown[]) => void }).__workStatusSessions(rows), next);

/** What the reads of changes and of files answer from now on. */
export const setTold = (page: Page, next: { changes?: StartedWorkChangesOutput; files?: Record<string, StartedWorkFileOutput>; ends?: TaskEnd[] }) =>
  page.evaluate((answers) => (window as unknown as { __workStatusTold: (answers: unknown) => void }).__workStatusTold(answers), next);

/** How a message or a stop handed over ends; `never`: it stays under way. */
type TalkEnds = { send?: Became<"talk_send"> | "never"; stop?: Became<"talk_stop"> | "never"; pass?: Became<"talk_pass"> };
export const talkEnds = (page: Page, next: TalkEnds) => page.evaluate((ends) => (window as unknown as { __workStatusTalkEnds: (next: TalkEnds) => void }).__workStatusTalkEnds(ends), next);
export const notDone = <Code extends string>(code: Code) => ({ kind: "not-done" as const, failure: { code, class: "changed" as const, retry: { kind: "never" as const } } });

type AsksHook = { came: (ask: TaskAsk) => void; stands: (standing: AgentStanding) => void; went: (id: string) => boolean; endAs: (next: "done" | "failed" | "never") => void };
/** An agent asks now; the request went without an answer from the page; or how the next answers end. */
export const askNow = (page: Page, ask: TaskAsk) => page.evaluate((each) => (window as unknown as { __workStatusAsks: AsksHook }).__workStatusAsks.came(each), ask);
/** How the agent of a terminal stands now, told apart from its conversation. */
export const standsNow = (page: Page, standing: AgentStanding) => page.evaluate((each) => (window as unknown as { __workStatusAsks: AsksHook }).__workStatusAsks.stands(each), standing);
export const askWent = (page: Page, id: string) => page.evaluate((each) => (window as unknown as { __workStatusAsks: AsksHook }).__workStatusAsks.went(each), id);
export const answersEnd = (page: Page, as: "done" | "failed" | "never") => page.evaluate((each) => (window as unknown as { __workStatusAsks: AsksHook }).__workStatusAsks.endAs(each), as);

/** Words that are passed on stand there only once what this gives is called. */
export async function holdPass(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(() => (window as unknown as { __workStatusHoldPass: () => void }).__workStatusHoldPass());
  return () => page.evaluate(() => (window as unknown as { __workStatusLetPass: () => void }).__workStatusLetPass());
}

/** The conversation of a terminal is `now` after `changes`, which a page that reads it hears one by one. */
export const talkBecame = (page: Page, terminal: string, now: TalkView, changes: TalkChange[]) =>
  page.evaluate(([where, view, items]) => (window as unknown as { __workStatusTalk: (terminal: string, now: TalkView, changes: TalkChange[]) => void }).__workStatusTalk(where, view, items), [terminal, now, changes] as const);

export const setActivity = (page: Page, next: Activity) =>
  page.evaluate((reads) => (window as unknown as { __workStatusActivity: (reads: Activity) => void }).__workStatusActivity(reads), next);

export const setPulse = (page: Page, next: FilePulseRead | null) =>
  page.evaluate((pulse) => (window as unknown as { __workStatusPulse: (pulse: unknown) => void }).__workStatusPulse(pulse), next);

export const setLoad = (page: Page, next: LoadAnswer | null) =>
  page.evaluate((load) => (window as unknown as { __workStatusLoad: (load: unknown) => void }).__workStatusLoad(load), next);

/** What `build_output_read` answers from now on, one of `buildOutputAnswers`. */
export const setBuildOutput = (page: Page, next: BuildOutputRead) =>
  page.evaluate((answer) => (window as unknown as { __workStatusBuildOutput: (answer: BuildOutputRead) => void }).__workStatusBuildOutput(answer), next);

const setMonitor = (page: Page, next: Partial<MonitorAnswers>) =>
  page.evaluate((answers) => (window as unknown as { __workStatusMonitor: (answers: Partial<MonitorAnswers>) => void }).__workStatusMonitor(answers), next);

/** The step trail from the next ask on, as given to a page that holds another serial; raise `serial` with each change. */
export const setTrail = (page: Page, trail: StepTrailRead | null) => setMonitor(page, { trail });

/** What every stop answers from now on; `null`: not now, nothing was sent. */
/** What an opened session's file says from now on, by its process. */
export const setWords = (page: Page, words: Record<number, LastWords>) => setMonitor(page, { words });

export const setStop = (page: Page, stop: ServerStop) => setMonitor(page, { stop });

export const setEnded = (page: Page, ended: ServerEnded[]) => setMonitor(page, { ended });

/** Hides or shows the page as macOS hides and shows the app's window. */
export const setHidden = (page: Page, on: boolean) =>
  page.evaluate((hide) => (window as unknown as { __workStatusHide: (on: boolean) => void }).__workStatusHide(hide), on);

/** The Atlas conversation under this bridge asks to run `command` in `cwd`; the request's id. */
export function askCommand(page: Page, command: string, cwd: string | null): string {
  const id = `running-ask-${agentsOf(page).nextAsk()}`;
  agentsOf(page).now.asks(id, { kind: "command", command, description: null, inBackground: false, limitMs: null, others: [] }, { tool: "Bash", elsewhere: cwd });
  return id;
}

/** The inputs `name` was asked with, in order. */
export const askedOf = async <Name extends keyof Operations>(page: Page, name: Name) =>
  (await bridgeCalls(page)).invoked.filter(({ command }) => command === name).map(({ args }) => JSON.parse(args) as Operations[Name]["input"]);


/** Fails each test of the calling `describe` that logs a console error or warning the page did not expect. */
export function failOnConsoleNoise() {
  const noise: string[] = [];
  test.beforeEach(({ page }) => {
    noise.length = 0;
    page.on("console", (message) => { if (message.type() === "error" || message.type() === "warning") noise.push(`${message.type()}: ${message.text()}`); });
    page.on("pageerror", (error) => noise.push(`pageerror: ${error.message}`));
  });
  test.afterEach(() => {
    // The driver's own performance note: Chromium says it where it draws a WebGL canvas without a graphics card, as CI does. The app reads pixels only when a test asks.
    // xterm says how late its idle work ran, which is how busy the computer was.
    const expected = /task queue exceeded allotted deadline by \d+ms|was preloaded using link preload but not used|You have Reduced Motion enabled|GL Driver Message \(OpenGL, Performance, [^)]*\): GPU stall due to ReadPixels/;
    expect(noise.filter((text) => !expected.test(text)), "console errors and warnings").toEqual([]);
  });
}

export const bridgeCalls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __workStatusCalls: () => BridgeCalls }).__workStatusCalls());

/** What the page sent for one operation, in order. */
export const sentTo = async (page: Page, operation: keyof Operations | keyof Acts) =>
  (await bridgeCalls(page)).invoked.filter(({ command }) => command === operation).map(({ args }) => JSON.parse(args) as unknown);

// ---------------------------------------------------------------- picture D

/** A step as Rust reads it from a session's records, its times seconds before `nowMs`. */
export interface StepFixture {
  tool?: string;
  words: string[];
  full?: string | null;
  description?: string | null;
  scriptLines?: number | null;
  kind?: StepKind | null;
  /** Seconds before now it began. */
  startedAgoS: number;
  /** Seconds before now it ended; `null` while it runs. */
  endedAgoS: number | null;
  failed?: boolean;
}

export const stepAt = (nowMs: number, step: StepFixture): AgentStep => {
  const tool = step.tool ?? "Bash";
  return {
    tool,
    line: {
      words: step.words,
      full: step.full === undefined ? (tool === "Bash" ? step.words.join(" ") : null) : step.full,
      description: step.description ?? null,
      scriptLines: step.scriptLines ?? null,
      kind: step.kind ?? null,
    },
    startedAtMs: nowMs - step.startedAgoS * 1000,
    endedAtMs: step.endedAgoS === null ? null : nowMs - step.endedAgoS * 1000,
    failed: step.failed ?? false,
  };
};

export const stepsAt = (nowMs: number, recent: StepFixture[], extra: { background?: StepFixture[]; question?: string | null; contextTokens?: number | null } = {}): AgentSteps => ({
  recent: recent.map((step) => stepAt(nowMs, step)),
  background: (extra.background ?? []).map((step) => stepAt(nowMs, step)),
  question: extra.question ?? null,
  contextTokens: extra.contextTokens ?? null,
});

/**
 * Two times every lane of picture D has a finished step at, so a spec can find one fact in every
 * lane and measure its x: ten and five minutes before now, each thirty seconds long.
 */
export const SYNC_AGO_S = [600, 300] as const;
const SYNC_LENGTH_S = 30;
const syncSteps = (words: string[]): StepFixture[] =>
  SYNC_AGO_S.map((ago) => ({ words, startedAgoS: ago, endedAgoS: ago - SYNC_LENGTH_S }));

export interface SubagentFixture {
  number: number;
  /** Under which its conversation tells its steps. */
  id?: string;
  task: string;
  /** Steps, oldest first; the last runs when its `endedAgoS` is `null`. */
  steps: StepFixture[];
  startedAgoS: number;
}

export const subagentAt = (nowMs: number, run: SubagentFixture): SubagentRun => {
  const recent = run.steps.map((step) => stepAt(nowMs, step));
  const last = recent.at(-1);
  return {
    type: "general-purpose",
    model: "claude-opus",
    worktreeId: null,
    startedAtMs: nowMs - run.startedAgoS * 1000,
    lastRecordAtMs: last ? (last.endedAtMs ?? last.startedAtMs) : null,
    toolUses: [],
    number: run.number,
    ...(run.id === undefined ? null : { id: run.id }),
    task: run.task,
    steps: { recent, background: [], question: null, contextTokens: null },
  };
};

const GB = 1024 ** 3;
const MB = 1024 ** 2;
export const loadGroup = (tool: LoadGroup["tool"], count: number, memoryBytes: number, cpuCores: number | null): LoadGroup => ({ tool, count, memoryBytes, cpuCores });

/** The waiting agent's worktree and command, as picture D draws them. */
export const PUSH_BRANCH = "fix/session-list-config-homes";
export const PUSH_COMMAND = `git push -u origin ${PUSH_BRANCH}`;

/** The agents of picture D by their program's pid; the Atlas conversation's is its adapter's. */
export const PICTURE_D_PIDS = { asks: 201, quiet: 202, rustMove: 203, mcpCleanup: 204, finished: 205, atlas: 401 } as const;

export interface PictureD {
  rows: Row[];
  activity: Activity;
  sessions: AgentSessionRow[];
  load: LoadRead;
  pulse: FilePulseRead;
  /** The waiting agent's worktree folder: an Atlas conversation's command runs there. */
  pushFolder: string;
}

/**
 * Picture D's data: five agents, one waiting on `git push -u origin fix/session-list-config-homes`
 * with two commits not on a remote and three files not committed, one quiet, two at work with
 * fourteen subagents between them (five under one lead, nine folded under another), one finished,
 * and fifteen worktrees with the main checkout, six of them merged.
 *
 * `asks: "atlas"`: the waiting agent is an Atlas conversation, whose request the spec raises with
 * `askCommand`; its worktree holds the conversation's adapter and no Claude Code session.
 * `asks: "outside"`: it is Claude Code waiting for approval in iTerm, its open step the push.
 */
export function pictureD(nowMs: number, options: { asks: "atlas" | "outside"; root?: string }): PictureD {
  const root = options.root ?? REPO_ROOT;
  const nowS = Math.floor(nowMs / 1000);
  const pids = PICTURE_D_PIDS;
  const at = (pid: number, agoS: number, terminal: TerminalProgram | null): WorktreeProcess => ({ pid, tool: "claudeCode", startedAt: nowS - agoS, standsHere: true, terminal });
  const agentRow = (branch: string, pid: number, agoS: number, terminal: TerminalProgram | null = "ghostty") =>
    row(branch, { lastCommitAt: nowS - 900, agentProcesses: [at(pid, agoS, terminal)] }, root);

  const asksRow = options.asks === "atlas"
    ? row(PUSH_BRANCH, { lastCommitAt: nowS - 300, agentProcesses: [{ ...at(pids.atlas, 0, null), startedAt: null }] }, root)
    : agentRow(PUSH_BRANCH, pids.asks, 41_828, "iterm");
  const rows: Row[] = [
    mainRow(root),
    asksRow,
    agentRow("feat/obsidian-import", pids.quiet, 1_794),
    agentRow("feat/rust-map-layout", pids.rustMove, 73_884),
    agentRow("feat/mcp-tool-cleanup", pids.mcpCleanup, 7_482),
    agentRow("fix/release-map-check", pids.finished, 4_739, "terminal"),
    ...["docs/landing-copy", "feat/library-collections", "fix/rail-badge", "refactor/load-groups", "docs/cleanup-notes", "chore/fixtures-trim"].map((branch) =>
      row(branch, { standing: "merged", ahead: 0, lastCommitAt: nowS - 86_400 }, root)),
    ...["feat/search-narrowing", "fix/reopen-where-left", "docs/storefront-lines"].map((branch) => row(branch, { lastCommitAt: nowS - 7_200 }, root)),
  ];

  const idOf = (branch: string) => branch.replace(/[^a-z0-9]+/gi, "-");
  const files = (names: string[], agoS: number) => names.map((path, index) => ({ path, changedAt: nowS - agoS - index * 30, isNew: false }));
  const activity: Activity = {
    [idOf(PUSH_BRANCH)]: {
      commits: [{ hash: "a1b2c3d", subject: "fix(work-status): read config homes per session", at: nowS - 300 }, { hash: "b2c3d4e", subject: "test(work-status): cover a moved config home", at: nowS - 500 }],
      uncommitted: 3, latestFile: "src/shared/lib/work-status/sessions.ts", onBase: false,
      files: files(["src/shared/lib/work-status/sessions.ts", "src-tauri/crates/session-reading/src/agent_sessions.rs", "docs/features/work-status.md"], 260),
      unpushed: 2, behind: 0, committedFiles: ["src-tauri/crates/session-reading/src/agent_sessions.rs", "src/shared/lib/work-status/sessions.test.ts"], committedCount: 2,
    },
    "feat-obsidian-import": { commits: [], uncommitted: 2, latestFile: "messages/en/metadata.json", onBase: false, files: files(["messages/en/metadata.json", "messages/ko/metadata.json"], 760) },
    "feat-rust-map-layout": { commits: [], uncommitted: 6, latestFile: "src-tauri/src/map_layout/mod.rs", onBase: false, files: files(["src-tauri/src/map_layout/mod.rs", "src-tauri/src/map_layout/screen_source.rs", "src-tauri/src/map_layout/body_findings.rs", "src/widgets/ontology-map/layout.ts", "src/widgets/ontology-map/layout.test.ts", "docs/specs/2026-12-15-map-in-rust.md"], 20) },
    "feat-mcp-tool-cleanup": { commits: [], uncommitted: 4, latestFile: "mcp/src/tools/write.ts", onBase: false, files: files(["mcp/src/tools/write.ts", "mcp/src/tools/read.ts", "mcp/README.md", "mcp/goldens/write.json"], 40) },
    "fix-release-map-check": {
      commits: [{ hash: "c3d4e5f", subject: "fix(release): check the map before a cut", at: nowS - 1_600 }],
      uncommitted: 4, latestFile: "tests/e2e/map-documents-view.spec.ts", onBase: false,
      files: files(["tests/e2e/map-documents-view.spec.ts", "vitest.config.ts", "scripts/release/check-map.mjs", "docs/DEVELOPMENT-CHECKS.md"], 1_580),
    },
  };

  const rustMove = [
    { number: 5, task: "Build the map check's rules in Rust", open: ["cat", ">", "mod.rs"], full: "cat > $S/mod.rs <<'EOF'" },
    { number: 6, task: "Move the screen source reader", open: ["cat", ">", "screen_source.rs"], full: "cat > $S/screen_source.rs <<'EOF'" },
    { number: 7, task: "Read the body findings", open: ["sed", "-n", "1,470p", "…/body_findings.rs"], full: "sed -n 1,470p src-tauri/src/map_layout/body_findings.rs" },
    { number: 8, task: "Count layout passes", open: ["python3"], full: "python3 - <<'EOF'", scriptLines: 42 },
    { number: 9, task: "Compare the moved functions", open: ["git", "diff", "-U0", "$B", "HEAD", "--", "$f"], full: "git diff -U0 $B HEAD -- $f" },
  ].map((run, index) => subagentAt(nowMs, {
    number: run.number,
    task: run.task,
    startedAgoS: 700 - index * 20,
    steps: [
      ...syncSteps(["cargo", "check", "-p", "map-layout"]),
      { words: ["rg", "-n", "fn layout", "src-tauri"], startedAgoS: 120 - index * 5, endedAgoS: 118 - index * 5 },
      { words: run.open, full: run.full, scriptLines: run.scriptLines ?? null, startedAgoS: 40 - index * 4, endedAgoS: null },
    ],
  }));
  const tasks = ["Bring back hidden labels", "Windows edit detection", "Write tool goldens", "Read tool goldens", "Review the write contract", "Trim the README", "Check the tool list", "Rename a parameter", "Count tool calls"];
  const mcpCleanup = tasks.map((task, index) => subagentAt(nowMs, {
    number: 10 + index,
    task,
    startedAgoS: 1_200 - index * 30,
    steps: [
      ...syncSteps(["pnpm", "exec", "vitest", "run", "mcp"]),
      index === 0
        ? { words: ["pnpm", "mcp:differential", "--", "--goldens=write"], kind: "test", startedAgoS: 250, endedAgoS: null }
        : { words: ["pnpm", "exec", "vitest", "run", `mcp/src/tools/t${index}.test.ts`], kind: "test", startedAgoS: 30 - index * 2, endedAgoS: null },
    ],
  }));

  const asksSession: AgentSessionRow = {
    worktreeId: idOf(PUSH_BRANCH), pid: pids.asks, state: "waitingApproval", name: "Session list read", model: "claude-opus",
    subagents: { status: "read", running: [], unknown: 0 },
    steps: stepsAt(nowMs, [...syncSteps(["cargo", "test", "-p", "work-status"]), { words: PUSH_COMMAND.split(" "), startedAgoS: 240, endedAgoS: null }], { contextTokens: 88_000 }),
  };
  const sessions: AgentSessionRow[] = [
    ...(options.asks === "outside" ? [asksSession] : []),
    {
      worktreeId: "feat-obsidian-import", pid: pids.quiet, state: "working", name: "Obsidian vault import", model: "claude-opus",
      subagents: { status: "read", running: [], unknown: 0 },
      steps: stepsAt(nowMs, [
        { words: ["pnpm", "exec", "tsc", "--noEmit"], kind: "typecheck", startedAgoS: 790, endedAgoS: 765 },
        { words: ["pnpm", "exec", "vitest", "related", "--run", "messages/en/metadata.json"], kind: "test", startedAgoS: 725, endedAgoS: null },
      ]),
    },
    {
      worktreeId: "feat-rust-map-layout", pid: pids.rustMove, state: "working", name: "Move map layout to Rust", model: "claude-opus",
      subagents: { status: "read", running: rustMove, unknown: 0 },
      steps: stepsAt(nowMs, [
        ...syncSteps(["cargo", "test", "-p", "map-layout"]),
        { words: ["git", "worktree", "add", "-q", "-b", "feat/rust-$b", "$W/rust-$b", "$B"], startedAgoS: 19, endedAgoS: null },
      ], { contextTokens: 120_000 }),
    },
    {
      worktreeId: "feat-mcp-tool-cleanup", pid: pids.mcpCleanup, state: "working", name: "MCP tool cleanup", model: "claude-opus",
      subagents: { status: "read", running: mcpCleanup, unknown: 0 },
      steps: stepsAt(nowMs, [
        ...syncSteps(["pnpm", "integration:add", "mcp-write-correctness"]),
        { tool: "Agent", words: ["Count tool calls"], full: null, startedAgoS: 77, endedAgoS: null },
      ]),
    },
    {
      worktreeId: "fix-release-map-check", pid: pids.finished, state: "replied", name: "Release map check", model: "claude-opus",
      subagents: { status: "read", running: [], unknown: 0 },
      steps: stepsAt(nowMs, [{ words: ["pnpm", "pr:land", "4843"], full: "pnpm pr:land 4843 | tail -25", startedAgoS: 1_565, endedAgoS: 1_560 }]),
    },
  ];

  const sessionLoad = (memoryBytes: number, cpuCores: number, groups: ReturnType<typeof loadGroup>[], stepCpuCores: number | null) => ({ memoryBytes, cpuCores, groups, stepCpuCores });
  const load: LoadRead = {
    status: "read",
    sessions: {
      [pids.asks]: sessionLoad(300 * MB, 0.02, [loadGroup("agent", 1, 300 * MB, 0.02)], null),
      [pids.quiet]: sessionLoad(500 * MB, 0.01, [loadGroup("agent", 1, 500 * MB, 0.01)], 0),
      [pids.rustMove]: sessionLoad(4.1 * GB, 0.9, [loadGroup("agent", 1, 600 * MB, 0.1), loadGroup("rust", 3, 3.3 * GB, 0.7), loadGroup("git", 1, 200 * MB, 0.1)], 0.8),
      [pids.mcpCleanup]: sessionLoad(6.2 * GB, 3.4, [loadGroup("agent", 1, 700 * MB, 0.2), loadGroup("node", 6, 5.5 * GB, 3.2)], 3.2),
      [pids.finished]: sessionLoad(250 * MB, 0, [loadGroup("agent", 1, 250 * MB, 0)], null),
    },
    mac: { memoryUsedBytes: 43 * GB, memoryTotalBytes: 64 * GB, pressure: "normal", cpuCores: 4.6, coreCount: 18, gpuPercent: 12, loadAverage1: 5.1 },
    ports: null,
    outsidePrograms: null, weights: [],
  };
  const watched = (lastAgoS: number | null) => ({ watchedSinceMs: nowMs - 3_600_000, lastChangeAtMs: lastAgoS === null ? null : nowMs - lastAgoS * 1000, steps: lastAgoS === null ? [] : [{ atMs: Math.floor((nowMs - lastAgoS * 1000) / 10_000) * 10_000, count: 2 }] });
  const pulse = { worktrees: { "feat-rust-map-layout": watched(20), "feat-mcp-tool-cleanup": watched(40), "feat-obsidian-import": watched(null), [idOf(PUSH_BRANCH)]: watched(null) } };

  return { rows, activity, sessions, load, pulse, pushFolder: `${root}/.claude/worktrees/${idOf(PUSH_BRANCH)}` };
}

/** Opens Work on picture D's data with the waiting agent an outside Claude Code in iTerm. */
export async function openPictureD(page: Page, options: Omit<OpenOptions, "sessions" | "load" | "pulse"> & { nowMs?: number } = {}) {
  const picture = pictureD(options.nowMs ?? Date.now(), { asks: "outside", root: options.root });
  await openWorkStatus(page, picture.rows, picture.activity, { width: 1440, height: 900, ...options, sessions: picture.sessions, load: picture.load, pulse: picture.pulse });
  return picture;
}

// ---------------------------------------------------------------- four sessions

/** The four sessions of `monitorFour` by pid; the contract samples' hands are the first two. */
export const FOUR_PIDS = { csv: 301, dates: 302, colours: 303, lint: 304 } as const;

export interface MonitorFour {
  rows: Row[];
  activity: Activity;
  sessions: AgentSessionRow[];
  load: LoadRead;
  pulse: FilePulseRead;
}

/**
 * Four sessions, each in a worktree of its own, on the world of the contract samples: `csv` runs its
 * tests with one subagent and holds port 3000, `dates` waits for approval in iTerm, `colours` runs a
 * build, `lint` finished. `src/export/csv.ts` is not committed in the first two worktrees.
 */
export function monitorFour(nowMs: number, root = REPO_ROOT): MonitorFour {
  const nowS = Math.floor(nowMs / 1000);
  const worktree = (branch: string, pid: number, startedAgoS: number, terminal: TerminalProgram) =>
    row(branch, { lastCommitAt: nowS - 900, agentProcesses: [{ pid, tool: "claudeCode", startedAt: nowS - startedAgoS, standsHere: true, terminal }] }, root);
  const changed = (files: [path: string, agoS: number][], more: Partial<ActivityRead> = {}): ActivityRead => ({
    commits: [], uncommitted: files.length, latestFile: files[0]?.[0] ?? null, onBase: false,
    files: files.map(([path, agoS]) => ({ path, changedAt: nowS - agoS, isNew: false })), ...more,
  });
  const session = (worktreeId: string, pid: number, state: AgentSessionState, name: string, steps: StepFixture[], running: SubagentRun[] = []): AgentSessionRow => ({
    worktreeId, pid, state, name, model: "claude-opus", subagents: { status: "read", running, unknown: 0 }, steps: stepsAt(nowMs, steps, { contextTokens: 64_000 }),
  });
  const own = (memoryBytes: number, cpuCores: number, stepCpuCores: number | null) => ({ memoryBytes, cpuCores, groups: [{ tool: "node" as const, count: 2, memoryBytes, cpuCores }], stepCpuCores });
  const sampled = sampleAnswer<LoadRead>("load-ports", nowMs);
  return {
    rows: [
      mainRow(root),
      worktree("feat/export-csv", FOUR_PIDS.csv, 5_400, "ghostty"),
      worktree("fix/date-format", FOUR_PIDS.dates, 3_600, "iterm"),
      worktree("feat/chart-colors", FOUR_PIDS.colours, 1_800, "ghostty"),
      worktree("chore/lint-rules", FOUR_PIDS.lint, 1_200, "terminal"),
    ],
    activity: {
      "feat-export-csv": changed([["src/export/csv.ts", 119], ["notes/", 300]]),
      "fix-date-format": changed([["src/export/csv.ts", 700]], { unpushed: 1 }),
      "feat-chart-colors": changed([]),
      "chore-lint-rules": changed([], { commits: [{ hash: "d4e5f6a", subject: "chore(lint): name the rule in each message", at: nowS - 420 }] }),
    },
    sessions: [
      session("feat-export-csv", FOUR_PIDS.csv, "working", "Export as CSV", [
        { tool: "Edit", words: ["src/export/csv.ts"], startedAgoS: 120, endedAgoS: 119 },
        { words: ["pnpm", "vitest", "run", "src/export"], description: "Run the export tests", kind: "test", startedAgoS: 45, endedAgoS: null },
      ], [subagentAt(nowMs, { number: 1, task: "Check the quoting rules", startedAgoS: 300, steps: [{ words: ["rg", "-n", "quote", "src/export"], startedAgoS: 20, endedAgoS: null }] })]),
      session("fix-date-format", FOUR_PIDS.dates, "waitingApproval", "Date format", [
        { words: ["git", "push", "-u", "origin", "fix/date-format"], startedAgoS: 240, endedAgoS: null },
      ]),
      session("feat-chart-colors", FOUR_PIDS.colours, "working", "Chart colours", [
        { words: ["pnpm", "build"], kind: "build", startedAgoS: 70, endedAgoS: null },
      ]),
      session("chore-lint-rules", FOUR_PIDS.lint, "replied", "Lint rules", [
        { words: ["pnpm", "lint"], kind: "lint", startedAgoS: 430, endedAgoS: 400 },
      ]),
    ],
    load: {
      ...sampled,
      sessions: {
        ...sampled.sessions,
        [FOUR_PIDS.dates]: own(300 * MB, 0.02, null),
        [FOUR_PIDS.colours]: own(1.5 * GB, 1.2, 1.1),
        [FOUR_PIDS.lint]: own(250 * MB, 0, null),
      },
    },
    pulse: { worktrees: {} },
  };
}

/** Opens Work on four sessions at 1440 x 900, its trail and stop answering the contract samples. */
export async function openMonitorFour(page: Page, options: Omit<OpenOptions, "sessions" | "load" | "pulse"> & { nowMs?: number } = {}) {
  const four = monitorFour(options.nowMs ?? Date.now(), options.root);
  await openWorkStatus(page, four.rows, four.activity, { width: 1440, height: 900, ...options, sessions: four.sessions, load: four.load, pulse: four.pulse });
  return four;
}
