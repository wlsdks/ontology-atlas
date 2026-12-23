import { invoke, isTauri } from '@tauri-apps/api/core';

/** Mirrors `src-tauri/src/work_status/`, which owns the contract. */
export type WorktreeStanding = 'base' | 'merged' | 'noCommits' | 'ahead' | 'unknown';
export type LockState = 'live' | 'stale' | 'unparsed';
export type LockTool = 'claudeCode' | 'unknown';
export type AgentTool = 'claudeCode' | 'codex';
/** The terminal program a process runs under: its nearest ancestor in this closed list. */
export type TerminalProgram = 'terminal' | 'iterm' | 'ghostty' | 'vscode' | 'cursor' | 'warp' | 'wezterm' | 'kitty' | 'alacritty';

/** An agent program whose own working folder, or a command's it runs, lies in the worktree. */
export interface WorktreeProcess {
  pid: number;
  tool: AgentTool;
  /** Seconds since the epoch. */
  startedAt: number | null;
  /** Nearest ancestor in a closed list; `null` if none (tmux, launchd, unknown). */
  terminal: TerminalProgram | null;
}

export interface WorktreeLock {
  state: LockState;
  tool: LockTool;
  agentId: string | null;
  pid: number | null;
  /** Seconds since the epoch, from the lock reason. */
  sessionStartedAt: number | null;
  /** Milliseconds since the epoch: when the worktree was locked. */
  lockedAt: number | null;
}

export interface WorktreeRow {
  id: string;
  path: string;
  branch: string | null;
  head: string | null;
  mainCheckout: boolean;
  missing: boolean;
  standing: WorktreeStanding;
  ahead: number | null;
  /** Seconds since the epoch. */
  lastCommitAt: number | null;
  lastCommitAuthor: string | null;
  lock: WorktreeLock | null;
  /** Each Atlas agent session whose folder lies in this worktree, by pid, ascending. */
  acpPids: number[];
  agentProcesses: WorktreeProcess[];
}

/** A commit beyond the base branch. The subject is untrusted text: render it as plain text only. */
export interface CommitLine {
  hash: string;
  /** Control and direction-override characters removed, at most 200 characters. */
  subject: string;
  /** Seconds since the epoch. */
  at: number | null;
}

/** An uncommitted file: its path relative to the worktree, in Git's `/` spelling, and when it was last written, in seconds. */
export interface ChangedFile {
  path: string;
  changedAt: number | null;
  /** In no commit yet. */
  isNew?: boolean;
}

/** What one worktree is doing, read by `work_status_activity`. */
export interface WorktreeActivity {
  stamp: string;
  /** Newest first, at most twenty; `null` when the base branch is unknown or the log was unreadable. */
  commits: CommitLine[] | null;
  /** The worktree stands on the base branch: `commits` are that branch's own newest, not commits beyond it. */
  onBase: boolean;
  /** Changed tracked files and untracked entries; `null` when `git status` failed. */
  uncommitted: number | null;
  /** The uncommitted path that changed last, relative to the worktree, in Git's `/` spelling. */
  latestFile: string | null;
  /** The uncommitted files, last changed first, at most 500. */
  files: ChangedFile[];
  /** The tracked files that are gone, at most 500; `files` never names them. */
  removedFiles?: string[];
  /** When Git was asked. */
  readAtMs?: number;
  /** Commits on the base branch not in `HEAD`. */
  behind: number | null;
  /** Commits of `HEAD` on no remote-tracking branch (`rev-list HEAD --not --remotes`). */
  unpushed: number | null;
  /** Names changed by `base...HEAD`, in Git's `/` spelling, by path, at most sixty. */
  committedFiles: string[];
  /** The total, so "+N" stays true past sixty. */
  committedCount: number | null;
}

/** What a Claude Code session says of itself in its own session list. */
export type AgentSessionState = 'waitingApproval' | 'waitingAnswer' | 'working' | 'replied' | 'failed';

