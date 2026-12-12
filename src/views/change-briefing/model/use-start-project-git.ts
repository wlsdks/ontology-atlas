import { useCallback, useState } from 'react';

import { useNativeErrorLookup } from '@/shared/lib/desktop-shell/use-native-error-lookup';
import { gitErrorMessage, gitInitProject } from '@/shared/lib/git/tauri-git';

/**
 * Starts Git in the untracked project above the folder, only from the button's press (never on
 * mount, focus or refresh), then asks Merged's question again so the page reads the new history.
 */
export function useStartProjectGit(vault: string | null, project: string, recheck: () => void) {
  const nativeErrors = useNativeErrorLookup();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = useCallback(async () => {
    if (!vault || running) return;
    setRunning(true);
    setError(null);
    try {
      await gitInitProject(vault, project);
      recheck();
    } catch (failure) {
      setError(gitErrorMessage(failure, nativeErrors));
    } finally {
      setRunning(false);
    }
  }, [vault, project, recheck, running, nativeErrors]);
  return { start, running, error };
}
