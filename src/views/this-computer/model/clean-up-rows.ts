import type { CleanupPlan, KeptReason, WhyOutputStays, WorktreeOnDisk, WorktreeRow } from '@/shared/contract/work-status';
import type { PortLine } from '@/widgets/work-monitor';

const BYTES_PER_GB = 1_000_000_000;
/** Whole GB, cut and not rounded, so that a sum of rows never says more than they give. */
export const wholeGb = (bytes: number): number => Math.floor(bytes / BYTES_PER_GB);

/** Why a worktree stays, in the short words of this page. */
export type StayWord = 'main' | 'notInBase' | 'uncommitted' | 'agent' | 'terminal' | 'program' | 'inUse' | 'justUsed' | 'untold'
  | 'commitsInLogOnly' | 'files' | 'secret' | 'terminalOnly' | 'originAhead' | 'putBack' | 'noWork' | 'task' | 'tasksUnknown' | 'inProgress' | 'holdsWorktree' | 'liveLock' | 'base' | 'needsLook';

export type StayLine =
  /** Merged, so it goes. */
  | { kind: 'inBase' }
  | { kind: 'server' }
  | { kind: 'word'; word: StayWord; reason: KeptReason | null };

/** What a folder holds, each byte in one part. */
export interface HeldParts {
  /** Build cache that a press can take now. */
  cacheBytes: number;
  /** Build cache that something uses, or did just now. */
  stayingCacheBytes: number;
  nodeModulesBytes: number;
  restBytes: number;
}

/** One worktree, as this page shows it. */
export interface CleanUpRow {
  /** The worktree's id; the plan's key where Work lists no such worktree. */
  id: string;
  /** What the plan calls it; `null` where it says nothing of it. */
  planKey: string | null;
  name: string;
  path: string;
  /** `null`: it could not be told. `undefined`: it was not read yet. */
  bytes: number | null | undefined;
  /** All it holds, whatever goes of it; `null` while that is not known. */
  parts: HeldParts | null;
  line: StayLine | null;
  branch: string | null;
  lastCommitAtMs: number | null;
  /** Its work is in the base branch, so it goes once nobody is in it. */
  isMerged: boolean;
  /** The one server that keeps a merged worktree. */
  server: PortLine | null;
}

export interface CleanUpBranch {
  planKey: string;
  name: string;
  lastCommitAtMs: number | null;
}

/** A measured repository besides the one on the page, with the reading its size is of. */
export interface ClearableOther extends CleanUpRow {
  shownPath: string;
  readingId: string;
}

/** Each worktree once: what goes whole, whose build cache goes, and what stays. */
export interface CleanUpRows {
  merged: readonly CleanUpRow[];
  /** Merged branches without a worktree. */
  branches: readonly CleanUpBranch[];
  cache: readonly CleanUpRow[];
  kept: readonly CleanUpRow[];
  /** The measured repositories besides the one on the page, by their folder, of which the build cache goes. */
  others: readonly ClearableOther[];
  /** The reading that the sizes of `merged`, `cache` and `kept` are of. */
  readingId: string | null;
}

const segments = (path: string) => path.split('/').filter(Boolean);
const lastOf = (path: string) => segments(path).at(-1) ?? path;

/** Each folder's name, with the folders above it while two read alike. O(paths × depth). */
export function namesApart(paths: readonly string[]): string[] {
  const parts = paths.map(segments);
  const taken = parts.map(() => 1);
  for (;;) {
    const names = parts.map((part, index) => part.slice(-taken[index]!).join('/'));
    const count = new Map<string, number>();
    for (const name of names) count.set(name, (count.get(name) ?? 0) + 1);
    const alike = names.flatMap((name, index) => (count.get(name)! > 1 && taken[index]! < parts[index]!.length ? [index] : []));
    if (alike.length === 0) return names;
    for (const index of alike) taken[index]! += 1;
  }
}

interface Said {
  planKey: string;
  /** `null`: it goes. */
  reason: KeptReason | null;
  isWithoutWork: boolean;
  lastCommitAt: string | null;
}

