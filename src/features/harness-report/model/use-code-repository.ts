import { useState } from 'react';

import { useLocalVaultState } from '@/entities/vault-session';
import { useBoundCodeFolder } from '@/features/harness-report';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

export interface TicketRepository {
  /** The connected code folder, else the open folder's own repository; `null` while neither is known. */
  root: string | null;
  /** Whose connected folder is not where it was, so no other folder may stand in for it. */
  goneProject: string | null;
  /** Rises with each `readAgain`, so that a read which failed starts anew. */
  attempt: number;
  readAgain: () => void;
}

export function useTicketRepository(): TicketRepository {
  const { handle } = useLocalVaultState('handle');
  const [attempt, setAttempt] = useState(0);
  const bound = useBoundCodeFolder(true, attempt);
  const openFolder = handle ? (getTauriVaultRootPath(handle) ?? null) : null;
  return {
    root: bound.settled && bound.goneProject === null ? (bound.root ?? openFolder) : null,
    goneProject: bound.goneProject,
    attempt,
    readAgain: () => setAttempt((before) => before + 1),
  };
}
