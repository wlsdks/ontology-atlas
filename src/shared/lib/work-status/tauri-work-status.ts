import { invoke, isTauri } from '@tauri-apps/api/core';

import type {
  AgentSessionsRead, CommandLineRead, ComputerInALine, FilePulseRead, LastWords, LoadAnswer, NextPort, OpenWorktree, ServerEnded, ServerStopInput, ServerStopped, StepTrailRead, WorkStatusSnapshot, WorktreeActivity,
} from '@/shared/contract/work-status';

import { offer, press } from '../atlas-client/act';
import { call, type Reply } from '../atlas-client/call';
import './tauri-cleanup';

export type * from '@/shared/contract/work-status';

/** The person has to choose the code folder before Running reads it. */
export const isUngranted = (status: WorkStatusSnapshot['status'] | 'late' | undefined): boolean =>
  status === 'ungranted' || status === 'ungranted-newer';

/**
 * Switch commands run on Rust's pool, so two sent together may apply in either order. Each waits for
 * the one before it: the last switch the page sends is the one Rust holds. Load's "off" waits up to
 * four seconds for a sample that hangs, and any switch sent after it arrives that much later.
 */
let switchesInOrder: Promise<unknown> = Promise.resolve();

function sendSwitch(command: string, args?: Record<string, unknown>): Promise<void> {
  if (!isWorkStatusAvailable()) return Promise.resolve();
  const send = () => (args ? invoke(command, args) : invoke(command));
  const sent = switchesInOrder.then(send, send);
  switchesInOrder = sent;
  return sent.then(() => undefined);
}

/** The answer of every read outside the app: there is nothing to read, which is no failure. */
export const NO_APP = { kind: 'ok', value: null } as const;

export function isWorkStatusAvailable(): boolean {
  return typeof window !== 'undefined' && isTauri();
}

export async function readWorkStatus(repositoryPath: string): Promise<Reply<WorkStatusSnapshot | null>> {
  return isWorkStatusAvailable() ? call('work_status_read', { repositoryPath }) : NO_APP;
}

/** Changes when a worktree is added, removed, locked, unlocked or committed to; costs no process. */
export async function readWorkStatusFingerprint(repositoryPath: string): Promise<Reply<string | null>> {
  return isWorkStatusAvailable() ? call('work_status_fingerprint', { repositoryPath }) : NO_APP;
}

/** One stamp per worktree id from stats of its `HEAD`, `index` and reflog and of the refs it is measured against; costs no process. */
export async function readActivityStamps(repositoryPath: string, baseBranch: string | null): Promise<Reply<Record<string, string> | null>> {
  return isWorkStatusAvailable() ? call('work_status_activity_stamps', { repositoryPath, baseBranch }) : NO_APP;
}

/** One worktree's newest commit subjects and uncommitted files: two `git` processes, one read at a time. */
export async function readWorktreeActivity(repositoryPath: string, worktreeId: string, baseBranch: string | null): Promise<Reply<WorktreeActivity | null>> {
  return isWorkStatusAvailable() ? call('work_status_activity', { repositoryPath, worktreeId, baseBranch }) : NO_APP;
}

/**
 * What each Claude Code session in the repository's worktrees says of itself, and how the last read
 * went. Rust paces the read (one `claude agents --json` in ten seconds, with no network) and
 * answers from its last list in between; `null` while a read runs, so the caller keeps what it had.
 * `heldSerial` is the `readSerial` of the answer the caller holds, sent only as a plain integer: an
 * answer unchanged since comes without rows.
 */
