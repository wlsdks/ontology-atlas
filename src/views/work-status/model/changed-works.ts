import type { WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import type { MonitorSession } from './monitor-view';

/** Files not committed in one worktree, and whose they are. */
export interface ChangedWork {
  /** The worktree's id. */
  key: string;
  worktree: WorktreeRow;
  /** The session at work there with the lowest number. */
  session: MonitorSession | null;
  /** 0 once they are committed. */
  uncommitted: number;
  /** The file written last; `null` where Git gave no name. */
  latest: { path: string; atMs: number | null } | null;
}

export interface ChangedWorks {
  /** By worktree. */
  works: ReadonlyMap<string, ChangedWork>;
  /** Those with files not committed, in the order they are first listed. A half that is still being read is empty. */
  order: string[];
}

/**
 * Where files wait to be committed: worktrees with a session at work first, then the others, each
 * half from the newest change on. A half is listed once every worktree of it has been read, so none
 * is pushed down by one read a moment later. O(files + worktrees x sessions).
 */
export function changedWorksOf(worktrees: readonly WorktreeRow[], activity: ReadonlyMap<string, WorktreeActivity>, sessions: readonly MonitorSession[]): ChangedWorks {
  const standing = worktrees.filter(({ missing }) => !missing);
  const works = new Map(standing.map((worktree): [string, ChangedWork] => {
    const read = activity.get(worktree.id);
    const newest = read?.files?.reduce<NonNullable<WorktreeActivity['files']>[number] | null>((last, file) => (last === null || (file.changedAt ?? 0) > (last.changedAt ?? 0) ? file : last), null) ?? null;
    return [worktree.id, {
      key: worktree.id,
      worktree,
      session: sessions.filter(({ agent, endedAtMs }) => agent.worktreeId === worktree.id && endedAtMs === null).toSorted((a, b) => a.number - b.number)[0] ?? null,
      uncommitted: read?.uncommitted ?? 0,
      latest: newest && { path: newest.path, atMs: newest.changedAt === null ? null : newest.changedAt * 1000 },
    }];
  }));
  const half = (isLive: boolean): string[] => {
    const all = [...works.values()].filter(({ session }) => (session !== null) === isLive);
    if (all.some(({ key }) => !activity.has(key))) return [];
    return all.filter(({ uncommitted }) => uncommitted > 0).toSorted((a, b) => (b.latest?.atMs ?? 0) - (a.latest?.atMs ?? 0)).map(({ key }) => key);
  };
  const live = half(true);
  return { works, order: standing.every(({ id }) => activity.has(id)) ? [...live, ...half(false)] : live };
}

/** `kept` with what `order` adds at its end, as far as `most` go: a row on show never moves, and one that was committed stays until the list is opened again. */
export function keptInPlace(kept: readonly string[], order: readonly string[], most: number): readonly string[] {
  const added = order.filter((key) => !kept.includes(key)).slice(0, Math.max(0, most - kept.length));
  return added.length === 0 ? kept : [...kept, ...added];
}
