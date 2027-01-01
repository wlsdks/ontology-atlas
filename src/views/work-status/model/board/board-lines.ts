import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import { newestStepOf } from '@/shared/lib/work-status/signals/running-board';
import type { WorktreeActivity, WorktreePulse, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';
import type { SeenDoing, WorkRow } from '@/widgets/work-monitor';

import type { LeftInRow } from '../work/left-to-do';
import { doesOf, type StepDoes } from './step-does';
import { meetingsOf, type SharedFile } from './shared-files';
import { talksOf, type Talk } from './talks';

/** In the order they stand: who needs the person first, what is over last. `onBase`: changes on the branch the others merge into, which is merged nowhere itself. */
export const BOARD_GROUPS = ['asks', 'failed', 'works', 'left', 'onBase', 'unchanged', 'merged'] as const;
export type BoardGroupKey = (typeof BOARD_GROUPS)[number];

/** What one worktree is at now, before it is put in words. */
export type Now =
  | { is: 'waits' | 'quiet' | 'failed'; sinceMs: number | null }
  /** At work on a file another one has changed too: the file changed last, and what it is at itself. */
  | { is: 'meets'; path: string; at: Now }
  | { is: 'thinks' | 'starts' | 'runs' | 'unheard' | 'works' }
  /** Nothing has moved in it for long, though it works. */
  | { is: 'still'; sinceMs: number }
  | { is: 'does'; does: StepDoes }
  | { is: 'waitsForSubagents'; count: number }
  /** Another session's subagent works in it. */
  | { is: 'subagentOf'; name: string }
  /** `isPushed`: the remote has every commit; `null` where there is none, or that is not known. */
  | { is: 'left'; commits: number; files: number; isPushed: boolean | null }
  /** Of a task in a project Git is not asked about here: only how many files it changed is known. */
  | { is: 'changed'; files: number }
  /** `noBase`: the repository has no branch to measure its work against. */
  | { is: 'nothing' | 'reading' | 'unread' | 'noBase' | 'missing' | 'merged' };

/** An agent as the Work screen already judges it. */
export interface BoardAgent {
  row: WorkRow;
  name: string;
  /** It stands still until the person answers. */
  waits: { sinceMs: number | null } | null;
  /** It makes its next step by itself; `null` where only its terminal tells. */
  goesOn: boolean | null;
  doing: SeenDoing;
  hasFailed: boolean;
  /** The files its task changed, where they were counted. */
  changedFiles: number | null;
  /** What its row in the list says is left, for a task whose worktree the board does not hold. */
  left: LeftInRow | null;
}

export interface BoardLine {
  key: string;
  group: BoardGroupKey;
  name: string;
  now: Now;
  agent: BoardAgent | null;
  worktree: WorktreeRow | null;
  /** The lines that write the same files. */
  meets: { key: string; name: string; files: SharedFile[] }[];
  /** The lines whose agents wrote with this one's in the last 15 minutes. */
  talks: readonly Talk[];
  /** What the last hour's bars count: its agent's steps, or files that changed where no steps are read. */
  counts: 'steps' | 'files';
  hour: readonly { atMs: number; count: number }[];
  /** When its agent came, for what the hour's first bar is. */
  sinceMs: number | null;
}

export interface BoardGroup {
  key: BoardGroupKey;
  lines: BoardLine[];
}

/** So long after its last step an agent stands still. A step that runs is judged by its processor use alone: a build may take long. */
export const STILL_AFTER_MS = 5 * 60_000;
/** Between two steps an agent thinks; right after one its row still says what the step was. */
const THINKS_AFTER_MS = 20_000;

const trimSlash = (path: string) => path.replace(/\/+$/, '');
const agentOf = ({ row }: BoardAgent): RunningAgent | null => row.session?.agent ?? null;

function worksNow({ doing, ...board }: BoardAgent, nowMs: number): Now {
  const agent = agentOf({ doing, ...board });
  if (doing === 'unheard') return { is: 'unheard' };
  if (doing === 'starts' || doing === 'runs') return { is: doing };
  // Its terminal says that it works; what at is read only from a session.
  if (agent === null) return { is: 'works' };
  if (agent.state === 'quiet') return { is: 'quiet', sinceMs: agent.lastSignAtMs };
  if (!agent.isListed && agent.tool !== 'atlas') return { is: 'runs' };
  if (agent.line.kind === 'step' && agent.line.noCpuSinceMs !== null) return { is: 'still', sinceMs: agent.line.noCpuSinceMs };
  if (agent.line.kind === 'waitsForSubagents') return { is: 'waitsForSubagents', count: agent.line.count };
  const step = newestStepOf(agent)?.step ?? null;
  if (step === null) return { is: 'works' };
  const restsMs = step.endedAtMs === null ? 0 : nowMs - step.endedAtMs;
  if (step.endedAtMs !== null && restsMs >= STILL_AFTER_MS) return { is: 'still', sinceMs: step.endedAtMs };
  return restsMs >= THINKS_AFTER_MS ? { is: 'thinks' } : { is: 'does', does: doesOf(step) };
}

/** The same words as the list has for a task of another project, once Git was asked about it. */
function restsElsewhere({ left, changedFiles }: Pick<BoardAgent, 'left' | 'changedFiles'>): { group: BoardGroupKey; now: Now } {
  if (left?.is === 'merged') return { group: 'merged', now: { is: 'merged' } };
  if (left?.is === 'uncommitted') return { group: 'left', now: { is: 'left', commits: 0, files: left.count, isPushed: null } };
  if (left && 'count' in left) return { group: 'left', now: { is: 'left', commits: left.count, files: 0, isPushed: left.is === 'beyond' ? null : left.is === 'pushed' } };
  if (left === null && changedFiles === null) return { group: 'left', now: { is: 'unread' } };
  return left === null && changedFiles ? { group: 'left', now: { is: 'changed', files: changedFiles } } : { group: 'unchanged', now: { is: 'nothing' } };
}

/** What stands in a worktree where nobody works. A branch the base already holds is over, whatever its commits are. */
function restsNow(worktree: WorktreeRow, activity: WorktreeActivity | undefined, { hasNoBase, hasRemote }: Pick<BoardRead, 'hasNoBase' | 'hasRemote'>): { group: BoardGroupKey; now: Now } {
  if (worktree.missing) return { group: 'unchanged', now: { is: 'missing' } };
  const files = activity?.uncommitted ?? 0;
  const isMerged = worktree.standing === 'merged' || activity?.inBase === true;
  const commits = isMerged ? 0 : (worktree.ahead ?? 0);
  if (files > 0 || commits > 0) return { group: worktree.standing === 'base' ? 'onBase' : 'left', now: { is: 'left', commits, files, isPushed: activity?.unpushed == null || hasRemote === false ? null : activity.unpushed === 0 } };
  if (isMerged) return { group: 'merged', now: { is: 'merged' } };
  if (activity?.uncommitted !== null && worktree.standing === 'unknown' && hasNoBase) return { group: 'left', now: { is: 'noBase' } };
  if (activity?.uncommitted === null || worktree.standing === 'unknown') return { group: 'left', now: { is: 'unread' } };
  return { group: 'unchanged', now: { is: activity ? 'nothing' : 'reading' } };
}

interface BoardRead {
  agents: readonly BoardAgent[];
  worktrees: readonly WorktreeRow[];
  activity: ReadonlyMap<string, WorktreeActivity>;
  pulse: Readonly<Record<string, WorktreePulse>> | null;
  /** Git answered, and named no branch the work goes into. */
  hasNoBase: boolean;
  /** `null` while it is not known. */
  hasRemote: boolean | null;
  nowMs: number;
}

/** One line an agent, and one for each worktree where none is. O(worktrees x agents + files log files). */
function linesOf({ agents, worktrees, activity, pulse, nowMs, ...repository }: BoardRead): BoardLine[] {
  const byId = new Map(worktrees.map((worktree) => [worktree.id, worktree]));
  const byFolder = new Map(worktrees.map((worktree) => [trimSlash(worktree.path), worktree]));
  const helpedBy = new Map<string, string>();
  const taken = new Set<string>();
  const hourOf = (worktree: WorktreeRow | null, agent: RunningAgent | null): Pick<BoardLine, 'counts' | 'hour' | 'sinceMs'> => ({
    sinceMs: agent?.startedAtMs ?? null,
    ...(agent && agent.toolUsesPer20s.length > 0 ? { counts: 'steps', hour: agent.toolUsesPer20s } : { counts: 'files', hour: (worktree && pulse?.[worktree.id]?.steps) ?? [] }),
  });
  const lines = agents.map((board): BoardLine => {
    const { row, name, waits, goesOn } = board;
    const agent = agentOf(board);
    const worktree = (row.kind === 'task' ? byFolder.get(trimSlash(row.task.folder)) : byId.get(agent?.worktreeId ?? '')) ?? null;
    if (worktree && !agent?.isVisitor) taken.add(worktree.id);
    if (goesOn !== false) for (const id of agent?.worktreeIds ?? []) if (id !== worktree?.id) helpedBy.set(id, name);
    const stands: { group: BoardGroupKey; now: Now } = waits
      ? { group: 'asks', now: { is: 'waits', sinceMs: waits.sinceMs } }
      : board.hasFailed
        ? { group: 'failed', now: { is: 'failed', sinceMs: agent ? (newestStepOf(agent)?.step.endedAtMs ?? agent.lastSignAtMs) : null } }
        : goesOn !== false
          ? { group: 'works', now: worksNow(board, nowMs) }
          : worktree
            ? restsNow(worktree, activity.get(worktree.id), repository)
            : restsElsewhere(board);
    return { key: row.key, name, agent: board, worktree, meets: [], talks: [], ...stands, ...hourOf(worktree, agent) };
  });
  for (const worktree of worktrees) {
    if (taken.has(worktree.id)) continue;
    const { id } = worktree;
    const helped = helpedBy.get(id);
    const stands = helped === undefined ? restsNow(worktree, activity.get(id), repository) : { group: 'works' as const, now: { is: 'subagentOf' as const, name: helped } };
    // The project's own folder is no worktree somebody made: it stands here for what it holds alone.
    if (worktree.mainCheckout && stands.group === 'unchanged') continue;
    lines.push({ key: `worktree:${id}`, name: worktree.branch ?? worktree.path, agent: null, worktree, meets: [], talks: [], ...stands, ...hourOf(worktree, null) });
  }
  return lines;
}

const HOLDS_WORK: ReadonlySet<BoardGroupKey> = new Set(['asks', 'failed', 'works', 'left', 'onBase']);

const isStill = ({ now }: BoardLine) => now.is === 'still' || now.is === 'quiet';

/** Finished work meets too: until one of the two is committed, a merge of both may stop at that file. */
function withMeetings(lines: readonly BoardLine[], activity: BoardRead['activity'], nowMs: number): BoardLine[] {
  const holding = new Map<string, BoardLine>();
  for (const line of lines) if (line.worktree && HOLDS_WORK.has(line.group) && !holding.has(line.worktree.id)) holding.set(line.worktree.id, line);
  const meetings = meetingsOf(new Map([...holding.keys()].map((id) => [id, activity.get(id)?.files ?? []])), nowMs);
  return lines.map((line) => {
    const id = line.worktree?.id;
    const found = id !== undefined && holding.get(id) === line ? meetings.get(id) : undefined;
    if (!found) return line;
    const meets = found.map(({ with: other, files }) => ({ key: holding.get(other)!.key, name: holding.get(other)!.name, files }));
    // That it stands still says more than whom it meets, which its mark tells all the same.
    return { ...line, meets, now: line.group === 'works' && !isStill(line) ? { is: 'meets', path: meets[0]!.files[0]!.path, at: line.now } : line.now };
  });
}

function withTalks(lines: readonly BoardLine[]): BoardLine[] {
  const talks = talksOf(lines.map(({ key, name, agent }) => ({ key, name, pid: (agent && agentOf(agent)?.pid) ?? null, heardFrom: (agent && agentOf(agent)?.heardFrom) ?? [] })));
  return talks.size === 0 ? [...lines] : lines.map((line) => (talks.has(line.key) ? { ...line, talks: talks.get(line.key)! } : line));
}

const sinceOf = ({ now }: BoardLine) => ('sinceMs' in now ? (now.sinceMs ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER);

/** Those that meet stand together and first, then those nothing moves in, the longest first; the others keep the order they came in, so no row moves with a step. */
function inPlace(key: BoardGroupKey, lines: readonly BoardLine[]): BoardLine[] {
  if (key === 'asks' || key === 'failed') return lines.toSorted((a, b) => sinceOf(a) - sinceOf(b));
  if (key !== 'works') return [...lines];
  const placed = new Set<BoardLine>();
  const byKey = new Map(lines.map((line) => [line.key, line]));
  const place = (line: BoardLine) => {
    if (placed.has(line)) return;
    placed.add(line);
    for (const { key: other } of line.meets) if (byKey.has(other)) place(byKey.get(other)!);
  };
  for (const line of lines) if (line.meets.length > 0) place(line);
  const still = lines.filter(isStill).toSorted((a, b) => sinceOf(a) - sinceOf(b));
  for (const line of [...still, ...lines]) placed.add(line);
  return [...placed];
}

/** The board, decided with no screen; a group with no line is not there. */
export function boardOf(read: BoardRead): BoardGroup[] {
  const lines = withTalks(withMeetings(linesOf(read), read.activity, read.nowMs));
  return BOARD_GROUPS.flatMap((key) => {
    const own = lines.filter(({ group }) => group === key);
    return own.length === 0 ? [] : [{ key, lines: inPlace(key, own) }];
  });
}

export interface HeldPlaces {
  key: BoardGroupKey;
  lines: string[];
}

/** `groups` with every line where it stood in `places`, saying what is true of it now; new ones come after those of their group. O(lines). */
export function inHeldPlaces(groups: readonly BoardGroup[], places: readonly HeldPlaces[]): BoardGroup[] {
  const lines = new Map(groups.flatMap((group) => group.lines.map((line) => [line.key, line] as const)));
  const stood = new Set(places.flatMap((place) => place.lines));
  const isNew = (line: BoardLine) => !stood.has(line.key);
  return BOARD_GROUPS.flatMap((key) => {
    const kept = (places.find((place) => place.key === key)?.lines ?? []).flatMap((line) => lines.get(line) ?? []);
    const own = [...kept, ...(groups.find((group) => group.key === key)?.lines.filter(isNew) ?? [])];
    return own.length === 0 ? [] : [{ key, lines: own }];
  });
}
