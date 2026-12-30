import type { ChangedFile } from '@/shared/lib/work-status/tauri-work-status';

/** Edits further back than the board looks do not meet any more. */
const MEETS_WITHIN_MS = 60 * 60_000;

export interface SharedFile {
  path: string;
  /** When each side wrote it last. */
  mineAtMs: number;
  theirsAtMs: number;
}

export interface Meeting {
  /** The other worktree. */
  with: string;
  /** Written last first. */
  files: SharedFile[];
}

/**
 * Which of `worktrees` write the same file: not committed in both, and written in each within the last hour.
 * O(files log files); a folder Git names whole says nothing of its files.
 */
export function meetingsOf(worktrees: ReadonlyMap<string, readonly ChangedFile[]>, nowMs: number): Map<string, Meeting[]> {
  const writers = new Map<string, { worktree: string; atMs: number }[]>();
  for (const [worktree, files] of worktrees) {
    for (const { path, changedAt } of files) {
      if (changedAt === null || path.endsWith('/') || nowMs - changedAt * 1000 > MEETS_WITHIN_MS) continue;
      const of = writers.get(path);
      if (of) of.push({ worktree, atMs: changedAt * 1000 });
      else writers.set(path, [{ worktree, atMs: changedAt * 1000 }]);
    }
  }
  const shared = [...writers].filter(([, of]) => of.length > 1).map(([path, of]) => ({ path, of, atMs: Math.max(...of.map(({ atMs }) => atMs)) })).sort((a, b) => b.atMs - a.atMs);
  const meetings = new Map<string, Meeting[]>();
  for (const { path, of } of shared) {
    for (const { worktree, atMs: mineAtMs } of of) {
      const mine = meetings.get(worktree) ?? [];
      meetings.set(worktree, mine);
      for (const other of of) {
        if (other.worktree === worktree) continue;
        const known = mine.find((meeting) => meeting.with === other.worktree);
        const file = { path, mineAtMs, theirsAtMs: other.atMs };
        if (known) known.files.push(file);
        else mine.push({ with: other.worktree, files: [file] });
      }
    }
  }
  return meetings;
}
