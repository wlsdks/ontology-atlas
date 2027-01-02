import type { StartedTask, TaskTerminal, ToldByAgent } from '@/shared/lib/started-work/started-work-link';
import { agentOf } from '@/shared/lib/started-work/task-agents';

import { goesOnHereOf } from './goes-on-here';
import { agentTerminalOf, hasEnded, type AgentDoing, runsAgent } from './task-terminals';
import type { Monitor } from '../monitor-view';
import { listRowsOf, type ListRow } from '../../ui/sessions/list-layout';

/** After an agent's end Monitor may still draw what it read before: it asks every 2 seconds, and an answer takes a moment. */
const READ_BEFORE_END_MS = 4000;

export type WorkRow =
  /** `session` is the task's agent as Monitor reads it, once it does; `here` every session read in its folder, by key. */
  | { kind: 'task'; key: string; task: StartedTask; session: ListRow | null; here: readonly string[] }
  /** An agent started elsewhere that waits for the person: it stands among the tasks while it does. */
  | { kind: 'session'; key: string; session: ListRow };

export interface WorkRows {
  rows: WorkRow[];
  /** Agents in terminals that are not Atlas's own, and the built-in one, that wait for nothing. */
  elsewhere: ListRow[];
  /** Agents in Atlas's own terminals that wait for nothing and are no task's: a chat's, or one in a tab of any project's folder. */
  inside: ListRow[];
}

/** The session on show, once the board tells of it no more: it ended, and says so until the person opens something else. */
function endedOnShow({ selected }: Pick<Monitor, 'selected'>, listed: readonly ListRow[]): ListRow[] {
  if (selected === null || selected.endedAtMs === null || listed.some(({ key }) => key === selected.key)) return [];
  return [asEnded(selected, selected.endedAtMs)];
}

const asEnded = (session: Monitor['sessions'][number], endedAtMs: number): ListRow =>
  ({ ...session, group: 'idle', agent: { ...session.agent, pid: null, state: 'idle', group: 'idle', line: { kind: 'ended', endedAtMs, files: null, sinceMs: null }, sharesWith: [], seenKey: null } });

/**
 * The sessions of other apps that ended lately and can go on here: a person who ends one there finds it when they
 * come. The newest of a worktree, and none where a task or another agent is by now; of the project's own folder,
 * where many work side by side, each.
 */
function endedToGoOnWith({ sessions, worktrees, switches }: Pick<Monitor, 'sessions' | 'worktrees' | 'switches'>, listed: readonly ListRow[], hasTask: (worktree: string) => boolean): ListRow[] {
  const taken = new Set(listed.filter(({ agent, endedAtMs }) => !agent.isVisitor && endedAtMs === null).map(({ agent }) => agent.worktreeId));
  const shown = new Set(listed.map(({ key }) => key));
  const newest = new Map<string, ListRow & { endedAtMs: number }>();
  for (const session of sessions) {
    const { agent, endedAtMs } = session;
    const at = agent.worktreeId;
    const goesOn = goesOnHereOf(agent, worktrees, switches.list);
    if (endedAtMs === null || at === null || hasTask(at) || agent.terminal === 'atlas' || goesOn === null) continue;
    const isOneOfMany = goesOn.in === 'ownFolder';
    if (!isOneOfMany && taken.has(at)) continue;
    const place = isOneOfMany ? session.key : at;
    if ((newest.get(place)?.endedAtMs ?? -Infinity) < endedAtMs) newest.set(place, { ...asEnded(session, endedAtMs), endedAtMs });
  }
  return [...newest.values()].filter(({ key }) => !shown.has(key));
}