export async function readAgentSessions(repositoryPath: string | null, heldSerial: number | null, steps = false): Promise<Reply<AgentSessionsRead | null>> {
  if (!isWorkStatusAvailable()) return NO_APP;
  const readSerial = heldSerial !== null && Number.isSafeInteger(heldSerial) && heldSerial >= 0 ? heldSerial : null;
  return call('work_status_agent_sessions', { repositoryPath, readSerial, steps });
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
export async function readStepTrail(repositoryPath: string, since: number | null): Promise<Reply<StepTrailRead | null>> {
  return isWorkStatusAvailable() ? call('work_status_step_trail', { repositoryPath, since }) : NO_APP;
}

/**
 * What the person last asked of the opened session and what its agent answered since. `null` names no
 * session: Rust lets go of what it held.
 */
export async function readLastWords(repositoryPath: string, openedPid: number | null): Promise<Reply<LastWords | null>> {
  return isWorkStatusAvailable() ? call('work_status_last_words', { repositoryPath, openedPid }) : NO_APP;
}

/**
 * The counted file changes of the worktrees drawn as rooms. Asking starts or narrows the one
 * watcher to those worktrees; Rust answers from memory, so every notice since the last ask arrives
 * in one answer. `null` where this system has no pulse.
 */
export async function readFilePulse(repositoryPath: string, worktreeIds: readonly string[]): Promise<Reply<FilePulseRead | null>> {
  return isWorkStatusAvailable() ? call('work_status_file_pulse', { repositoryPath, worktreeIds }) : NO_APP;
}

/** Whether anything changed in the worktree the open folder stands in; `null` outside a repository. It starts the pulse's watcher for every worktree of the repository while the pulse is on. */
export async function readOpenWorktree(vaultPath: string): Promise<Reply<OpenWorktree | null>> {
  return isWorkStatusAvailable() ? call('work_status_open_worktree', { vaultPath }) : NO_APP;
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
export async function readCommandLine(command: string): Promise<Reply<CommandLineRead | null>> {
  return isWorkStatusAvailable() ? call('work_status_command_line', { command }) : NO_APP;
}

/** Tells Rust whether the person leaves the pulse on. Off ends the watcher and drops every count. */
export async function setFilePulseRead(on: boolean): Promise<void> {
  await sendSwitch('work_status_set_file_pulse', { on });
}

/** Session pids one ask sends at most, as Rust caps them. */
export const MAX_SESSION_PIDS = 64;

/**
 * One load sample: one process listing, one usage read per process under an agent, three reads for
 * the Mac; `sessionPids` are sessions the page shows, summed by their own command trees. `null`
 * while Rust holds load off; where this system has no load read, the answer is unknown with its
 * reason.
 * `stepStartsMs` gives, by session pid, when that session's step now started, for `stepCpuCores`;
 * sent only when given, and only for the pids sent.
 */
export async function readLoad(
  repositoryPath: string,
  sessionPids: readonly number[] = [],
  stepStartsMs?: Record<number, number>,
): Promise<Reply<LoadAnswer | null>> {
  if (!isWorkStatusAvailable()) return NO_APP;
  const pids = sessionPids.slice(0, MAX_SESSION_PIDS);
  if (stepStartsMs === undefined) return call('work_status_load', { repositoryPath, sessionPids: pids });
  const starts: Record<number, number> = {};
  for (const pid of pids) {
    const at = stepStartsMs[pid];
    if (at !== undefined && Number.isSafeInteger(at)) starts[pid] = at;
  }
  return call('work_status_load', { repositoryPath, sessionPids: pids, stepStartsMs: starts });
}

/** The last five servers of the repository's worktrees that ended since Atlas started, by the readings `readLoad` makes: ask after its answer. */
export async function readServersEnded(repositoryPath: string): Promise<Reply<ServerEnded[] | null>> {
  return isWorkStatusAvailable() ? call('work_status_servers_ended', { repositoryPath }) : NO_APP;
}

/** A free port for the next server of each worktree, in the order asked. It tries the ports, so ask only while they show. */
export async function readNextPorts(repositoryPath: string, worktreeIds: string[]): Promise<Reply<NextPort[] | null>> {
  return isWorkStatusAvailable() ? call('work_status_ports_next', { repositoryPath, worktreeIds }) : NO_APP;
}

/** This Mac in a few figures, of the reading `readLoad` shares: no repository, no program and no folder. */
export async function readThisComputer(): Promise<Reply<ComputerInALine | null>> {
  return isWorkStatusAvailable() ? call('work_status_this_computer', {}) : NO_APP;
}

/**
 * Tells Rust whether load is read now: switched on and the screen visible. Off drops the previous
 * sample, so the first sample after it carries no CPU figure.
 */
export async function setLoadRead(on: boolean): Promise<void> {
  await sendSwitch('work_status_set_load', { of: 'work', on });
}

/** Tells Rust whether the person leaves load on, which the panel under the menu-bar item obeys with no screen open. */
export async function setLoadAllowed(on: boolean): Promise<void> {
  await sendSwitch('work_status_set_load', { of: 'menu-bar-panel', on });
}

/** A server as its row shows it. */
export type ShownServer = Omit<ServerStopInput, 'repositoryPath'>;

/**
 * What became of a stop. `not-stopped`: nothing was sent, for the reason in `code`. `unknown`: it was
 * sent, or may have been, and nobody can tell whether the server ended.
 */
export type ServerStop = ServerStopped | { kind: 'unknown' } | { kind: 'not-stopped'; code: string };

/** Asks Rust to stop `server`, with one `SIGTERM`, while it is still what its row shows. */
export async function stopServer(repositoryPath: string, server: ShownServer): Promise<ServerStop> {
  const offered = await offer('server_stop', { repositoryPath, ...server });
  const answer = offered.kind === 'ok' ? await press(offered.value) : offered;
  if (answer.kind === 'failed') return { kind: 'not-stopped', code: answer.failure.code };
  const became = answer.kind === 'ok' ? answer.value[0] : undefined;
  if (became?.kind === 'not-done') return { kind: 'not-stopped', code: became.failure.code };
  return became?.kind === 'done' ? became.did : { kind: 'unknown' };
}
