import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import type { WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import type { AgentCommand } from './use-agents-here';

/** The most rows of either list; the rest is a count that leads to where all of them stand. */
export const LEFT_ROWS = 8;

export type FileChange = 'changed' | 'added' | 'removed';

export interface LeftFile {
  path: string;
  change: FileChange;
}

export interface LeftFiles {
  /** `unread`: Git did not answer for the main checkout. */
  status: 'reading' | 'unread' | 'read';
  /** Of the main checkout, last changed first and the removed ones last. */
  rows: readonly LeftFile[];
  count: number;
  /** The other worktrees with uncommitted files, most first. */
  elsewhere: readonly { branch: string; count: number }[];
}

type Activity = ReadonlyMap<string, WorktreeActivity>;

const NO_FILES: Omit<LeftFiles, 'status'> = { rows: [], count: 0, elsewhere: [] };

export function leftFilesOf(worktrees: readonly WorktreeRow[], activity: Activity): LeftFiles {
  const present = worktrees.filter(worktree => !worktree.missing);
  const main = present.find(worktree => worktree.mainCheckout);
  const read = main && activity.get(main.id);
  // "Nothing is left" speaks for every worktree, so it waits for all of them.
  if (!read || present.some(worktree => !activity.has(worktree.id))) return { status: 'reading', ...NO_FILES };
  const elsewhere = present
    .flatMap(worktree => {
      const count = worktree === main ? 0 : (activity.get(worktree.id)?.uncommitted ?? 0);
      return count > 0 ? [{ branch: worktree.branch ?? worktree.id, count }] : [];
    })
    .sort((a, b) => b.count - a.count);
  if (read.uncommitted === null) return { status: 'unread', ...NO_FILES, elsewhere };
  const rows: LeftFile[] = [
    ...read.files.map(({ path, isNew }) => ({ path, change: isNew ? 'added' as const : 'changed' as const })),
    ...(read.removedFiles ?? []).map(path => ({ path, change: 'removed' as const })),
  ];
  return { status: 'read', rows: rows.slice(0, LEFT_ROWS), count: read.uncommitted, elsewhere };
}

export interface LastCommit {
  atMs: number;
  /** `null` when the commit is not among those read. */
  subject: string | null;
}

/** The newest commit of the main checkout. */
export function lastCommitOf(worktrees: readonly WorktreeRow[], activity: Activity): LastCommit | null {
  const main = worktrees.find(worktree => worktree.mainCheckout);
  if (!main || main.lastCommitAt === null) return null;
  const newest = activity.get(main.id)?.commits?.[0];
  return { atMs: main.lastCommitAt * 1000, subject: newest && newest.at === main.lastCommitAt ? newest.subject : null };
}

/** What a shell reads as itself without quotes. */
const PLAIN = /^[\w@%+:,./-]+$/;
const quoted = (text: string) => (PLAIN.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`);

/** The folder as a shell reads it: quoted where it must be, with `~` outside the quotes, where alone it means the home folder. */
export function shellFolder(path: string): string {
  const short = displayFolderPath(path);
  if (short === '~') return short;
  return short.startsWith('~/') ? `~/${quoted(short.slice(2))}` : quoted(short);
}

export const startCommand = (folder: string, command: AgentCommand): string => `cd ${shellFolder(folder)} && ${command}`;