/** The sessions of a task: the one its row tells of, and those that ended in its folder, which the board soon drops and the charts still draw. */
export function sessionKeysOf({ task, session }: Extract<WorkRow, { kind: 'task' }>, { worktrees, sessions }: Pick<Monitor, 'worktrees' | 'sessions'>): string[] {
  const folder = worktrees.find(({ path }) => trimSlash(path) === trimSlash(task.folder))?.id;
  const ended = sessions.filter(({ agent, endedAtMs }) => endedAtMs !== null && folder !== undefined && agent.worktreeId === folder && agent.tool !== 'atlas' && !agent.isVisitor);
  return [...(session ? [session.key] : []), ...ended.map(({ key }) => key).filter((key) => key !== session?.key)];
}

export const waitsForPerson = (session: ListRow | null): session is ListRow => session !== null && session.group === 'needsYou' && session.agent.ask !== null;

/** The task's agent runs in its folder and Atlas did not open it: a second one there would meet it in one conversation. */
export const runsElsewhere = (task: StartedTask, session: ListRow | null): boolean => session !== null && session.agent.tool === agentOf(task.program)?.tool && session.endedAtMs === null && hasEnded(task);

/** `unheard`: Claude Code had the time to load, and its own list names no session yet, so it asks something. */
export type SeenDoing = AgentDoing | 'unheard';

/** Longer than Claude Code takes to load and Monitor to read its list. */
const LOADS_WITHIN_MS = 12_000;

export const seenDoing = (doing: AgentDoing, startingSinceMs: number | undefined, nowMs: number): SeenDoing =>
  doing === 'starts' && startingSinceMs !== undefined && nowMs - startingSinceMs >= LOADS_WITHIN_MS ? 'unheard' : doing;

const toldDoing = ({ told }: TaskTerminal): AgentDoing => (told?.state === 'working' ? 'works' : told?.state ? 'rests' : 'runs');

/**
 * What a task's agent does. Before Claude Code's own list names its session, it loads or asks whether to trust
 * the folder, also where the list cannot be read: a first-time user has no session it could name. Where the
 * person switched the list off, this system never reads it, or the session left it again, only its program
 * is known to run.
 */
export function agentDoingOf({ task, session }: Extract<WorkRow, { kind: 'task' }>, begun: ReadonlySet<string>, sessionList: Monitor['sessionList']): AgentDoing {
  if (!task.terminals.some(runsAgent)) return 'rests';
  if (task.otherAgent !== null) return toldDoing(agentTerminalOf(task)!);
  if (session?.agent.isListed) return session.agent.state === 'working' ? 'works' : 'rests';
  const isNeverRead = sessionList === 'off' || sessionList === 'unsupported';
  return !isNeverRead && !begun.has(agentTerminalOf(task)!.id) ? 'starts' : 'runs';
}

const trimSlash = (path: string) => path.replace(/\/+$/, '');
/** `null` where it waits for nobody. A wait nobody saw begin stands after those with a time: a guess would put a new one before an older. */
export function waitingSinceOf(row: WorkRow): number | null {
  if (waitsForPerson(row.session)) return row.session.agent.ask?.sinceMs ?? Number.MAX_SAFE_INTEGER;
  const told = row.kind === 'task' && row.task.otherAgent !== null && !hasEnded(row.task) ? agentTerminalOf(row.task)?.told : null;
  return told && TOLD_TO_WAIT.has(told.state) ? (told.since ?? Number.MAX_SAFE_INTEGER) : null;
}
const TOLD_TO_WAIT: ReadonlySet<ToldByAgent['state']> = new Set(['waitsForLeave', 'waitsForAnswer', 'waitsForSignIn', 'waits']);

/**
 * The rows of the list: who waits first, the longest wait before the others, then the tasks from the
 * newest start to the oldest, so a row's place says nothing that changes while its agent works.
 * `endedAtMs` is when each task's agent was seen to end: one that has just ended no longer waits.
 * `isProjectTab` tells the terminals of other projects' folders, whose agents are read apart from the repository's.
 */
