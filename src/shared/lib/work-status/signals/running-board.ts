import type { ChatWaitAnswer } from '../../agent-chat/chat-wait-answer';
import type { ChatWaitCard } from '../../agent-chat/chat-waits';
import type { RunningTurn } from '../../agent-chat/running-turns';
import type {
  AgentSessionRow,
  AgentStep,
  AgentTool,
  CommandLineRead,
  LeftAgent,
  LoadRead,
  LoadTool,
  StepKind,
  StepLine,
  SubagentRun,
  TerminalProgram,
  HeardFrom,
  ToolUseStep,
  WorktreePulse,
  WorktreeActivity,
  WorktreeRow,
} from '../tauri-work-status';
import { compareText } from '../../locale-text/text-order';
import { readStoredJson, writeStoredJson } from '../../preferences/preference-storage/browser-storage';
import { RUN_CLOCK_SPAN_S } from './step-age';
import { creditedFilesOf, type CreditedFiles } from './computer-table';
import { sessionNameOf } from './session-name';

/**
 * Running's list, decided with no screen: which agents there are, which group each stands in, what
 * each line names and since when, and what a waiting row may answer. Every fact comes from a read;
 * nothing is guessed, and what Atlas does not know stays unsaid.
 */

/** A sign of work this recent keeps a row active; its time counts seconds. */
export const ACTIVE_WITHIN_MS = 60_000;
/** No sign for this long is quiet: Failed or quiet, in words, with no alarm. */
export const QUIET_AFTER_MS = 10 * 60_000;
/** A running command whose programs have all been gone this long is quiet too. */
export const PROGRAMS_GONE_QUIET_MS = 2 * 60_000;
/** A step's programs using at least this many cores is a sign of work. */
export const CPU_SIGN_CORES = 0.1;
/** A failed step nothing followed for this long makes its session failed. */
export const FAILED_AFTER_MS = 60_000;
/** The Rust compiler using this many cores turns a build or test step into compiling. */
export const COMPILING_CORES = 0.5;

const SPAN_MS = RUN_CLOCK_SPAN_S * 1000;
/** The tools a lead starts its subagents with: while one runs, the lead only waits for them. */
const SUBAGENT_TOOLS: ReadonlySet<string> = new Set(['Agent', 'Task']);

export type AgentActivity = 'active' | 'noSign' | 'quiet';

/** The groups in the order the list draws them; an empty group is not drawn. */
export type RunningGroupKey = 'needsYou' | 'trouble' | 'working' | 'finished' | 'idle';
export const RUNNING_GROUP_ORDER: readonly RunningGroupKey[] = ['needsYou', 'trouble', 'working', 'finished', 'idle'];

export type RunningTool = AgentTool | 'atlas';

/**
 * What an agent's row says it is: `asks` an Atlas conversation's open request; `waitingApproval`
 * and `waitingAnswer` an outside agent's own list, or one of its subagents; `endedWithWork` an agent
 * whose program ended, as a whole list of programs told, with files not committed; one that left such
 * files while its program runs on is `quiet`.
 */
export type RunningAgentState = 'asks' | 'waitingApproval' | 'waitingAnswer' | 'failed' | 'quiet' | 'endedWithWork' | 'working' | 'finished' | 'idle';

/** One step on a line, with the kind the board settles (`compiling` from the Rust compiler's load). */
export interface RunningStep {
  step: AgentStep;
  kind: StepKind | 'compiling' | null;
  running: boolean;
}

/**
 * What a lead's line names, each with `sinceMs`, the start of the one time the line shows (`null`
 * shows none):
 * - `step`: the step now, or the last while none runs; a finished step's time is how long it took
 *   (`tookMs`). `noCpuSinceMs` is set beside a running step with no new sign: `row.noCpu`.
 * - `waitsForSubagents`: its own step only starts subagents: `row.waitsForSubagents`.
 * - `noStep`: no step runs and no new sign: `row.noStep`.
 * - `programs`: no record to read (steps off, Codex, an Atlas conversation at work): `row.programs`.
 * - `turn`: the turn of the agent inside the app, which has no program and no steps to read.
 * - `quiet`: no sign for ten minutes, or its programs gone: `row.quiet` with the last step.
 * - `finished` and `ended`: the time moves into the words, with the files it changed.
 */
export type RunningLeadLine =
  | { kind: 'step'; step: RunningStep; sinceMs: number; tookMs: number | null; noCpuSinceMs: number | null }
  | { kind: 'waitsForSubagents'; count: number; sinceMs: number }
  | { kind: 'noStep'; sinceMs: number | null }
  | { kind: 'programs'; programs: LoadTool[]; sinceMs: number | null }
  | { kind: 'turn'; sinceMs: number }
  | { kind: 'quiet'; last: RunningStep | null; sinceMs: number | null }
  | { kind: 'finished'; endedAtMs: number | null; files: CreditedFiles | null; sinceMs: null }
  | { kind: 'ended'; endedAtMs: number; files: CreditedFiles | null; sinceMs: null };

export type RunningSubagentState = 'working' | 'waiting' | 'failed' | 'quiet';

export interface RunningSubagent {
  /** Start order among the session's subagents, from 1: "sub N" everywhere. */
  number: number;
  /** The id its conversation names it by; `null` where the steps are not read. */
  id: string | null;
  type: string;
  task: string | null;
  state: RunningSubagentState;
  activity: AgentActivity;
  /** The step now, or the last; `null` with no record read. */
  step: RunningStep | null;
  /** The start of the one time its line shows. */
  sinceMs: number | null;
  /** When it was handed its task. */
  startedAtMs: number | null;
  /** It waits, failed or is quiet, so its line shows before the others'. */
  lifted: boolean;
}

/** The question a waiting row asks. */
export type RunningAskQuestion =
  /** `ask.push`: a plain `git push` to `remote` of `count` commits no remote holds. */
  | { kind: 'push'; count: number; remote: string }
  /** `agentTalk.permission.commandTitle`: any other command, in the card's own words. */
  | { kind: 'command' }
  /** `agentTalk.permission.title`: an access outside the folder. */
  | { kind: 'outsideAccess' }
  /** The card's own title for a write or a change to review, with what it names. */
  | { kind: 'card'; action: string | null; target: string | null; card: ChatWaitCard | null };

