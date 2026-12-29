import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { useBoundCodeFolder } from '@/features/harness-report';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { useLastRepository } from './use-last-repository';

/**
 * Which repository Work is of. A folder picked there, then the project's connected code folder, then the open folder's own
 * repository; that one is offered, never read, in place of a connected folder that is gone. With no folder
 * open at all, Work stands where the last work was started, so no restart asks for that folder again.
 */
export function useWorkRepository(isNative: boolean) {
  const vault = useLocalVaultState('handle', 'restoreAttempted');
  const vaultRoot = isNative && vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const [chosen, setChosen] = useArrivalMemory<string | null>(`work-status:repository:${vaultRoot ?? ''}`, null);
  const [readAttempt, setReadAttempt] = useState(0);
  const bound = useBoundCodeFolder(isNative, readAttempt);
  const last = useLastRepository(isNative && chosen === null && vault.restoreAttempted && vaultRoot === null && bound.settled && bound.root === null && bound.goneProject === null);
  const isSettled = chosen !== null || (bound.settled && last !== undefined);
  const root = isNative && isSettled ? chosen ?? bound.root ?? (bound.goneProject === null ? vaultRoot ?? last ?? null : null) : null;
  const pickerTitle = useTranslations('codeFolder')('pickerTitle');
  const readAgain = () => setReadAttempt(attempt => attempt + 1);
  return {
    root,
    /** Whether `root` is the answer, a `null` one too. */
    isRootKnown: root !== null || (vault.restoreAttempted && isSettled),
    vaultRoot,
    bound,
    chosen,
    setChosen,
    readAttempt,
    readAgain,
    /** Choosing the folder already read grants it on this Mac, and it is read again at once. */
    async choose() {
      const picked = await pickTauriSourceDirectory(pickerTitle);
      if (!picked) return;
      if (picked === root) readAgain();
      else setChosen(picked);
    },
  };
}