export function workRowsOf(tasks: readonly StartedTask[], { board, sessions, selected, inTasks, worktrees, switches, nowMs }: Pick<Monitor, 'board' | 'sessions' | 'selected' | 'inTasks' | 'worktrees' | 'switches' | 'nowMs'>, endedAtMs: Readonly<Record<string, number>>, isProjectTab: (id: string) => boolean = () => false): WorkRows {
  const folderOf = new Map(worktrees.map(({ id, path }) => [id, trimSlash(path)]));
  const inFolder = new Map<string, ListRow[]>();
  const onBoard = listRowsOf(board, sessions);
  const folders = new Set(tasks.map((task) => trimSlash(task.folder)));
  const told = [...onBoard, ...endedOnShow({ selected }, onBoard)];
  const listed = [...told, ...endedToGoOnWith({ sessions, worktrees, switches }, told, (worktree) => folders.has(folderOf.get(worktree) ?? ''))];
  for (const row of listed) {
    const folder = row.agent.worktreeId === null ? null : (folderOf.get(row.agent.worktreeId) ?? row.agent.folder);
    if (folder) inFolder.set(trimSlash(folder), [...(inFolder.get(trimSlash(folder)) ?? []), row]);
  }
  const elsewhere = listRowsOf(inTasks.board, inTasks.sessions);
  const ofTask = new Set<ListRow>();
  const rows: WorkRow[] = tasks.map((task) => {
    const inRepository = (inFolder.get(trimSlash(task.folder)) ?? []).filter((row) => row.agent.tool !== 'atlas');
    const here = inRepository.length > 0 ? inRepository : elsewhere.filter((row) => row.agent.worktreeId === task.id);
    here.forEach((row) => ofTask.add(row));
    // The board puts who needs the person first and an ended session last. One that stands elsewhere and ran a command here says nothing of the task.
    const hasJustEnded = nowMs < (endedAtMs[task.id] ?? -Infinity) + READ_BEFORE_END_MS;
    const session = hasJustEnded ? null : (here.find((row) => row.endedAtMs === null && !row.agent.isVisitor) ?? null);
    return { kind: 'task', key: task.id, task, session, here: here.map(({ key }) => key) };
  });
  // The chat puts its question among the rows itself, with the answers; its agent's own row would ask it again.
  const asksInChat = new Set(listed.filter((row) => row.agent.tool === 'atlas' && waitsForPerson(row)).map((row) => row.agent.worktreeId));
  const inOtherTabs = elsewhere.filter(({ agent }) => agent.worktreeId !== null && isProjectTab(agent.worktreeId)).map((row): ListRow => ({ ...row, agent: { ...row.agent, terminal: 'atlas' } }));
  const others = [...listed.filter((row) => !ofTask.has(row) && !(row.agent.terminal === 'atlas' && asksInChat.has(row.agent.worktreeId))), ...inOtherTabs];
  rows.push(...others.filter(waitsForPerson).map((session): WorkRow => ({ kind: 'session', key: session.key, session })));
  const startedAt = (row: WorkRow) => (row.kind === 'task' ? row.task.startedAt : 0);
  return {
    rows: rows.sort((a, b) => {
      const [waitA, waitB] = [waitingSinceOf(a) ?? Infinity, waitingSinceOf(b) ?? Infinity];
      return waitA === waitB ? startedAt(b) - startedAt(a) : waitA - waitB;
    }),
    elsewhere: others.filter((row) => row.agent.terminal !== 'atlas' && !waitsForPerson(row)),
    inside: others.filter((row) => row.agent.terminal === 'atlas' && row.endedAtMs === null && !waitsForPerson(row)),
  };
}

/** `rows` in the order `keys` had them, so none moves under the person's hand; a new one stands last. */
export function inHeldOrder(rows: readonly WorkRow[], keys: readonly string[]): WorkRow[] {
  const place = new Map(keys.map((key, index) => [key, index]));
  return rows.toSorted((a, b) => (place.get(a.key) ?? keys.length) - (place.get(b.key) ?? keys.length));
}