export type RunningChoice = 'allow_once' | 'reject_once';
const ANSWERS: readonly RunningChoice[] = ['allow_once', 'reject_once'];

/**
 * A waiting row's request. `atlas`: an Atlas conversation's, answered in place with exactly
 * `choices`, or in its own conversation when `choices` is empty. `outside`: an agent started elsewhere, which
 * Running never answers; it says where to: the terminal program and the folder.
 */
export type RunningAsk =
  | {
      kind: 'atlas';
      /** The `chatWaits` key the answer goes to. */
      waitKey: string;
      question: RunningAskQuestion;
      /** The command as Rust reduced it; `null` before that read lands or for a request with none. */
      line: StepLine | null;
      command: string | null;
      /** The path an outside access asks for. */
      path: string | null;
      /** `ask.notPushed`: files not committed, which the push leaves behind. */
      notCommitted: number | null;
      choices: readonly RunningChoice[];
      /** Whether its own conversation opens from here; otherwise the card names `folder`, to open first. */
      openThere: boolean;
      folder: string | null;
      sinceMs: number;
    }
  | {
      kind: 'outside';
      tool: AgentTool;
      waitsFor: 'approval' | 'answer';
      terminal: TerminalProgram | null;
      folder: string;
      question: string | null;
      /** `ask.push`: its waiting command is a plain push of commits no remote holds, as for an Atlas request. */
      push: { count: number; remote: string } | null;
      step: RunningStep | null;
      sinceMs: number | null;
    };

export interface RunningAgent {
  key: string;
  tool: RunningTool;
  pid: number | null;
  /** When its program started; an Atlas conversation known only by its request, since that request. */
  startedAtMs: number | null;
  /** Whether Claude Code's own list names its session; a program alone may still be loading or asking for trust. */
  isListed: boolean;
  /** Whether that list says in as many words that it works or rests, so it waits for nobody. */
  goesOn: boolean;
  /** Its own session stands in no worktree here: `worktreeId` is only one it ran a command in. */
  isVisitor: boolean;
  /** The session's own name; `null` shows its branch. */
  name: string | null;
  /** The program it runs in: `atlas` for a chat panel's agent and a task's; `null` when unknown. */
  terminal: TerminalProgram | null;
  branch: string | null;
  /** The folder it works from, and every folder it is seen at work in. */
  worktreeId: string | null;
  folder: string | null;
  worktreeIds: string[];
  group: RunningGroupKey;
  state: RunningAgentState;
  /** The subagent whose request makes its session wait: `row.subagentWaits`. */
  liftedBy: RunningSubagent | null;
  activity: AgentActivity;
  /** The last sign of work by it or a subagent, for `row.trail`. */
  lastSignAtMs: number | null;
  line: RunningLeadLine;
  ask: RunningAsk | null;
  /** Every running subagent, by number. */
  allSubagents: RunningSubagent[];
  background: RunningStep[];
  /** Its folder is another agent's too: its files are credited to neither. */
  sharesWith: string[];
  /** Model, context and recent steps for the opened agent. */
  model: string | null;
  recent: AgentStep[];
  contextTokens: number | null;
  /** When the lead last wrote something that is no command. */
  answeredAtMs: number | null;
  /** Its own tool uses and its running subagents', each once, per 20 s in the last hour; oldest first. */
  toolUsesPer20s: readonly ToolUseStep[];
  /** The sessions here that wrote to it in the last 15 minutes, and when. */
  heardFrom: readonly HeardFrom[];
  /** The key the seen set holds once this finish was looked at. */
  seenKey: string | null;
}

export interface RunningGroup {
  key: RunningGroupKey;
  agents: RunningAgent[];
}

export interface RunningBoard {
  /** Only groups with an agent, in `RUNNING_GROUP_ORDER`. */
  groups: RunningGroup[];
  counts: { agents: number; subagents: number; worktrees: number };
}

/** An Atlas conversation's open request, as `chatWaits` holds it, with its key. */
export interface RunningWait {
  key: string;
  agent: string | null;
  since: number;
  folderRoot?: string | null;
  ask?: { action: string; target: string | null; card?: ChatWaitCard } | null;
  answer?: ChatWaitAnswer | null;
  /** Whether its door shows this conversation now, and not the one of the folder that is open. */
  opensHere: boolean;
}

/** What a session's programs said at the last load samples, kept in page memory. */
export interface HandSigns {
  /** Samples at which its step's programs used at least `CPU_SIGN_CORES`, inside the clock. */
  cpuAtMs: readonly number[];
  /** Its tree held a program besides the agent's own at the last sample; `null` when unread. */
  programsNow: boolean | null;
  /** The first sample that found no such program, since the last that found one; `null` while one runs. */
  programsGoneAtMs: number | null;
  /** The programs it runs, heaviest first, the agent program left out. */
  programs: readonly LoadTool[];
  rustCores: number;
}

/** What only the page knew of an agent, for its row once it left. */
type Remembered = Pick<RunningAgent, 'startedAtMs' | 'name' | 'terminal' | 'worktreeId'> & {
  /** At rest when the list last named its session. */
  rested: (Pick<RunningAgent, 'group' | 'state' | 'line' | 'seenKey'> & { atMs: number }) | null;
};

/** The list drops a session that is closed before its program is gone; for this long it is not said to work. */
const LEAVES_WITHIN_MS = 10_000;

/** What `memory` holds of this very program, not of another that had its pid. */
function rememberedOf(memory: RunningMemory, key: string, startedAtMs: number | null): Remembered | null {
  const known = memory.known.get(key);
  return known?.startedAtMs === startedAtMs ? known : null;
}

/**
 * What to remember of an agent at work. One that ends leaves the list of programs and the list of
 * sessions at different reads: its name stands while only its program is listed, and its terminal
 * and its start, which tells it from a later program of the same pid, while only its session is.
 */
