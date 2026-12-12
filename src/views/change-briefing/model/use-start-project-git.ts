import { useCallback, useState } from 'react';

import { useNativeErrorLookup } from '@/shared/lib/desktop-shell/use-native-error-lookup';
import { gitErrorMessage, gitInitProject } from '@/shared/lib/git/tauri-git';

/**
 * Starts Git in the untracked project above the folder, only from the button's press (never on
 * mount, focus or refresh), then asks Merged's question again, after a failure too, so the page
 * shows what is true now. An error belongs to the folder and project it was pressed for.
 */
export function useStartProjectGit(vault: string | null, project: string, recheck: () => void) {
  const nativeErrors = useNativeErrorLookup();
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const key = `${vault ?? ''}\u0000${project}`;
  const start = useCallback(async () => {
    if (!vault || running) return;
    setRunning(true);
    setFailure(null);
    try {
      await gitInitProject(vault, project);
    } catch (error) {
      setFailure({ key, message: gitErrorMessage(error, nativeErrors) });
    } finally {
      setRunning(false);
      recheck();
    }
  }, [vault, project, key, recheck, running, nativeErrors]);
  const error = failure?.key === key ? failure.message : null;
  return { start, running, error };
}
