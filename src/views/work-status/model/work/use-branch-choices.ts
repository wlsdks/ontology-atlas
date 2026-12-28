import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ListedRefs } from '@/shared/contract/git-history';
import type { WorktreeRow } from '@/shared/contract/work-status';
import { codeFolderRefs, fetchCodeFolder } from '@/shared/lib/git/repository/refs';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { readWorkStatus } from '@/shared/lib/work-status/tauri-work-status';

import { branchChoicesOf, type BranchChoice } from './branch-choices';

interface Read {
  of: string;
  refs: ListedRefs | null;
  worktrees: readonly WorktreeRow[];
}

export interface BranchesThere {
  /** `null` until they were read. */
  choices: readonly BranchChoice[] | null;
  /** What the repository's folder is called: the map may lie in a folder of it, such as `atlas`. */
  repositoryName: string | null;
  /** The remote a fetch asks, where the repository has it. */
  remote: 'origin' | null;
  readAgain: () => Promise<void>;
  /** False where nothing came. */
  fetch: () => Promise<boolean>;
}

/** The branches of the repository around `folder`, with who works on each. Read as the window opens and when the person asks, never on a clock. */
export function useBranchChoices(folder: string | null, tasks: readonly StartedTask[], waiting: ReadonlySet<string>): BranchesThere {
  const [read, setRead] = useState<Read | null>(null);
  const asked = useRef(0);
  const readAgain = useCallback(async () => {
    if (folder === null) return;
    const turn = (asked.current += 1);
    const [refs, status] = await Promise.all([codeFolderRefs(folder), readWorkStatus(folder)]);
    if (asked.current !== turn) return;
    setRead({ of: folder, refs, worktrees: (status.kind === 'ok' && status.value?.worktrees) || [] });
  }, [folder]);
  // A task that came or went took a branch, or left one.
  const places = tasks.map((task) => task.folder).join('\n');
  useEffect(() => {
    void readAgain();
    return () => void (asked.current += 1);
  }, [readAgain, places]);

  const now = read?.of === folder ? read : null;
  const choices = useMemo(() => (now === null ? null : now.refs === null ? [] : branchChoicesOf(now.refs, { tasks, waiting, worktrees: now.worktrees })), [now, tasks, waiting]);
  return {
    choices,
    repositoryName: now?.refs?.worktrees.find(({ isThis }) => isThis)?.folderName ?? null,
    remote: now?.refs?.remotes.some(({ name }) => name === 'origin') ? 'origin' : null,
    readAgain,
    async fetch() {
      const hasCome = folder !== null && (await fetchCodeFolder(folder));
      if (hasCome) await readAgain();
      return hasCome;
    },
  };
}