function rememberedAfter(memory: RunningMemory, agent: RunningAgent, nowMs: number): Remembered {
  const { key, startedAtMs, name, terminal, worktreeId, isListed, group, state, line, seenKey } = agent;
  const known = memory.known.get(key);
  if (known && known.startedAtMs !== null && startedAtMs === null) return known;
  const before = rememberedOf(memory, key, startedAtMs);
  const isAtRest = state === 'finished' || state === 'idle';
  const rested = !isListed ? (before?.rested ?? null) : isAtRest ? { group, state, line, seenKey, atMs: nowMs } : null;
  return { startedAtMs, name: name ?? before?.name ?? null, terminal, worktreeId, rested };
}

/** The agent, still at rest for the moment between its session leaving the list and its program ending. */
function asItRested(agent: RunningAgent, memory: RunningMemory, nowMs: number): RunningAgent {
  const rested = agent.isListed || agent.state !== 'working' ? null : (rememberedOf(memory, agent.key, agent.startedAtMs)?.rested ?? null);
  if (rested === null || nowMs - rested.atMs >= LEAVES_WITHIN_MS) return agent;
  const { atMs: _seenAt, ...stands } = rested;
  return { ...agent, ...stands };
}

/** What Running remembers between reads, in page memory only. */
export interface RunningMemory {
  readonly hands: ReadonlyMap<number, HandSigns>;
  /** The order agents first arrived in, which a group keeps. */
  readonly arrival: ReadonlyMap<string, number>;
  readonly nextArrival: number;
  /** By key: each agent at work, and each seen at work that Atlas still tells as having left. */
  readonly known: ReadonlyMap<string, Remembered>;
}

export const EMPTY_RUNNING_MEMORY: RunningMemory = { hands: new Map(), arrival: new Map(), nextArrival: 0, known: new Map() };

/** The memory with no session's name in it, for a switch of names or of the session list gone off. */
export function withoutNames(memory: RunningMemory): RunningMemory {
  return {
    ...memory,
    known: new Map([...memory.known].map(([key, agent]) => [key, { ...agent, name: null }])),
  };
}

export interface RunningLoadSample {
  read: LoadRead | null;
  /** The session pids the page asked for. */
  pids: readonly number[];
  atMs: number;
}

/**
 * Running's memory with one load sample: per session, whether its step's programs used CPU and
 * whether any program but the agent's own is left in its tree. A failed sample leaves programs
 * unknown, so it never makes a step quiet. O(pids + groups).
 */
export function rememberLoad(memory: RunningMemory, sample: RunningLoadSample): RunningMemory {
  const read = sample.read?.status === 'read' ? sample.read : null;
  const hands = new Map<number, HandSigns>();
  for (const pid of sample.pids) {
    const before = memory.hands.get(pid);
    const cpuAtMs = (before?.cpuAtMs ?? []).filter(atMs => atMs >= sample.atMs - SPAN_MS);
    if (!read) {
      hands.set(pid, { cpuAtMs, programsNow: null, programsGoneAtMs: before?.programsGoneAtMs ?? null, programs: before?.programs ?? [], rustCores: 0 });
      continue;
    }
    const load = read.sessions[pid];
    const groups = (load?.groups ?? []).filter(group => group.tool !== 'agent' && group.count > 0);
    const programsNow = groups.length > 0;
    const stepCores = load?.stepCpuCores ?? null;
    if (stepCores !== null && stepCores >= CPU_SIGN_CORES) cpuAtMs.push(sample.atMs);
    hands.set(pid, {
      cpuAtMs,
      programsNow,
      programsGoneAtMs: programsNow ? null : (before?.programsGoneAtMs ?? sample.atMs),
      programs: groups.toSorted((a, b) => (b.cpuCores ?? 0) - (a.cpuCores ?? 0) || b.memoryBytes - a.memoryBytes).map(group => group.tool),
      rustCores: groups.find(group => group.tool === 'rust')?.cpuCores ?? 0,
    });
  }
  return { ...memory, hands };
}

/**
 * Every command Running asks Rust to read: each Atlas request's, and the open step of each session
 * waiting for approval, so a plain push asks the same question wherever the agent runs. O(waits + sessions).
 */
export function commandsToRead(waits: readonly RunningWait[], sessions: readonly AgentSessionRow[]): string[] {
  const commands = new Set<string>();
  for (const wait of waits) if (wait.answer?.kind === 'command') commands.add(wait.answer.command);
  for (const session of sessions) {
    if (session.state !== 'waitingApproval') continue;
    const full = openStepOf(session.steps?.recent)?.line.full;
    if (full) commands.add(full);
  }
  return [...commands];
}

/** By session pid: when its step now started, for `readLoad`'s `stepStartsMs`. */
export function stepStartsOf(sessions: readonly AgentSessionRow[]): Record<number, number> {
  const starts: Record<number, number> = {};
  for (const session of sessions) {
    const open = openStepOf(session.steps?.recent);
    if (open) starts[session.pid] = open.startedAtMs;
  }
  return starts;
}

export interface RunningBoardInput {
  nowMs: number;
  worktrees: readonly WorktreeRow[];
  /** What the session list says of each Claude Code session. */
  sessions: readonly AgentSessionRow[];
  activity: ReadonlyMap<string, WorktreeActivity>;
  pulse: Readonly<Record<string, WorktreePulse>> | null;
  waits: readonly RunningWait[];
  /** The turns of the agent inside the app. */
  turns: readonly Omit<RunningTurn, 'stop'>[];
  /** Rust's reading of each waiting command, by the command as sent. */
  commandReads: ReadonlyMap<string, CommandLineRead>;
  /** Finishes already looked at (`seenKey`). */
  seen: ReadonlySet<string>;
}

// ---------------------------------------------------------------- matching

const trimSlash = (path: string) => (path.length > 1 ? path.replace(/[\\/]+$/, '') : path);

/**
 * The worktree that holds `path`: the one whose folder is the deepest prefix of it, so a worktree
 * inside the main checkout wins over the checkout. `null` when none holds it. O(worktrees).
 */
