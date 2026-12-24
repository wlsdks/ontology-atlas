import { useMemo } from 'react';

import type { FileAnswer } from '@/shared/lib/open-vault/evidence-protocol';
import { conceptsOfFilesInOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-evidence';
import { sameEntries, useGitAnswer, type GitQuestion } from './git-answers';

/** What the map says of each file asked about. A file missing here has no answer. */
export type FileConcepts = ReadonlyMap<string, FileAnswer>;

const NONE: FileConcepts = new Map();

const conceptsOf = (paths: readonly string[], from: string | null, project: string | null): GitQuestion<FileConcepts> => ({
  key: `file-concepts:${JSON.stringify([from, project, paths])}`,
  async ask(at, look) {
    const answers = await conceptsOfFilesInOpenVault(at, look, paths, from, project);
    return { value: new Map(answers.map((answer, index) => [paths[index]!, answer])) };
  },
  isSame: (shown, next) => sameEntries(shown, next, (one, other) => JSON.stringify(one) === JSON.stringify(other)),
});

/**
 * Which concepts of the open folder each file touches, and why. `from` is the folder `paths` are
 * read from, `null` for the code folder; `project` leaves out what only other projects contain.
 * Asked again at each look at Git, since a code folder may be connected and a worktree made between
 * two. `null` until Rust has answered about these paths; empty with no folder held and after a
 * failure.
 */
export function useFileConcepts(paths: readonly string[], from: string | null, project: string | null): FileConcepts | null {
  const question = useMemo(() => (paths.length > 0 ? conceptsOf(paths, from, project) : null), [from, paths, project]);
  const { value, status } = useGitAnswer(question);
  if (question === null) return NONE;
  return value ?? (status === 'reading' ? null : NONE);
}