/** One Claude Code session standing in a worktree; never its id or folder. */
export interface AgentSessionRow {
  worktreeId: string;
  pid: number;
  state: AgentSessionState;
  /**
   * The name Claude Code gives the session: one line of at most 60 characters, control and
   * direction-override characters removed. Absent while names are switched off, or when the list
   * gives none. Plain text from the person's own tool: render it, never parse, link or pass it on.
   */
  name?: string | null;
  /**
   * The model of the session's latest assistant record: at most 40 characters, control characters
   * removed. Absent when the records read name none, or before the session's file was read. Plain
   * text: render it, never parse, link or send it back.
   */
  model?: string;
  /** The session's subagents now; absent until the session's files were read with a list. */
  subagents?: AgentSubagents;
  /** Tool uses per 20 s in the last hour, oldest first, only steps that had one; absent with none. */
  toolUses?: ToolUseStep[];
  /** Absent while the steps switch or the session-list switch is off. */
  steps?: AgentSteps;
}

/**
 * What a session or subagent is doing, read from its records every 5 s and kept in memory only.
 * Every string is plain text from the person's own tool: render it, never parse, link or send it on.
 */
export interface AgentSteps {
  /** Oldest first, at most 8; the last is the step now when `endedAtMs === null`. */
  recent: AgentStep[];
  /** Commands still running in the background (`run_in_background`), at most 4. */
  background: AgentStep[];
  /** AskUserQuestion's first question while waiting, cleaned like a name, at most 200 chars. */
  question: string | null;
  /** Input, cache-read and cache-creation tokens of the newest assistant record. */
  contextTokens: number | null;
}

export interface AgentStep {
  /** At most 40 chars; an MCP tool by its name alone. */
  tool: string;
  line: StepLine;
  /** The tool_use record's time. */
  startedAtMs: number;
  /** The matching tool_result record's time; `null` while it runs. */
  endedAtMs: number | null;
  /** That result carried `is_error: true`. */
  failed: boolean;
}

export interface StepLine {
  /** The shown command or target as whole arguments, lead-in dropped, secret-named values '••••'; joined at most 160 chars. */
  words: string[];
  /** The whole command, masked, at most 4096 chars; `null` for a step that is not a command. */
  full: string | null;
  /** Bash/Task `description`, at most 80 chars. */
  description: string | null;
  /** Line count of an inline script, loop or block that says nothing by itself. */
  scriptLines: number | null;
  /** From the command words only; `null` when not certain. */
  kind: StepKind | null;
}

/** Rust never sets `compiling`: the board model derives it from load groups. */
export type StepKind = 'test' | 'build' | 'compiling' | 'typecheck' | 'lint' | 'install';

/** One command reduced by the same Rust rule as a session-file step, so masking and cutting match. */
export interface CommandLineRead {
  line: StepLine;
  push: { remote: string; refspecs: string[] } | null;
  /** The line shows the whole command, nothing cut or masked: only then may another screen allow it. */
  whole: boolean;
}

/** Tool uses in one 20-second step: `atMs` is the step's start. */
export interface ToolUseStep {
  atMs: number;
  count: number;
}

/** One hand: a session's lead (`subagent: null`) or a subagent by its number. */
export interface HandKey {
  pid: number;
  subagent: number | null;
}

/** A tracked file a step certainly opened. */
export interface StepFile {
  worktreeId: string;
  /** Relative to that worktree, in Git's `/` spelling. */
  path: string;
  act: 'read' | 'change';
}

/** `StepLine` without `full`: a trail never carries a whole command. */
export type TrailLine = Omit<StepLine, 'full'>;

export interface TrailStep {
  /** Record order in its hand, stable; an earlier stretch read later takes lower, also negative, numbers. */
  seq: number;
  tool: string;
  line: TrailLine;
  startedAtMs: number;
  endedAtMs: number | null;
  failed: boolean;
  /** At most 20; empty while it runs, when it failed, and when it named none for certain. */
  files: StepFile[];
}

export interface StepTrailHand extends HandKey {
  /** The hand's steps are complete from here. Moves back while the first reads go on, forward after a cut. */
  knownSinceMs: number;
  /** Lowest `seq` still kept: the page drops every lower one. */
  firstSeq: number;
  /** Oldest first. Those started or changed after `since`; all of them when the answer is `whole`. */
  steps: TrailStep[];
}