export function worktreeHolding(worktrees: readonly WorktreeRow[], path: string | null | undefined): WorktreeRow | null {
  if (!path) return null;
  const target = trimSlash(path);
  let best: WorktreeRow | null = null;
  for (const worktree of worktrees) {
    const root = trimSlash(worktree.path);
    const inside = target === root || target.startsWith(`${root}/`) || target.startsWith(`${root}\\`);
    if (inside && (!best || root.length > trimSlash(best.path).length)) best = worktree;
  }
  return best;
}

/** The folder a wait stands in: its command's own folder, else its conversation's. */
const waitPath = (wait: RunningWait) => (wait.answer?.kind === 'command' ? wait.answer.cwd : null) ?? wait.folderRoot ?? null;

/** A wait's conversation: its key is the session and the request id, joined by the last colon. */
const conversationOf = (key: string) => {
  const cut = key.lastIndexOf(':');
  return cut > 0 ? key.slice(0, cut) : key;
};

/**
 * Whether a reduced `git push` may be asked as "Push N commits to {remote}?": an explicit remote,
 * and no refspec but `HEAD` or the worktree's own branch, so the commits are the worktree's own.
 */
export function plainPushRemote(read: CommandLineRead | undefined, branch: string | null): string | null {
  const push = read?.push;
  if (!push || !push.remote) return null;
  const own = (refspec: string) => refspec === 'HEAD' || (branch !== null && refspec === branch);
  return push.refspecs.length === 0 || (push.refspecs.length === 1 && own(push.refspecs[0])) ? push.remote : null;
}

/** The push a waiting command makes, when it is a plain push of the worktree's own commits no remote holds. */
function pushOf(command: string | null | undefined, worktree: WorktreeRow, input: RunningBoardInput): { count: number; remote: string } | null {
  if (!command) return null;
  const remote = plainPushRemote(input.commandReads.get(command), worktree.branch);
  const unpushed = input.activity.get(worktree.id)?.unpushed ?? null;
  return remote !== null && unpushed !== null && unpushed > 0 ? { count: unpushed, remote } : null;
}

function askOfWait(wait: RunningWait, worktree: WorktreeRow, input: RunningBoardInput): RunningAsk {
  const answer = wait.answer ?? null;
  const activity = input.activity.get(worktree.id);
  const base = { kind: 'atlas' as const, waitKey: wait.key, sinceMs: wait.since, line: null, command: null, path: null, notCommitted: null, openThere: wait.opensHere, folder: wait.folderRoot ?? null };
  if (answer?.kind === 'command') {
    const read = input.commandReads.get(answer.command);
    const push = pushOf(answer.command, worktree, input);
    const notCommitted = activity?.uncommitted ?? null;
    // Allowed here only what the row shows whole; a cut, masked or unread command is answered there.
    const whole = read?.whole === true;
    return {
      ...base,
      question: push ? { kind: 'push', ...push } : { kind: 'command' },
      line: read?.line ?? null,
      command: answer.command,
      notCommitted: push && notCommitted !== null && notCommitted > 0 ? notCommitted : null,
      choices: whole ? ANSWERS : [],
    };
  }
  if (answer?.kind === 'outsideAccess') return { ...base, question: { kind: 'outsideAccess' }, path: answer.path, choices: ANSWERS };
  return { ...base, question: { kind: 'card', action: wait.ask?.action ?? null, target: wait.ask?.target ?? null, card: wait.ask?.card ?? null }, choices: [] };
}

// ---------------------------------------------------------------- signs

function openStepOf(steps: readonly AgentStep[] | undefined): AgentStep | null {
  const last = steps?.at(-1);
  return last && last.endedAtMs === null ? last : null;
}

const newest = (...times: Array<number | null | undefined>) =>
  times.reduce<number | null>((best, time) => (time != null && (best === null || time > best) ? time : best), null);

function recordSignOf(steps: readonly AgentStep[] | undefined): number | null {
  return newest(...(steps ?? []).flatMap(step => [step.startedAtMs, step.endedAtMs]));
}

function activityOfAge(lastSignAtMs: number | null, nowMs: number): AgentActivity {
  if (lastSignAtMs === null) return 'noSign';
  const age = nowMs - lastSignAtMs;
  if (age < ACTIVE_WITHIN_MS) return 'active';
  return age < QUIET_AFTER_MS ? 'noSign' : 'quiet';
}

const atMost = (activity: AgentActivity, cap: AgentActivity): AgentActivity => (activity === 'quiet' && cap === 'noSign' ? 'noSign' : activity);

function runningStep(step: AgentStep, hand: HandSigns | undefined): RunningStep {
  const kind = step.line.kind;
  const compiling = (kind === 'build' || kind === 'test' || kind === 'rustBuild' || kind === 'rustTest') && step.endedAtMs === null && (hand?.rustCores ?? 0) >= COMPILING_CORES;
  return { step, kind: compiling ? 'compiling' : kind, running: step.endedAtMs === null };
}

function subagentOf(run: SubagentRun, nowMs: number, leadBusy: boolean, waiting: boolean): RunningSubagent {
  const recent = run.steps?.recent ?? [];
  const open = openStepOf(recent);
  const last = recent.at(-1) ?? null;
  const lastSignAtMs = newest(recordSignOf(recent), run.lastRecordAtMs, run.startedAtMs);
  // A subagent has no program of its own to match yet: only its records count, and an open step
  // while its lead's programs are busy is never called quiet.
  const activity = atMost(activityOfAge(lastSignAtMs, nowMs), open && leadBusy ? 'noSign' : 'quiet');
  const failed = last !== null && last.endedAtMs !== null && last.failed;
  const state: RunningSubagentState = waiting ? 'waiting' : activity === 'quiet' ? 'quiet' : failed ? 'failed' : 'working';
  const sinceMs = open ? open.startedAtMs : state === 'quiet' ? lastSignAtMs : (last?.startedAtMs ?? null);
  return {
    number: run.number,
    id: run.id ?? null,
    type: run.type,
    task: run.task ?? null,
    state,
    activity,
    step: last ? runningStep(last, undefined) : null,
    sinceMs,
    startedAtMs: run.startedAtMs ?? null,
    lifted: state !== 'working',
  };
}

