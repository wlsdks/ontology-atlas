import { useState } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { useBoundCodeFolder } from './use-harness-repository';

/** The repository whose code a screen is about. */
export interface CodeRepository {
  /** The connected code folder, else the open folder's own repository; `null` while neither is known. */
  root: string | null;
  /** Whether Git, which shows the repository around the open folder, shows this one. */
  isShownInGit: boolean;
  /** Whose connected folder is not where it was, so no other folder may stand in for it. */
  goneProject: string | null;
  /** Rises with each `readAgain`, so that a read which failed starts anew. */
  attempt: number;
  readAgain: () => void;
}

/** While `isAsked` is false nothing is read, and there is no root. */
export function useCodeRepository(isAsked = true): CodeRepository {
  const { handle } = useLocalVaultState('handle');
  const [attempt, setAttempt] = useState(0);
  const bound = useBoundCodeFolder(isAsked, attempt);
  const openFolder = handle ? (getTauriVaultRootPath(handle) ?? null) : null;
  return {
    root: isAsked && bound.settled && bound.goneProject === null ? (bound.root ?? openFolder) : null,
    isShownInGit: bound.root === null || bound.isOfOpenRepository,
    goneProject: bound.goneProject,
    attempt,
    readAgain: () => setAttempt((before) => before + 1),
  };
}
