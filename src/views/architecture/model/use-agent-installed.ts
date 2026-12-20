import { useEffect, useState } from 'react';

import { detectAcpRuntimes, type AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

/** A coding agent this computer can start: found on disk, signed in or not yet asked. */
const INSTALLED: ReadonlySet<AcpRuntimeStatus['state']> = new Set(['ready', 'login-needed', 'login-unknown']);

/**
 * Whether any coding agent is installed, from the disk-only pass of the detection Setup draws with:
 * `null` until it answers, and outside the app, where nothing is detected.
 */
export function useAgentInstalled(): boolean | null {
  const [installed, setInstalled] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void detectAcpRuntimes().then(
      (runtimes) => {
        if (live && runtimes) setInstalled(runtimes.some((runtime) => INSTALLED.has(runtime.state)));
      },
      // Unread, Harness arrives as it would with an agent: on Context.
      (error: unknown) => reportWebviewError('unhandledrejection', error),
    );
    return () => {
      live = false;
    };
  }, []);
  return installed;
}