/** The newest step of several hands: the one running that began last, else the one that ended last. */
function newestOf<T extends { step: AgentStep }>(steps: readonly T[]): T | null {
  const running = steps.filter(each => each.step.endedAtMs === null);
  const time = (each: T) => each.step.endedAtMs ?? each.step.startedAtMs;
  return (running.length > 0 ? running : steps).reduce<T | null>((best, each) => (best === null || time(each) > time(best) ? each : best), null);
}

/** Whether the lead's step only starts subagents, so theirs are the work. */
const startsSubagents = (step: AgentStep, subagents: number) => subagents > 0 && step.endedAtMs === null && SUBAGENT_TOOLS.has(step.tool);

/** The lead's last step, unless it wrote something after that ended. */
function stepSinceAnswer(recent: readonly AgentStep[], answeredAtMs: number | null): AgentStep | null {
  const last = recent.at(-1) ?? null;
  return last?.endedAtMs != null && answeredAtMs !== null && answeredAtMs > last.endedAtMs ? null : last;
}

/**
 * The step an agent's row takes its time from: the lead's own while it runs, else the newest of the
 * lead and its subagents. A step the lead answered after belongs to what it did before. `null` with no step
 * read. O(subagents).
 */
export function newestStepOf(agent: Pick<RunningAgent, 'recent' | 'allSubagents' | 'answeredAtMs'>): RunningStep | null {
  const last = stepSinceAnswer(agent.recent, agent.answeredAtMs);
  const lead = last && !startsSubagents(last, agent.allSubagents.length) ? [{ step: last, kind: last.line.kind, running: last.endedAtMs === null }] : [];
  if (lead[0]?.running) return lead[0];
  return newestOf([...lead, ...agent.allSubagents.flatMap(subagent => (subagent.step ? [subagent.step] : []))]);
}

/**
 * Which subagent waits for its person, when the session list says the session waits: the lead's
 * own step only starts subagents, so the request is a subagent's; the one whose open step began
 * last is the one stopped on it. `null` when the lead asks itself.
 */
function waitingSubagent(session: AgentSessionRow): number | null {
  if (session.state !== 'waitingApproval') return null;
  const lead = openStepOf(session.steps?.recent);
  if (!lead || !SUBAGENT_TOOLS.has(lead.tool)) return null;
  let found: { number: number; at: number } | null = null;
  for (const run of session.subagents?.running ?? []) {
    const open = openStepOf(run.steps?.recent);
    if (open && (!found || open.startedAtMs > found.at)) found = { number: run.number, at: open.startedAtMs };
  }
  return found?.number ?? null;
}

// ---------------------------------------------------------------- board

/** The key of an agent known by its Atlas conversation alone. */
export const conversationAgentKey = (conversation: string): string => `chat:${conversation}`;

interface Candidate {
  key: string;
  tool: RunningTool;
  pid: number | null;
  startedAtMs: number | null;
  home: WorktreeRow;
  isVisitor?: boolean;
  worktreeIds: Set<string>;
  session: AgentSessionRow | null;
  wait: RunningWait | null;
  turnSinceMs?: number;
  name?: string | null;
  terminal: TerminalProgram | null;
}

const GROUP_OF_STATE: Record<RunningAgentState, RunningGroupKey> = {
  asks: 'needsYou',
  waitingApproval: 'needsYou',
  waitingAnswer: 'needsYou',
  failed: 'trouble',
  quiet: 'trouble',
  endedWithWork: 'trouble',
  working: 'working',
  finished: 'finished',
  idle: 'idle',
};

/** The program an agent's key was made from, also after it ended; `null` for a conversation known only by its request. */
export function pidOfAgentKey(key: string): number | null {
  const pid = /^agent:(\d+)$/.exec(key)?.[1];
  return pid === undefined ? null : Number(pid);
}

function toolUsesOf(session: AgentSessionRow | null, runs: readonly SubagentRun[]): ToolUseStep[] {
  const counts = new Map<number, number>();
  for (const { atMs, count } of [...(session?.toolUses ?? []), ...runs.flatMap(run => run.toolUses)]) counts.set(atMs, (counts.get(atMs) ?? 0) + count);
  return [...counts].map(([atMs, count]) => ({ atMs, count })).sort((a, b) => a.atMs - b.atMs);
}