/** What the plan says of each worktree: a detached one goes by its id there, any other by its branch. */
function saidOf(plan: CleanupPlan | null) {
  const byId = new Map<string, Said>();
  const byBranch = new Map<string, Said>();
  let main: Said | null = null;
  const add = ({ key, branch, worktree, isWithoutWork, lastCommitAt }: CleanupPlan['remove'][number], reason: KeptReason | null) => {
    if (worktree === null) return;
    const said = { planKey: key, reason, isWithoutWork, lastCommitAt };
    if (reason?.kind === 'main') main = said;
    else if (key.startsWith('worktree:')) byId.set(key.slice('worktree:'.length), said);
    else if (branch !== null) byBranch.set(branch, said);
  };
  for (const item of plan?.remove ?? []) add(item, null);
  for (const { item, reason } of plan?.kept ?? []) add(item, reason);
  return ({ id, branch, mainCheckout }: WorktreeRow): Said | null => (mainCheckout ? main : (byId.get(id) ?? (branch === null ? null : byBranch.get(branch)) ?? null));
}

const WORDS: Partial<Record<KeptReason['kind'], StayWord>> = {
  main: 'main', 'not-in-base': 'notInBase', 'in-other': 'notInBase', 'commits-in-log-only': 'commitsInLogOnly', uncommitted: 'uncommitted', agent: 'agent', terminal: 'terminal', program: 'program',
  files: 'files', secret: 'secret', filtered: 'terminalOnly', settings: 'terminalOnly', submodule: 'terminalOnly', 'git-stopped': 'terminalOnly',
  'origin-ahead': 'originAhead', 'put-back': 'putBack', 'no-work': 'noWork', task: 'task', 'tasks-unknown': 'tasksUnknown', 'in-progress': 'inProgress', 'holds-worktree': 'holdsWorktree', 'live-lock': 'liveLock', base: 'base',
};
export const lineOf = (reason: KeptReason | null): StayLine => ({ kind: 'word', word: (reason && WORDS[reason.kind]) ?? 'needsLook', reason });
/** Why its build cache stays, said in place of why the folder does. One too small to offer needs no word. */
const CACHE_WORDS: Partial<Record<WhyOutputStays, StayWord>> = { 'in-use': 'inUse', 'just-used': 'justUsed', untold: 'untold' };
/** Somebody at work there does not stop its build cache, so it is not said beside one that goes. */
const NOT_SAID_BESIDE_CACHE: ReadonlySet<StayWord> = new Set(['agent', 'terminal', 'program']);

/**
 * The server that is all that keeps a merged worktree: the only one that runs from a folder of that name, and one that
 * may be stopped. Two worktrees of one name are never told apart by a server's folder.
 */
function serverOf({ path, standing }: WorktreeRow, reason: KeptReason | null, servers: readonly PortLine[], folderNames: readonly string[]): PortLine | null {
  const folder = lastOf(path);
  if (reason?.kind !== 'program' || standing !== 'merged' || folderNames.filter((name) => name === folder).length !== 1) return null;
  const here = servers.filter((line) => line.folder?.split('/')[0] === folder);
  return here.length === 1 && here[0]!.server !== null ? here[0]! : null;
}

const msOf = (moment: string | null | undefined): number | null => (moment ? Date.parse(moment) : null);

function partsOf({ heldBytes, nodeModulesBytes, wholeProfileBytes, stayingOutputBytes }: WorktreeOnDisk): HeldParts | null {
  const cache = { cacheBytes: wholeProfileBytes, stayingCacheBytes: stayingOutputBytes ?? 0 };
  if (heldBytes === null) return wholeProfileBytes > 0 ? { ...cache, nodeModulesBytes: 0, restBytes: 0 } : null;
  const inNodeModules = nodeModulesBytes ?? 0;
  return { ...cache, nodeModulesBytes: inNodeModules, restBytes: Math.max(0, heldBytes - cache.cacheBytes - cache.stayingCacheBytes - inNodeModules) };
}