/** The page also drops a step that ended over 15 minutes ago; one still running stays, whatever its age. */
export interface StepTrailRead {
  serial: number;
  /** `since` was not usable: replace everything held. */
  whole: boolean;
  /** Only hands with something new. */
  hands: StepTrailHand[];
  /** Hands to drop: replaced, or ended and past 15 minutes. One also in `hands` comes anew. */
  gone: HandKey[];
}

/** One running subagent of a session. `type` and `model` are plain text from the person's own tool. */
export interface SubagentRun {
  /** At most 40 characters. */
  type: string;
  /** At most 40 characters; `null` when its file names none. */
  model: string | null;
  /** The worktree the subagent works in; `null`: no worktree of its own, so it runs in its session's. */
  worktreeId: string | null;
  /** Milliseconds since the epoch: its first record, else when its file was made; `null` when unknown. */
  startedAtMs: number | null;
  /** Milliseconds since the epoch: its last record, else its file's last write; quiet since then. */
  lastRecordAtMs: number | null;
  toolUses: ToolUseStep[];
  /** Start order among all the session's subagents, from 1; stable; "sub N" everywhere. */
  number: number;
  /** Its description, at most 80 chars; absent while steps are off. */
  task?: string | null;
  /** Its `question` is always `null`. */
  steps?: AgentSteps;
}

/**
 * Running subagents, newest start first. `status: 'unknown'`: the session's own file was not found, so
 * none is shown. `unknown` counts subagents whose files are in a form Atlas does not know.
 */
export interface AgentSubagents {
  status: 'read' | 'unknown';
  running: SubagentRun[];
  unknown: number;
}

/**
 * How the last read of the session list went. `pending`: sessions run and the first read has not
 * come due. `noSession`: no Claude Code runs, so nothing is read. `unsupported`: this system cannot run the program with no network, so it never runs.
 */
export type AgentSessionsReadStatus = 'pending' | 'read' | 'noSession' | 'notFound' | 'timedOut' | 'failed' | 'unknownForm' | 'unsupported';

export interface AgentSessionsRead {
  status: AgentSessionsReadStatus;
  /** Rises whenever what an answer says changes. */
  readSerial: number;
  /** Absent when the ask sent the answer's `readSerial`: nothing changed since. */
  rows?: AgentSessionRow[];
}

/** A fact Rust cannot answer, with why; `no-source`: this system has nothing to read it from. */
export interface UnknownReading {
  kind: 'unknown';
  why: 'no-source';
}

/** The person has to choose the code folder before Running reads it. */
export const isUngranted = (status: WorkStatusSnapshot['status'] | undefined): boolean =>
  status === 'ungranted' || status === 'ungranted-newer';

export interface WorkStatusSnapshot {
  /** `ungranted-newer`: a newer Atlas wrote the grants, so choosing the folder holds until Atlas quits. */
  status: 'ready' | 'ungranted' | 'ungranted-newer' | 'unreadable' | 'git-refused' | 'not-repository' | 'git-missing';
  root: string;
  repository: string;
  host: string | null;
  baseBranch: string | null;
  /**
   * `unknown`: this system has no way to read running programs, so an empty `agentProcesses` does
   * not mean no agent works there.
   */
  agentProcessesRead: { kind: 'known' } | UnknownReading;
  /** `unknown`: this system has no load source, told also while load is switched off. */
  loadRead: { kind: 'known' } | UnknownReading;
  worktrees: WorktreeRow[];
}

/**
 * Switch commands run on Rust's pool, so two sent together may apply in either order. Each waits for
 * the one before it: the last switch the page sends is the one Rust holds.
 */
let switchesInOrder: Promise<unknown> = Promise.resolve();

function sendSwitch(command: string, args?: Record<string, unknown>): Promise<void> {
  if (!isWorkStatusAvailable()) return Promise.resolve();
  const send = () => (args ? invoke(command, args) : invoke(command));
  const sent = switchesInOrder.then(send, send);
  switchesInOrder = sent;
  return sent.then(() => undefined);
}