function candidatesOf(input: RunningBoardInput): Candidate[] {
  const byKey = new Map<string, Candidate>();
  const sessionsByPid = new Map(input.sessions.map(session => [session.pid, session]));
  const worktreeById = new Map(input.worktrees.map(worktree => [worktree.id, worktree]));
  for (const worktree of input.worktrees) {
    if (worktree.missing) continue;
    for (const process of worktree.agentProcesses) {
      const key = `agent:${process.pid}`;
      const held = byKey.get(key);
      if (held) {
        held.worktreeIds.add(worktree.id);
        if (held.isVisitor && process.standsHere) Object.assign(held, { home: worktree, isVisitor: false });
        continue;
      }
      const session = process.tool === 'claudeCode' ? (sessionsByPid.get(process.pid) ?? null) : null;
      const listedAt = session ? worktreeById.get(session.worktreeId) : undefined;
      const home = listedAt ?? worktree;
      byKey.set(key, {
        key,
        tool: process.tool,
        pid: process.pid,
        startedAtMs: process.startedAt === null ? null : process.startedAt * 1000,
        home,
        isVisitor: !listedAt && !process.standsHere,
        worktreeIds: new Set([home.id, worktree.id]),
        session,
        wait: null,
        terminal: process.terminal,
      });
    }
  }
  // A session the list names whose program no worktree lists still is an agent at work.
  for (const session of input.sessions) {
    const key = `agent:${session.pid}`;
    const home = worktreeById.get(session.worktreeId);
    if (byKey.has(key) || !home || home.missing) continue;
    byKey.set(key, { key, tool: 'claudeCode', pid: session.pid, startedAtMs: null, home, worktreeIds: new Set([home.id]), session, wait: null, terminal: null });
  }
  // No start of its own: a conversation keeps its number from one turn to the next, and while its card waits.
  for (const turn of input.turns) {
    const home = worktreeHolding(input.worktrees, turn.folder);
    const key = conversationAgentKey(turn.conversation);
    if (home && !home.missing) byKey.set(key, { key, tool: 'atlas', pid: null, startedAtMs: null, home, worktreeIds: new Set([home.id]), session: null, wait: null, turnSinceMs: turn.startedAtMs, name: turn.agent, terminal: null });
  }
  // One request per conversation, the oldest; the conversation is an agent of its own.
  const oldest = new Map<string, RunningWait>();
  for (const wait of input.waits) {
    const conversation = conversationOf(wait.key);
    const held = oldest.get(conversation);
    if (!held || wait.since < held.since || (wait.since === held.since && compareText(wait.key, held.key) < 0)) oldest.set(conversation, wait);
  }
  const waits = [...oldest.entries()].sort(([a, left], [b, right]) => left.since - right.since || compareText(a, b));
  for (const [conversation, wait] of waits) {
    const worktree = worktreeHolding(input.worktrees, waitPath(wait));
    if (!worktree || worktree.missing) continue;
    const key = conversationAgentKey(conversation);
    byKey.set(key, { key, tool: 'atlas', pid: null, startedAtMs: wait.since, home: worktree, worktreeIds: new Set([worktree.id]), session: null, wait, terminal: null });
  }
  return [...byKey.values()];
}

function buildAgent(candidate: Candidate, input: RunningBoardInput, memory: RunningMemory, holders: ReadonlyMap<string, readonly string[]>): RunningAgent {
  const { nowMs } = input;
  const { session, home } = candidate;
  const hand = candidate.pid === null ? undefined : memory.hands.get(candidate.pid);
  const steps = session?.steps;
  const recent = steps?.recent ?? [];
  const open = openStepOf(recent);
  const answeredAtMs = steps?.answeredAtMs ?? null;
  const last = stepSinceAnswer(recent, answeredAtMs);
  const finishedAtMs = newest(recent.at(-1)?.endedAtMs, answeredAtMs);
  const sharesWith = (holders.get(home.id) ?? []).filter(key => key !== candidate.key);
  const alone = sharesWith.length === 0;
  const pulse = input.pulse?.[home.id];
  const fileSign = alone ? (pulse?.lastChangeAtMs ?? null) : null;
  const cpuAtMs = hand?.cpuAtMs ?? [];
  const leadBusy = (cpuAtMs.at(-1) ?? -Infinity) >= nowMs - ACTIVE_WITHIN_MS;

  const waitingNumber = session ? waitingSubagent(session) : null;
  const runs = (session?.subagents?.status === 'read' ? session.subagents.running : []).toSorted((a, b) => a.number - b.number);
  const allSubagents = runs.map(run => subagentOf(run, nowMs, leadBusy, run.number === waitingNumber));

  // Its start is a sign only where its steps are read: without them, a long life says nothing of the last ten minutes.
  const ownSign = newest(recordSignOf(recent), answeredAtMs, cpuAtMs.at(-1), fileSign, steps ? candidate.startedAtMs : null, candidate.wait?.since);
  const lastSignAtMs = newest(ownSign, ...runs.map(run => newest(recordSignOf(run.steps?.recent), run.lastRecordAtMs)));
  let activity = activityOfAge(lastSignAtMs, nowMs);
  // A running command whose every program is gone is quiet after two minutes, however recent its record.
  const programsGone =
    open !== null &&
    open.line.full !== null &&
    hand?.programsNow === false &&
    hand.programsGoneAtMs !== null &&
    nowMs - Math.max(open.startedAtMs, hand.programsGoneAtMs) >= PROGRAMS_GONE_QUIET_MS;
  if (programsGone) activity = 'quiet';
  // A background job keeps its agent at work while its programs live.
  if ((steps?.background.length ?? 0) > 0 && hand?.programsNow !== false && !programsGone) activity = atMost(activity, 'noSign');

  const lifted = allSubagents.filter(subagent => subagent.lifted);
  const background = (steps?.background ?? []).map(step => runningStep(step, hand));

  // A step left open that gave no sign for ten minutes, or whose programs are gone, is not running.
  const leadWorks = open !== null && !programsGone && !startsSubagents(open, runs.length) && activityOfAge(ownSign, nowMs) !== 'quiet';
  const subagentWorks = allSubagents.some(subagent => subagent.step?.running && subagent.activity !== 'quiet');
  const newestStep = newestStepOf({ recent, allSubagents, answeredAtMs })?.step ?? null;
  const failedAndLeft = newestStep !== null && newestStep.failed && newestStep.endedAtMs !== null && nowMs - newestStep.endedAtMs >= FAILED_AFTER_MS;

  let state: RunningAgentState;
  let liftedBy: RunningSubagent | null = null;
  if (candidate.wait) state = 'asks';
  else if (candidate.turnSinceMs !== undefined) state = 'working';
  else if (session?.state === 'waitingApproval' || session?.state === 'waitingAnswer') {
    state = session.state;
    liftedBy = lifted.find(subagent => subagent.state === 'waiting') ?? null;
  } else if (session?.state === 'failed') state = 'failed';
  else if (session?.state === 'replied' && background.length === 0 && !subagentWorks) {
    state = input.seen.has(finishSeenKey(candidate.key, finishedAtMs)) ? 'idle' : 'finished';
  } else if (leadWorks || subagentWorks) state = 'working';
  else if (failedAndLeft) state = 'failed';
  else state = activity === 'quiet' ? 'quiet' : 'working';

  const activityFiles = input.activity.get(home.id);
  const files = creditedFilesOf(activityFiles, sharesWith.length + 1);
  const line: RunningLeadLine = candidate.turnSinceMs !== undefined && !candidate.wait ? { kind: 'turn', sinceMs: candidate.turnSinceMs } : leadLineOf({ state, activity, open, last, restsSinceMs: finishedAtMs, hand, runs: allSubagents.length, lastSignAtMs, cpuAtMs, files, session });

  const ask = candidate.wait ? askOfWait(candidate.wait, home, input) : outsideAskOf(candidate, state, liftedBy?.state === 'waiting' ? liftedBy.step : open ? runningStep(open, hand) : null, input);
  const name = session ? sessionNameOf(session.name) : candidate.tool === 'atlas' ? sessionNameOf(candidate.wait?.agent ?? candidate.name) : null;
  return {
    key: candidate.key,
    tool: candidate.tool,
    pid: candidate.pid,
    startedAtMs: candidate.startedAtMs,
    isListed: session !== null,
    goesOn: session?.state === 'working' || session?.state === 'replied',
    isVisitor: candidate.isVisitor === true,
    name,
    terminal: candidate.terminal ?? (candidate.startedAtMs === null ? (memory.known.get(candidate.key)?.terminal ?? null) : null),
    branch: home.branch,
    worktreeId: home.id,
    folder: home.path,
    worktreeIds: [...candidate.worktreeIds],
    group: GROUP_OF_STATE[state],
    state,
    liftedBy,
    activity,
    lastSignAtMs,
    line,
    ask,
    allSubagents,
    background,
    sharesWith,
    model: session?.model ?? null,
    recent: [...recent],
    contextTokens: steps?.contextTokens ?? null,
    answeredAtMs,
    toolUsesPer20s: toolUsesOf(session, runs),
    heardFrom: session?.heardFrom ?? [],
    seenKey: state === 'finished' || state === 'idle' ? finishSeenKey(candidate.key, finishedAtMs) : null,
  };
}