export const byBytes = (a: CleanUpRow, b: CleanUpRow) => (b.bytes ?? -1) - (a.bytes ?? -1);

/** Who stands where, each worktree in the first group that fits. `held` is `null` until what each holds was read. */
export function cleanUpRowsOf({ worktrees, held, plan, servers, others, readingId }: { worktrees: readonly WorktreeRow[]; held: readonly WorktreeOnDisk[] | null; plan: CleanupPlan | null; servers: readonly PortLine[]; others: readonly ClearableOther[]; readingId: string | null }): CleanUpRows {
  const present = worktrees.filter(({ missing }) => !missing);
  const names = namesApart(present.map(({ path }) => path));
  const folderNames = present.map(({ path }) => lastOf(path));
  const repository = present.find(({ mainCheckout }) => mainCheckout)?.path ?? '';
  const onDisk = new Map(held?.map((each) => [each.worktreeId, each]));
  const said = saidOf(plan);
  const merged: CleanUpRow[] = [];
  const cache: CleanUpRow[] = [];
  const kept: { row: CleanUpRow; rank: number; lastCommitAt: number }[] = [];
  present.forEach((worktree, index) => {
    const { id, path, branch, standing, lastCommitAt } = worktree;
    const told = said(worktree);
    const disk = onDisk.get(id);
    const server = serverOf(worktree, told?.reason ?? null, servers, folderNames);
    const row = {
      id, planKey: told?.planKey ?? null, name: names[index]!, path, bytes: disk?.heldBytes, parts: disk ? partsOf(disk) : null, server, branch,
      lastCommitAtMs: msOf(told?.lastCommitAt) ?? (lastCommitAt === null ? null : lastCommitAt * 1000), isMerged: standing === 'merged',
    };
    if (told !== null && told.reason === null) {
      merged.push({ ...row, line: told.isWithoutWork ? { kind: 'word', word: 'noWork', reason: null } : { kind: 'inBase' } });
      return;
    }
    const line: StayLine = server ? { kind: 'server' } : lineOf(told?.reason ?? null);
    if (disk && disk.wholeProfileBytes > 0) {
      cache.push({ ...row, bytes: disk.wholeProfileBytes, line: line.kind === 'word' && (line.reason === null || NOT_SAID_BESIDE_CACHE.has(line.word)) ? null : line });
      return;
    }
    const busy = (disk?.outputStays && CACHE_WORDS[disk.outputStays]) ?? null;
    const isOutsideAndChanged = told?.reason?.kind === 'uncommitted' && !path.startsWith(`${repository}/`);
    kept.push({
      row: { ...row, line: busy ? { kind: 'word', word: busy, reason: null } : line },
      rank: busy ? 0 : isOutsideAndChanged ? 2 : 1,
      lastCommitAt: lastCommitAt ?? 0,
    });
  });
  return {
    merged: merged.sort(byBytes),
    branches: (plan?.remove ?? []).flatMap(({ key, branch, worktree, lastCommitAt }) => (worktree === null && branch !== null ? [{ planKey: key, name: branch, lastCommitAtMs: msOf(lastCommitAt) }] : [])),
    cache: cache.sort(byBytes),
    kept: kept.sort((a, b) => a.rank - b.rank || b.lastCommitAt - a.lastCommitAt).map(({ row }) => row),
    others: [...others].sort(byBytes),
    readingId,
  };
}

export const gbOf = ({ bytes }: Pick<CleanUpRow, 'bytes'>): number => (bytes == null ? 0 : wholeGb(bytes));
export const sumGb = (rows: readonly CleanUpRow[]): number => rows.reduce((sum, row) => sum + gbOf(row), 0);
/** Everything the cleanup may remove, by its key with whether it stood with a worktree. */
export const mergedKeys = ({ merged, branches }: CleanUpRows): Map<string, boolean> =>
  new Map([...merged.flatMap(({ planKey }) => (planKey === null ? [] : [[planKey, true] as const])), ...branches.map(({ planKey }) => [planKey, false] as const)]);