export function isWorkStatusAvailable(): boolean {
  return typeof window !== 'undefined' && isTauri();
}

export async function readWorkStatus(repositoryPath: string): Promise<WorkStatusSnapshot | null> {
  return isWorkStatusAvailable() ? invoke<WorkStatusSnapshot>('work_status_read', { repositoryPath }) : null;
}

/** Changes when a worktree is added, removed, locked, unlocked or committed to; costs no process. */
export async function readWorkStatusFingerprint(repositoryPath: string): Promise<string | null> {
  return isWorkStatusAvailable() ? invoke<string | null>('work_status_fingerprint', { repositoryPath }) : null;
}

/** One stamp per worktree id from stats of its `HEAD`, `index` and reflog; costs no process. */
export async function readActivityStamps(repositoryPath: string): Promise<Record<string, string> | null> {
  return isWorkStatusAvailable() ? invoke<Record<string, string> | null>('work_status_activity_stamps', { repositoryPath }) : null;
}

/** One worktree's newest commit subjects and uncommitted files: two `git` processes, one read at a time. */
export async function readWorktreeActivity(repositoryPath: string, worktreeId: string, baseBranch: string | null): Promise<WorktreeActivity | null> {
  return isWorkStatusAvailable() ? invoke<WorktreeActivity | null>('work_status_activity', { repositoryPath, worktreeId, baseBranch }) : null;
}

/**
 * What each Claude Code session in the repository's worktrees says of itself, and how the last read
 * went. Rust paces the read (one `claude agents --json` in ten seconds, with no network) and
 * answers from its last list in between; `null` while a read runs, so the caller keeps what it had.
 * `heldSerial` is the `readSerial` of the answer the caller holds, sent only as a plain integer: an
 * answer unchanged since comes without rows.
 */
export async function readAgentSessions(repositoryPath: string, heldSerial: number | null, steps = false): Promise<AgentSessionsRead | null> {
  if (!isWorkStatusAvailable()) return null;
  const readSerial = heldSerial !== null && Number.isSafeInteger(heldSerial) && heldSerial >= 0 ? heldSerial : null;
  return invoke<AgentSessionsRead | null>('work_status_agent_sessions', { repositoryPath, readSerial, steps });
}

/**
 * Tells Rust whether the person leaves the read on. Off holds there too, so an ask already on its
 * way starts no program, and Rust drops the last list it held.
 */
export async function setAgentSessionsRead(on: boolean): Promise<void> {
  await sendSwitch('work_status_set_agent_sessions_read', { on });
}

/**
 * Tells Rust whether the person leaves session names on. Off holds there too: the next list read
 * keeps no name, and the names Rust held are dropped.
 */
export async function setSessionNamesRead(on: boolean): Promise<void> {
  await sendSwitch('work_status_set_session_names', { on });
}

/**
 * Every session's and subagent's steps of the last 15 minutes that started or changed after the
 * answer of serial `since`; `null`: not now, so the caller keeps what it had.
 */
export async function readStepTrail(repositoryPath: string, since: number | null): Promise<StepTrailRead | null> {
  return isWorkStatusAvailable() ? invoke<StepTrailRead | null>('work_status_step_trail', { repositoryPath, since }) : null;
}

/** Counted file changes in one 10-second step: `atMs` is the step's start, `count` at most 99. */
export interface PulseStep {
  atMs: number;
  count: number;
}

/**
 * One worktree's counted file changes, as Rust keeps them in memory: never a name or a path. A
 * counted change is outside `.git`, outside the fixed dependency and build folders, and not ignored
 * by Git.
 */
export interface WorktreePulse {
  /** macOS watches the folder; `false` when it could not, so only the Git read's times hold. */
  watched: boolean;
  /** Milliseconds since the epoch: the last counted change; `null` with none in the last hour. */
  lastChangeAtMs: number | null;
  /** The steps of the last hour that had a change, oldest first. */
  steps: PulseStep[];
}