function leadLineOf(facts: {
  state: RunningAgentState;
  activity: AgentActivity;
  open: AgentStep | null;
  last: AgentStep | null;
  /** When its last command ended or it last wrote, whichever is later. */
  restsSinceMs: number | null;
  hand: HandSigns | undefined;
  runs: number;
  lastSignAtMs: number | null;
  cpuAtMs: readonly number[];
  files: CreditedFiles | null;
  session: AgentSessionRow | null;
}): RunningLeadLine {
  const { state, activity, open, last, hand } = facts;
  if (state === 'finished' || state === 'idle') return { kind: 'finished', endedAtMs: facts.restsSinceMs, files: facts.files, sinceMs: null };
  if (state === 'quiet' && facts.lastSignAtMs !== null) return { kind: 'quiet', last: last ? runningStep(last, hand) : null, sinceMs: facts.lastSignAtMs };
  if (!facts.session?.steps) return { kind: 'programs', programs: [...(hand?.programs ?? [])], sinceMs: null };
  if (open && SUBAGENT_TOOLS.has(open.tool) && facts.runs > 0) return { kind: 'waitsForSubagents', count: facts.runs, sinceMs: open.startedAtMs };
  if (open) {
    const noCpuSinceMs = activity === 'active' ? null : Math.max(open.startedAtMs, facts.cpuAtMs.at(-1) ?? -Infinity);
    return { kind: 'step', step: runningStep(open, hand), sinceMs: open.startedAtMs, tookMs: null, noCpuSinceMs };
  }
  if (last && activity === 'active') {
    return { kind: 'step', step: runningStep(last, hand), sinceMs: last.startedAtMs, tookMs: (last.endedAtMs ?? last.startedAtMs) - last.startedAtMs, noCpuSinceMs: null };
  }
  return { kind: 'noStep', sinceMs: facts.restsSinceMs };
}

function outsideAskOf(candidate: Candidate, state: RunningAgentState, step: RunningStep | null, input: RunningBoardInput): RunningAsk | null {
  if (state !== 'waitingApproval' && state !== 'waitingAnswer') return null;
  if (candidate.tool === 'atlas') return null;
  return {
    kind: 'outside',
    tool: candidate.tool,
    waitsFor: state === 'waitingApproval' ? 'approval' : 'answer',
    terminal: candidate.terminal,
    folder: candidate.home.path,
    question: candidate.session?.steps?.question ?? null,
    push: state === 'waitingApproval' ? pushOf(step?.step.line.full, candidate.home, input) : null,
    step,
    sinceMs: step?.running ? step.step.startedAtMs : null,
  };
}

/** The seen set's key for one finish: a later finish of the same agent shows again. */
const finishSeenKey = (key: string, endedAtMs: number | null) => `${key}@${endedAtMs ?? 'unknown'}`;

/** An agent program that left, with every worktree it was last seen at work in. */
export interface LastLeft {
  agent: LeftAgent;
  startedAtMs: number | null;
  worktrees: WorktreeRow[];
}

/** Who left, by key. A later program that took a pid stands for it. O(worktrees + left agents). */
export function lastLeftOf(worktrees: readonly WorktreeRow[]): ReadonlyMap<string, LastLeft> {
  const byKey = new Map<string, LastLeft>();
  for (const worktree of worktrees) {
    for (const agent of worktree.missing ? [] : (worktree.leftAgents ?? [])) {
      const key = `agent:${agent.pid}`;
      const held = byKey.get(key);
      if (!held || agent.lastHereMs > held.agent.lastHereMs) byKey.set(key, { agent, startedAtMs: agent.startedAt === null ? null : agent.startedAt * 1000, worktrees: [worktree] });
      else if (agent.lastHereMs === held.agent.lastHereMs) held.worktrees.push(worktree);
    }
  }
  return byKey;
}

/** The worktree whose files an agent left not committed: its home where the page saw it at work, else one that surely holds some. */
function worktreeLeft({ worktrees }: LastLeft, remembered: Remembered | null, input: RunningBoardInput): WorktreeRow | null {
  const uncommittedIn = ({ id }: WorktreeRow) => input.activity.get(id)?.uncommitted ?? null;
  const home = remembered && input.worktrees.find(({ id, missing }) => id === remembered.worktreeId && !missing);
  if (home) return uncommittedIn(home) === 0 ? null : home;
  return worktrees.find(worktree => (uncommittedIn(worktree) ?? 0) > 0) ?? null;
}

