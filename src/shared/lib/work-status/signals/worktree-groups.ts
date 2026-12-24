import type { WorktreeActivity, WorktreeRow } from '../tauri-work-status';
import type { RegisteredSession } from './session-registry';

/** The Worktrees tab, decided with no screen: which group each worktree stands in, who is at work there and what is left. */

export type WorktreeGroupKey = 'unfinished' | 'unchanged' | 'merged';
export const WORKTREE_GROUP_ORDER: readonly WorktreeGroupKey[] = ['unfinished', 'unchanged', 'merged'];

/**
 * What a worktree has left. `reading`: Git has not answered for its files yet. `unread`: Git did not
 * answer, or how it stands against the base is unknown, so it is never called unchanged.
 */
export type WorktreeLeft =
  | { kind: 'files'; count: number }
  | { kind: 'commits'; count: number }
  | { kind: 'nothing' | 'reading' | 'unread' | 'missing' };

export interface WorktreeLine {
  worktree: WorktreeRow;
  left: WorktreeLeft;
  /** The sessions at work here by number; `home` is false where only a session's subagent or command works. */
  sessions: { session: RegisteredSession; home: boolean }[];
}

export interface WorktreeGroup {
  key: WorktreeGroupKey;
  lines: WorktreeLine[];
}

function leftIn(worktree: WorktreeRow, activity: WorktreeActivity | undefined): WorktreeLeft {
  if (worktree.missing) return { kind: 'missing' };
  if (activity?.uncommitted) return { kind: 'files', count: activity.uncommitted };
  if (activity?.uncommitted === null || worktree.standing === 'unknown') return { kind: 'unread' };
  if (worktree.ahead) return { kind: 'commits', count: worktree.ahead };
  return { kind: activity ? 'nothing' : 'reading' };
}

function groupOf(worktree: WorktreeRow, left: WorktreeLeft): WorktreeGroupKey {
  if (left.kind === 'files' || left.kind === 'commits' || left.kind === 'unread') return 'unfinished';
  return worktree.standing === 'merged' ? 'merged' : 'unchanged';
}

const lowestNumber = ({ sessions }: WorktreeLine) => sessions[0]?.session.number ?? Number.POSITIVE_INFINITY;

/**
 * Files not committed stand first, then the main checkout, then by session number, else in Git's
 * order: nothing here is a count or a time, so no row moves while an agent writes.
 */
function byPlace(a: WorktreeLine, b: WorktreeLine): number {
  return Number(b.left.kind === 'files') - Number(a.left.kind === 'files')
    || Number(b.worktree.mainCheckout) - Number(a.worktree.mainCheckout)
    || (lowestNumber(a) === lowestNumber(b) ? 0 : lowestNumber(a) - lowestNumber(b));
}

/** Every worktree Git lists once, in the groups that hold one. O(worktrees x sessions). */
export function worktreeGroupsOf(
  worktrees: readonly WorktreeRow[],
  activity: ReadonlyMap<string, WorktreeActivity>,
  sessions: readonly RegisteredSession[],
): WorktreeGroup[] {
  const working = sessions.filter(session => session.endedAtMs === null);
  const groups = new Map<WorktreeGroupKey, WorktreeLine[]>();
  for (const worktree of worktrees) {
    const left = leftIn(worktree, activity.get(worktree.id));
    const key = groupOf(worktree, left);
    const lines = groups.get(key) ?? [];
    lines.push({
      worktree,
      left,
      sessions: working
        .filter(({ agent }) => agent.worktreeId === worktree.id || agent.worktreeIds.includes(worktree.id))
        .map(session => ({ session, home: session.agent.worktreeId === worktree.id })),
    });
    groups.set(key, lines);
  }
  return WORKTREE_GROUP_ORDER.flatMap(key => {
    const lines = groups.get(key);
    return lines ? [{ key, lines: lines.sort(byPlace) }] : [];
  });
}

const asFolder = (path: string) => `${path.replaceAll('\\', '/').replace(/\/+$/, '')}/`;

/** How many of `lines` a cleanup may remove: it leaves a worktree that stands outside the main checkout's folder. O(worktrees). */
export function cleanableCount(lines: readonly WorktreeLine[], worktrees: readonly WorktreeRow[]): number {
  const main = worktrees.find(({ mainCheckout }) => mainCheckout);
  if (!main) return 0;
  return lines.filter(({ worktree }) => !worktree.mainCheckout && asFolder(worktree.path).startsWith(asFolder(main.path))).length;
}
