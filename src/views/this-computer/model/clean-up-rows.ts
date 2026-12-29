import type { CleanupPlan, KeptReason, WorktreeOnDisk, WorktreeRow } from '@/shared/contract/work-status';
import type { PortLine } from '@/widgets/work-monitor';

const BYTES_PER_GB = 1_000_000_000;
/** Whole GB, cut and not rounded, so that a sum of rows never says more than they give. */
export const wholeGb = (bytes: number): number => Math.floor(bytes / BYTES_PER_GB);

/** Why a worktree stays, in the short words of this page. */
export type StayWord = 'main' | 'notInBase' | 'uncommitted' | 'agent' | 'terminal' | 'program' | 'inUse' | 'justUsed'
  | 'files' | 'secret' | 'terminalOnly' | 'originAhead' | 'putBack' | 'noWork' | 'inProgress' | 'holdsWorktree' | 'liveLock' | 'base' | 'needsLook';

export type StayLine =
  | { kind: 'branch'; branch: string }
  /** It lies outside the repository, where Atlas removes nothing. */
  | { kind: 'folder'; path: string }
  | { kind: 'server' }
  | { kind: 'word'; word: StayWord; reason: KeptReason | null };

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
  line: StayLine | null;
  /** The one server that keeps a merged worktree. */
  server: PortLine | null;
}

export interface CleanUpBranch {
  planKey: string;
  name: string;
}

/** Each worktree once: what goes whole, whose build cache goes, and what stays. */
export interface CleanUpRows {
  merged: readonly CleanUpRow[];
  /** Merged branches without a worktree. */
  branches: readonly CleanUpBranch[];
  cache: readonly CleanUpRow[];
  kept: readonly CleanUpRow[];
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

/** `feat/checkout` as a folder: `feat-checkout`, or `checkout` alone. */
const isFolderOf = (folder: string, branch: string) => folder === lastOf(branch) || folder === branch.replace(/[^\p{L}\p{N}]+/gu, '-');

interface Said {
  planKey: string;
  /** `null`: it goes. */
  reason: KeptReason | null;
}

/** What the plan says of each worktree: a detached one goes by its id there, any other by its branch. */
function saidOf(plan: CleanupPlan | null) {
  const byId = new Map<string, Said>();
  const byBranch = new Map<string, Said>();
  let main: Said | null = null;
  const add = ({ key, branch, worktree }: CleanupPlan['remove'][number], reason: KeptReason | null) => {
    if (worktree === null) return;
    if (reason?.kind === 'main') main = { planKey: key, reason };
    else if (key.startsWith('worktree:')) byId.set(key.slice('worktree:'.length), { planKey: key, reason });
    else if (branch !== null) byBranch.set(branch, { planKey: key, reason });
  };
  for (const item of plan?.remove ?? []) add(item, null);
  for (const { item, reason } of plan?.kept ?? []) add(item, reason);
  return ({ id, branch, mainCheckout }: WorktreeRow): Said | null => (mainCheckout ? main : (byId.get(id) ?? (branch === null ? null : byBranch.get(branch)) ?? null));
}

const WORDS: Partial<Record<KeptReason['kind'], StayWord>> = {
  main: 'main', 'not-in-base': 'notInBase', 'in-other': 'notInBase', uncommitted: 'uncommitted', agent: 'agent', terminal: 'terminal', program: 'program',
  files: 'files', secret: 'secret', filtered: 'terminalOnly', settings: 'terminalOnly', submodule: 'terminalOnly', 'git-stopped': 'terminalOnly',
  'origin-ahead': 'originAhead', 'put-back': 'putBack', 'no-work': 'noWork', 'in-progress': 'inProgress', 'holds-worktree': 'holdsWorktree', 'live-lock': 'liveLock', base: 'base',
};
export const lineOf = (reason: KeptReason | null): StayLine => ({ kind: 'word', word: (reason && WORDS[reason.kind]) ?? 'needsLook', reason });
/** Somebody at work there does not stop its build cache, so it is not said beside one that goes. */
const NOT_SAID_BESIDE_CACHE: ReadonlySet<StayWord> = new Set(['agent', 'terminal', 'program']);

const parentOf = (path: string) => path.slice(0, Math.max(1, path.lastIndexOf('/')));

function folderLine({ path }: WorktreeRow, reason: KeptReason | null, repository: string): StayLine {
  const isOutside = repository !== '' && path !== repository && !path.startsWith(`${repository}/`);
  if (isOutside && reason?.kind !== 'uncommitted') return { kind: 'folder', path: parentOf(path) };
  return lineOf(reason);
}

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

export const byBytes = (a: CleanUpRow, b: CleanUpRow) => (b.bytes ?? -1) - (a.bytes ?? -1);

/** Who stands where, each worktree in the first group that fits. `held` is `null` until what each holds was read. */
export function cleanUpRowsOf({ worktrees, held, plan, servers }: { worktrees: readonly WorktreeRow[]; held: readonly WorktreeOnDisk[] | null; plan: CleanupPlan | null; servers: readonly PortLine[] }): CleanUpRows {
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
    const { id, path, branch } = worktree;
    const told = said(worktree);
    const disk = onDisk.get(id);
    const server = serverOf(worktree, told?.reason ?? null, servers, folderNames);
    const row = { id, planKey: told?.planKey ?? null, name: names[index]!, path, bytes: disk?.heldBytes, server };
    if (told !== null && told.reason === null) {
      const isNamedByFolder = branch === null || isFolderOf(lastOf(path), branch);
      merged.push({ ...row, line: isNamedByFolder ? null : { kind: 'branch', branch } });
      return;
    }
    const line: StayLine = server ? { kind: 'server' } : folderLine(worktree, told?.reason ?? null, repository);
    if (disk && disk.wholeProfileBytes > 0) {
      cache.push({ ...row, bytes: disk.wholeProfileBytes, line: line.kind === 'word' && (line.reason === null || NOT_SAID_BESIDE_CACHE.has(line.word)) ? null : line });
      return;
    }
    const busy = disk?.outputStays === 'in-use' ? 'inUse' : disk?.outputStays === 'just-used' ? 'justUsed' : null;
    const isOutsideAndChanged = told?.reason?.kind === 'uncommitted' && !path.startsWith(`${repository}/`);
    kept.push({
      row: { ...row, line: busy ? { kind: 'word', word: busy, reason: null } : line },
      rank: busy ? 0 : isOutsideAndChanged ? 2 : 1,
      lastCommitAt: worktree.lastCommitAt ?? 0,
    });
  });
  return {
    merged: merged.sort(byBytes),
    branches: (plan?.remove ?? []).flatMap(({ key, branch, worktree }) => (worktree === null && branch !== null ? [{ planKey: key, name: branch }] : [])),
    cache: cache.sort(byBytes),
    kept: kept.sort((a, b) => a.rank - b.rank || b.lastCommitAt - a.lastCommitAt).map(({ row }) => row),
  };
}

export const gbOf = ({ bytes }: Pick<CleanUpRow, 'bytes'>): number => (bytes == null ? 0 : wholeGb(bytes));
export const sumGb = (rows: readonly CleanUpRow[]): number => rows.reduce((sum, row) => sum + gbOf(row), 0);
/** Everything the cleanup may remove, by its key with whether it stood with a worktree. */
export const mergedKeys = ({ merged, branches }: CleanUpRows): Map<string, boolean> =>
  new Map([...merged.flatMap(({ planKey }) => (planKey === null ? [] : [[planKey, true] as const])), ...branches.map(({ planKey }) => [planKey, false] as const)]);