function leftAgent(key: string, { agent, startedAtMs }: LastLeft, worktree: WorktreeRow, remembered: Remembered | null, files: CreditedFiles | null): RunningAgent {
  const { lastHereMs, program, terminal, tool } = agent;
  const hasEnded = program === 'ended';
  return {
    key,
    tool,
    pid: null,
    startedAtMs,
    isListed: false,
    goesOn: false,
    isVisitor: false,
    name: remembered?.name ?? null,
    terminal,
    branch: worktree.branch,
    worktreeId: worktree.id,
    folder: worktree.path,
    worktreeIds: [worktree.id],
    group: 'trouble',
    state: hasEnded ? 'endedWithWork' : 'quiet',
    liftedBy: null,
    activity: 'quiet',
    lastSignAtMs: lastHereMs,
    line: hasEnded ? { kind: 'ended', endedAtMs: lastHereMs, files, sinceMs: null } : { kind: 'quiet', last: null, sinceMs: lastHereMs },
    ask: null,
    allSubagents: [],
    background: [],
    sharesWith: [],
    model: null,
    recent: [],
    contextTokens: null,
    answeredAtMs: null,
    toolUsesPer20s: [],
    heardFrom: [],
    seenKey: `${key}@${program}:${lastHereMs}`,
  };
}

/**
 * Running's list from one set of reads and what it remembers: every agent once, in its group;
 * and the memory for the next read (arrival order, what it knew of who may leave). Groups
 * run Needs you, Failed or quiet, Working, Finished, Idle; inside a group, agents keep the order
 * they arrived in. O(agents * (steps + subagents) + worktrees * waits).
 */
export function runningBoardOf(input: RunningBoardInput, memory: RunningMemory): { board: RunningBoard; memory: RunningMemory } {
  const candidates = candidatesOf(input);
  const holders = new Map<string, string[]>();
  for (const candidate of candidates) {
    for (const id of candidate.worktreeIds) holders.set(id, [...(holders.get(id) ?? []), candidate.key]);
  }
  const built = candidates.map(candidate => asItRested(buildAgent(candidate, input, memory, holders), memory, input.nowMs));
  const live = new Set(built.map(agent => agent.key));
  const told = lastLeftOf(input.worktrees);
  const leftAgents = [...told].flatMap(([key, left]) => {
    const remembered = rememberedOf(memory, key, left.startedAtMs);
    const worktree = live.has(key) ? null : worktreeLeft(left, remembered, input);
    if (!worktree) return [];
    const files = creditedFilesOf(input.activity.get(worktree.id), (holders.get(worktree.id)?.length ?? 0) + 1);
    const agent = leftAgent(key, left, worktree, remembered, files);
    return agent.seenKey !== null && input.seen.has(agent.seenKey) ? [] : [agent];
  });

  const arrival = new Map<string, number>();
  let nextArrival = memory.nextArrival;
  const newcomers = built
    .filter(agent => !memory.arrival.has(agent.key))
    .sort((a, b) => (a.startedAtMs ?? Number.MAX_SAFE_INTEGER) - (b.startedAtMs ?? Number.MAX_SAFE_INTEGER) || compareText(a.key, b.key));
  for (const { key } of built) {
    const kept = memory.arrival.get(key);
    if (kept !== undefined) arrival.set(key, kept);
  }
  for (const { key } of newcomers) arrival.set(key, nextArrival++);
  for (const agent of leftAgents) arrival.set(agent.key, memory.arrival.get(agent.key) ?? nextArrival++);

  const agents = [...built, ...leftAgents];
  const order = (agent: RunningAgent) => arrival.get(agent.key) ?? Number.MAX_SAFE_INTEGER;
  const groups = RUNNING_GROUP_ORDER.map(key => ({ key, agents: agents.filter(agent => agent.group === key).sort((a, b) => order(a) - order(b)) })).filter(
    group => group.agents.length > 0,
  );
  const board: RunningBoard = {
    groups,
    counts: {
      agents: built.length,
      subagents: built.reduce((sum, agent) => sum + agent.allSubagents.length, 0),
      worktrees: new Set(input.worktrees.map(worktree => worktree.id)).size,
    },
  };
  return {
    board,
    memory: {
      hands: memory.hands,
      arrival,
      nextArrival,
      known: new Map([
        ...[...memory.known].filter(([key]) => told.has(key)),
        ...built.map(agent => [agent.key, rememberedAfter(memory, agent, input.nowMs)] as const),
      ]),
    },
  };
}

/** Every agent of the board in list order. */
export const boardAgents = (board: RunningBoard): RunningAgent[] => board.groups.flatMap(group => group.agents);

const seenListeners = new Set<() => void>();
/** Past this many the oldest are not kept through a reload. */
const SEEN_KEPT = 200;
const SEEN_KEY = 'ontology-atlas:work-status:seen-finishes';

function storedSeen(): ReadonlySet<string> {
  const stored = readStoredJson(SEEN_KEY, 'session');
  return new Set(Array.isArray(stored) ? stored.filter(key => typeof key === 'string') : []);
}

function keepSeen(keys: ReadonlySet<string>) {
  seenKeys = keys;
  writeStoredJson(SEEN_KEY, [...keys].slice(-SEEN_KEPT), 'session');
  seenListeners.forEach(listener => listener());
}

let seenKeys = storedSeen();

/** The finishes the person has looked at. They stay through a reload of the page and go as Atlas quits. */
export const runningSeen = {
  read: (): ReadonlySet<string> => seenKeys,
  subscribe(listener: () => void) {
    seenListeners.add(listener);
    return () => {
      seenListeners.delete(listener);
    };
  },
  mark(key: string) {
    if (seenKeys.has(key)) return;
    keepSeen(new Set([...seenKeys, key]));
  },
  reset() {
    keepSeen(new Set());
  },
};
