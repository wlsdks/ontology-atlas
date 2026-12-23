import type { OrganizationProblem } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** The problems that keep a whole document out of every answer: its text cannot be read, or it names no type. */
const WHOLE_FILE = new Set(['unreadable', 'unknown-type']);

/** A claim that names a document the folder read holds no usable copy of. */
const LOST_LINK = new Set(['target-missing', 'target-type']);

/** The folders of those who hold work: a claim that points into one of them names a holder. */
const HOLDER_DIRS = ['organization/roles/', 'organization/units/'];

/** The relations that say who holds a document. */
export const HOLDER_RELATIONS: ReadonlySet<string> = new Set(['decided_by', 'owned_by', 'access_granted_by', 'done_by']);

/** The slugs of the documents that are left out whole, in the answer's order. */
export function unreadFiles(problems: readonly OrganizationProblem[]): string[] {
  return [...new Set(problems.filter((problem) => WHOLE_FILE.has(problem.code)).map((problem) => problem.where))];
}

/**
 * The documents that name a holder whose own file is left out, so nobody standing as their holder
 * is not an answer: a claim of theirs was set aside only because that file could not be read.
 */
export function holderUnread(problems: readonly OrganizationProblem[]): ReadonlySet<string> {
  const holders = new Set(unreadFiles(problems).filter((slug) => HOLDER_DIRS.some((dir) => slug.startsWith(dir))));
  if (holders.size === 0) return new Set();
  return new Set(
    problems
      // `target-missing` carries the slug alone, `target-type` the slug and what it is instead.
      .filter((problem) => LOST_LINK.has(problem.code) && holders.has(problem.detail.split(' ')[0] ?? ''))
      .map((problem) => problem.where.split(' ')[0] ?? ''),
  );
}