/** Every watched worktree's pulse, by worktree id, answered from Rust's memory. */
export interface FilePulseRead {
  worktrees: Record<string, WorktreePulse>;
}

/**
 * The counted file changes of the worktrees drawn as rooms. Asking starts or narrows the one
 * watcher to those worktrees; Rust answers from memory, so every notice since the last ask arrives
 * in one answer. `null` where this system has no pulse.
 */
export async function readFilePulse(repositoryPath: string, worktreeIds: readonly string[]): Promise<FilePulseRead | null> {
  return isWorkStatusAvailable() ? invoke<FilePulseRead | null>('work_status_file_pulse', { repositoryPath, worktreeIds }) : null;
}

/** The screen is hidden or closed: the watcher ends, and the counts it had stay for the hour. */
export async function pauseFilePulse(): Promise<void> {
  await sendSwitch('work_status_pause_file_pulse');
}

/**
 * Tells Rust whether the person leaves the steps read on. Off holds there too: the parser reads no
 * tool name, input or result, and the steps Rust held are dropped.
 */
export async function setStepsRead(on: boolean): Promise<void> {
  await sendSwitch('work_status_set_steps_read', { on });
}

/**
 * One command reduced to the line Running shows, masked and cut by the same Rust rule as a
 * session-file step. `null` where this system has no work status.
 */
export async function readCommandLine(command: string): Promise<CommandLineRead | null> {
  return isWorkStatusAvailable() ? invoke<CommandLineRead | null>('work_status_command_line', { command }) : null;
}

/** Tells Rust whether the person leaves the pulse on. Off ends the watcher and drops every count. */
export async function setFilePulseRead(on: boolean): Promise<void> {
  await sendSwitch('work_status_set_file_pulse', { on });
}

/** The tool groups load is said in, by program name; a program outside the closed list is `other`. */
export type LoadTool = 'agent' | 'node' | 'rust' | 'java' | 'xcode' | 'python' | 'git' | 'other';

/** The processes of one tool group: how many, their memory and their CPU. */
export interface LoadGroup {
  tool: LoadTool;
  count: number;
  memoryBytes: number;
  /** Cores busy over the sample: 1.0 is one core for the whole sample; `null` on the first sample. */
  cpuCores: number | null;
}

/** One session's own command tree, whichever folders it works in. */
export interface SessionLoad {
  memoryBytes: number;
  cpuCores: number | null;
  /** Every group with a process in the tree. */
  groups: LoadGroup[];
  /**
   * Cores of processes in the session's tree started at or after (step start − 2 s), the agent
   * program itself excluded; `null` on the first sample or without a step.
   */
  stepCpuCores?: number | null;
}

/** macOS's own memory pressure level. */
export type MemoryPressure = 'normal' | 'warning' | 'critical';

export interface MacLoad {
  memoryUsedBytes: number;
  memoryTotalBytes: number;
  pressure: MemoryPressure;
  cpuCores: number | null;
  coreCount: number;
  /** The busiest accelerator's "Device Utilization %"; `null` when the Mac reports none. */
  gpuPercent: number | null;
  /** macOS's 1-minute load average; absent or `null` until a read fills it. */
  loadAverage1?: number | null;
}

export type PortHolder =
  | { kind: 'session'; pid: number }
  /** An agent the page did not send, whose own folder lies outside every listed worktree. */
  | { kind: 'outsideAgent' }
  /** Any other agent the page did not send. */
  | { kind: 'agent' }
  /** Part of macOS itself. */
  | { kind: 'macos' }
  | { kind: 'outside' };

/**
 * Names one offer Rust holds, never reused in an app run: the same process and ports keep their id from
 * sample to sample. The page sends the id its question was drawn from.
 */
export interface ServerStopOffer {
  id: number;
}

/**
 * One server: a process that listens on a TCP port, or several of one script name, folder and holder that
 * started together. An agent program's own ports have no row.
 */
