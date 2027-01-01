import type { WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import type { ListRow, Monitor } from '@/widgets/work-monitor';

import type { TaskChangesRead } from './changes-reader';

/** The most commits one read lists, so a list this long may be cut. */
const COMMITS_LISTED = 20;

/** What is left in one worktree, the first of these that is true. */
export type Left =
  | { is: 'uncommitted'; count: number }
  /** On no remote. */
  | { is: 'here'; count: number }
  /** On a remote, and not in the base branch. */
  | { is: 'pushed'; count: number }
  /** Not in the base branch, which no remote holds either. */
  | { is: 'beyond'; count: number }
  /** Commits of its own, which a push or a merge may have moved since Git was asked: it is asked again. */
  | { is: 'checking' }
  | { is: 'nothing' };

export interface LeftTree {
  id: string;
  /** Its branch, else its folder. */
  name: string;
  isBranch: boolean;
  path: string;
  read: WorktreeActivity;
  left: Left;
  /** The base branch holds what was made there. */
  isMerged: boolean;
}

export interface LeftOfTask {
  trees: readonly LeftTree[];
  /** The base branch's name. */
  base: string;
}

/** `null` where Git did not say enough. O(1). */
export function leftIn(worktree: Pick<WorktreeRow, 'standing' | 'ahead'>, read: WorktreeActivity): Left | null {
  if (read.uncommitted === null) return null;
  if (read.uncommitted > 0) return { is: 'uncommitted', count: read.uncommitted };
  // A commit on the base branch itself may be the whole history, where the repository has no remote.
  if (read.onBase) return read.unpushed === 0 ? { is: 'nothing' } : null;
  // A squash merge leaves its commits out of the base branch, which holds their work.
  if (worktree.standing === 'merged' || read.inBase) return { is: 'nothing' };
  if (read.commits === null) return null;
  const listed = read.commits.length;
  const count = listed < COMMITS_LISTED ? listed : Math.max(listed, worktree.ahead ?? 0);
  if (count === 0) return { is: 'nothing' };
  if (read.unpushed === null || (read.inBase === null && !read.whole)) return { is: 'checking' };
  if (read.unpushed === 0) return { is: 'pushed', count };
  // More than its own: the base's commits are on no remote either.
  return read.unpushed > count ? { is: 'beyond', count } : { is: 'here', count: read.unpushed };
}

const ORDER: Record<Left['is'], number> = { uncommitted: 0, here: 1, pushed: 2, beyond: 3, checking: 4, nothing: 5 };

/** `null` where nothing was read of it, or Git did not say enough. */
export const treeOf = (worktree: WorktreeRow, read: WorktreeActivity | null | undefined): LeftTree | null => {
  const left = read ? leftIn(worktree, read) : null;
  return read && left ? { id: worktree.id, name: worktree.branch ?? folderName(worktree.path), isBranch: worktree.branch !== null, path: worktree.path, read, left, isMerged: left.is === 'nothing' && !read.onBase && (worktree.standing === 'merged' || read.inBase === true) } : null;
};

/** Whether something was written or committed there since then: a session also visits worktrees only to look. */
const changedSince = (worktree: WorktreeRow, read: WorktreeActivity | undefined, sinceMs: number): boolean =>
  (worktree.lastCommitAt ?? 0) * 1000 >= sinceMs || (read?.files ?? []).some(({ changedAt }) => (changedAt ?? 0) * 1000 >= sinceMs);

/**
 * What a session left: in its own worktree, and in others it worked in that are no other session's and changed since it
 * began. What waits longest for a hand comes first; another worktree with nothing left is not told. O(worktrees x sessions).
 */
export function leftBy({ agent, workedIn, key }: ListRow, { worktrees, activity, sessions, inTasks }: Pick<Monitor, 'worktrees' | 'activity' | 'sessions' | 'inTasks'>): LeftTree[] {
  const homes = new Set([...sessions, ...inTasks.sessions].flatMap((other) => (other.key !== key && other.endedAtMs === null && !other.agent.isVisitor ? [other.agent.worktreeId] : [])));
  const trees = worktrees.flatMap((worktree) => {
    const isOwn = worktree.id === agent.worktreeId && !agent.isVisitor;
    if (worktree.missing || (!isOwn && !workedIn.includes(worktree.id))) return [];
    const tree = treeOf(worktree, activity.get(worktree.id));
    if (!tree || isOwn) return tree ? [tree] : [];
    const isIts = !homes.has(worktree.id) && !tree.read.onBase && tree.left.is !== 'nothing' && agent.startedAtMs !== null && changedSince(worktree, tree.read, agent.startedAtMs);
    return isIts ? [tree] : [];
  });
  return trees.sort((a, b) => ORDER[a.left.is] - ORDER[b.left.is]);
}

/** What a task left in the worktree at its folder. */
export function leftAt(folder: string, { worktrees, activity }: Pick<Monitor, 'worktrees' | 'activity'>): LeftTree[] {
  const worktree = worktrees.find(({ path, missing }) => path === folder && !missing);
  const tree = worktree ? treeOf(worktree, activity.get(worktree.id)) : null;
  return tree ? [tree] : [];
}

/**
 * The same as of the count of changed files that stands beside it, where Git was asked for that later: Monitor asks
 * again up to two minutes after a turn. What only Monitor tells is checked until it did.
 */
export function asOfChanges(tree: LeftTree, changes: TaskChangesRead | null): LeftTree {
  if (changes?.kind !== 'read' || changes.uncommitted === null || (changes.askedAtMs ?? 0) <= tree.read.readAtMs) return tree;
  const { uncommitted, landed, files } = changes;
  const asOf = (left: Left, isMerged = false): LeftTree => ({ ...tree, left, isMerged, read: { ...tree.read, uncommitted, readAtMs: changes.askedAtMs! } });
  if (uncommitted > 0) return asOf({ is: 'uncommitted', count: uncommitted });
  if (!tree.read.onBase && landed === 'whole') return asOf({ is: 'nothing' }, true);
  const hasNewCommits = tree.left.is === 'nothing' && !tree.isMerged && !tree.read.onBase && files.length > 0;
  return tree.left.is === 'uncommitted' || hasNewCommits ? asOf({ is: 'checking' }) : tree;
}

/** What a task's row says is left; `null` until it is known. */
export type LeftInRow = { is: 'uncommitted' | 'here' | 'pushed' | 'beyond'; count: number } | { is: 'merged' | 'unchanged' };

export function leftInRow({ trees: [tree] }: Pick<LeftOfTask, 'trees'>): LeftInRow | null {
  if (!tree || tree.left.is === 'checking') return null;
  return tree.left.is === 'nothing' ? { is: tree.isMerged ? 'merged' : 'unchanged' } : tree.left;
}

export const isLeft = ({ left }: LeftTree): boolean => left.is !== 'nothing';

export interface LeftFile {
  path: string;
  /** When it was last written; `null` for a committed one, or where Git gave no time. */
  atMs: number | null;
}

export interface LeftFiles {
  tree: LeftTree;
  /** Of them all, also those that were not read by name. */
  count: number;
  files: LeftFile[];
}

/** The files of one worktree: those not committed, else those its commits changed. */
function filesIn(tree: LeftTree): LeftFiles | null {
  const { read, left } = tree;
  if (left.is === 'uncommitted') {
    const files = read.files.map(({ path, changedAt }) => ({ path, atMs: changedAt === null ? null : changedAt * 1000 })).sort((a, b) => (b.atMs ?? 0) - (a.atMs ?? 0));
    return { tree, count: left.count, files: [...files, ...read.removedFiles.map((path) => ({ path, atMs: null }))] };
  }
  if (left.is === 'nothing' || !read.committedCount) return null;
  return { tree, count: read.committedCount, files: read.committedFiles.map((path) => ({ path, atMs: null })) };
}

/** Of the first worktree whose every file is known by name, else of the first with any: a branch that joins many others changed files that are mostly theirs. */
export function filesOf(trees: readonly LeftTree[]): LeftFiles | null {
  const each = trees.flatMap((tree) => filesIn(tree) ?? []);
  return each.find(({ tree }) => tree.left.is === 'uncommitted') ?? each.find(({ count, files }) => count === files.length) ?? each[0] ?? null;
}

export interface FileFolder {
  /** Its name at the top of the worktree; empty for the files that lie there. */
  folder: string;
  files: LeftFile[];
}

/** By the folder at the top of the worktree, the largest first. O(files + folders log folders). */
export function byFolder(files: readonly LeftFile[]): FileFolder[] {
  const folders = new Map<string, LeftFile[]>();
  for (const file of files) {
    const folder = file.path.slice(0, Math.max(0, file.path.indexOf('/')));
    folders.set(folder, [...(folders.get(folder) ?? []), file]);
  }
  return [...folders].map(([folder, held]) => ({ folder, files: held })).sort((a, b) => b.files.length - a.files.length || (a.folder < b.folder ? -1 : 1));
}
