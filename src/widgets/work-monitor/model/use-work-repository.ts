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
  const [picked, setPicked] = useArrivalMemory<string | null>(`work-status:repository:${vaultRoot ?? ''}`, null);
  const [visited, setVisited] = useArrivalMemory<string | null>(`work-status:visited:${vaultRoot ?? ''}`, null);
  const chosen = visited ?? picked;
  const [readAttempt, setReadAttempt] = useState(0);
  const bound = useBoundCodeFolder(isNative, readAttempt);
  const last = useLastRepository(isNative && chosen === null && vault.restoreAttempted && vaultRoot === null && bound.settled && bound.root === null && bound.goneProject === null);
  const isSettled = chosen !== null || (bound.settled && last !== undefined);
  const own = bound.root ?? (bound.goneProject === null ? vaultRoot ?? last ?? null : null);
  const root = isNative && isSettled ? chosen ?? own : null;
  const pickerTitle = useTranslations('codeFolder')('pickerTitle');
  const readAgain = () => setReadAttempt(attempt => attempt + 1);
  return {
    root,
    /** Whether `root` is the answer, a `null` one too. */
    isRootKnown: root !== null || (vault.restoreAttempted && isSettled),
    vaultRoot,
    bound,
    chosen,
    /** The repository Work is of by itself, also while it shows another one's work; `null` while it is not known. */
    home: isNative ? picked ?? (bound.settled ? own : null) : null,
    /** Shows the work of another repository, or with `null` that of the open folder again. */
    visit(repository: string | null) {
      setVisited(repository);
      if (repository === null) setPicked(null);
    },
    readAttempt,
    readAgain,
    /** Choosing the folder already read grants it on this Mac, and it is read again at once. */
    async choose() {
      const folder = await pickTauriSourceDirectory(pickerTitle);
      if (!folder) return;
      if (folder === root) return readAgain();
      setVisited(null);
      setPicked(folder);
    },
  };
}
