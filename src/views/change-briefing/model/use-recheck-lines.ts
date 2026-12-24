import { useMemo } from 'react';

import { useGitAnswer, useOpenFolderRoot, type GitQuestion } from '@/features/vault-ontology';
import { gitRecheckDiffs, type RecheckDiff } from '@/shared/lib/git/tauri-recheck';
import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import type { RowChanges } from './recheck-changes';

/** A person reads a change here, not a file: past this the list says it is cut. */
const DIFF_MAX_LINES = 1000;

type Lines = readonly RecheckDiff[];

function linesOf(vaultPath: string, { key, files, comparedFrom, source }: RowChanges): GitQuestion<Lines> {
  const name = `recheck-lines:${key}`;
  const memory = `${vaultPath}:${name}`;
  return {
    key: name,
    async ask() {
      // The key names the last commit of every file, so what was read under it stays true.
      const kept = readArrivalMemory<Lines>(memory);
      if (kept) return { value: kept };
      const read = await gitRecheckDiffs(vaultPath, files.map((file) => ({ ...file, commit: comparedFrom!, source })), DIFF_MAX_LINES);
      if (read === null || read.length !== files.length) return 'unreadable';
      if (read.every((file) => file.refused || file.diff !== null)) writeArrivalMemory(memory, read);
      return { value: read };
    },
    isSame: (shown, next) => shown === next,
  };
}

/** What each file of `changes` changed, in their order; `null` with `isRead` when Git could not say. */
export function useRecheckLines(changes: RowChanges | null): { lines: Lines | null; isRead: boolean } {
  const root = useOpenFolderRoot();
  const canAsk = changes !== null && root !== null && changes.areFilesRead && changes.comparedFrom !== null;
  const key = canAsk ? changes.key : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names everything the question asks about
  const question = useMemo(() => (canAsk ? linesOf(root, changes) : null), [root, key]);
  const { value, status } = useGitAnswer(question);
  if (changes === null) return { lines: null, isRead: true };
  if (!canAsk) return { lines: null, isRead: root === null || changes.areFilesRead };
  return { lines: value, isRead: value !== null || status === 'unreadable' };
}