export interface PortRow {
  /** Ascending, each once; never empty. */
  ports: number[];
  holder: PortHolder;
  /** The closed list; a dev server under Node reads `node`. */
  tool: LoadTool;
  /** The program's name; `null` for one its kind tells, Node.js or Python, unless an app brought it. */
  name: string | null;
  /** The file name of the script a Node.js or Python program runs; `null` when it has none to show. */
  script: string | null;
  /** How many processes it stands for; more than one is never a session's and has no Stop. */
  processes: number;
  /** The name of its working folder, after the name of one above it when that tells more; empty when there is none to show. */
  folder: string[];
  /** When the oldest process started, in seconds since the epoch. */
  startedAt: number | null;
  /** Its processes' own memory; `null` when not read. */
  memoryBytes: number | null;
  /** `null`: no Stop for this one. */
  stop: ServerStopOffer | null;
}

export interface ProgramSum {
  count: number;
  cpuCores: number | null;
  memoryBytes: number;
}

export interface OutsideProgram extends ProgramSum {
  name: string;
}

/** A program under an agent the page did not send is left out, so it falls into the page's remainder. */
export interface OutsidePrograms {
  /** Largest memory first, at most 40. */
  programs: OutsideProgram[];
  /** Those past 40 as one sum; `null` when none. */
  rest: ProgramSum | null;
}

/** One load sample. `failed`: a read of this sample failed, and no number in it stands. */
export interface LoadRead {
  status: 'read' | 'failed';
  /** By session pid: only pids the page sent, each with a process credited to it. */
  sessions: Record<string, SessionLoad>;
  mac: MacLoad | null;
  /** One row a server. `null` or absent: not read in this sample; `[]`: none listens. */
  ports?: PortRow[] | null;
  /** `null` or absent: not read in this sample. */
  outsidePrograms?: OutsidePrograms | null;
}

/** Session pids one ask sends at most, as Rust caps them. */
export const MAX_SESSION_PIDS = 64;

/**
 * One load sample: one process listing, one usage read per process under an agent, three reads for
 * the Mac; `sessionPids` are sessions the page shows, summed by their own command trees. `null`
 * while Rust holds load off or while another sample runs; where this system has no load read, the
 * answer is unknown with its reason.
 * `stepStartsMs` gives, by session pid, when that session's step now started, for `stepCpuCores`;
 * sent only when given, and only for the pids sent.
 */
export async function readLoad(
  repositoryPath: string,
  sessionPids: readonly number[] = [],
  stepStartsMs?: Record<number, number>,
): Promise<LoadRead | UnknownReading | null> {
  if (!isWorkStatusAvailable()) return null;
  const pids = sessionPids.slice(0, MAX_SESSION_PIDS);
  if (stepStartsMs === undefined) return invoke<LoadRead | UnknownReading | null>('work_status_load', { repositoryPath, sessionPids: pids });
  const starts: Record<number, number> = {};
  for (const pid of pids) {
    const at = stepStartsMs[pid];
    if (at !== undefined && Number.isSafeInteger(at)) starts[pid] = at;
  }
  return invoke<LoadRead | UnknownReading | null>('work_status_load', { repositoryPath, sessionPids: pids, stepStartsMs: starts });
}

/**
 * Tells Rust whether load is read now: switched on and the screen visible. Off drops the previous
 * sample, so the first sample after it carries no CPU figure.
 */
export async function setLoadRead(on: boolean): Promise<void> {
  await sendSwitch('work_status_set_load', { on });
}

export type ServerStop =
  /** `memoryBytes`: what the process held just before the signal. */
  | { status: 'stopped'; memoryBytes: number | null }
  | { status: 'stillRunning' }
  /** Another process under the same session listens on a port the server held. */
  | { status: 'again' }
  /** The offer is gone or its process is not the same any more, so nothing was sent. */
  | { status: 'changed' };

/** Asks Rust to stop the one server `offer` names, with one `SIGTERM`. `null`: not now, nothing was sent. */
export async function stopServer(repositoryPath: string, offer: ServerStopOffer): Promise<ServerStop | null> {
  return isWorkStatusAvailable() ? invoke<ServerStop | null>('work_status_stop_server', { repositoryPath, offerId: offer.id }) : null;
}
