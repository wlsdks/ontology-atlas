import { useEffect, useState } from 'react';

import { detectAcpRuntimes, type AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

import { listenInstallProgress } from './acp-doctor';

/** A coding agent this computer can start: found on disk, signed in or not yet asked. */
const INSTALLED: ReadonlySet<AcpRuntimeStatus['state']> = new Set(['ready', 'login-needed', 'login-unknown']);

/**
 * Whether any coding agent is installed, from the disk-only pass of the detection Agent setup draws
 * with: `null` until it answers, and outside the app, where nothing is detected. It reads again when
 * an install in Atlas finishes and when the window regains focus, so an agent installed in Atlas or
 * in a terminal turns the Agents tile back to the board without a restart.
 */
export function useAgentInstalled(): boolean | null {
  const [installed, setInstalled] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    let stop: (() => void) | null = null;
    const detect = () =>
      void detectAcpRuntimes().then(
        (runtimes) => {
          if (live && runtimes) setInstalled(runtimes.some((runtime) => INSTALLED.has(runtime.state)));
        },
        // Unread, the Agents tile opens the board as it would with an agent.
        (error: unknown) => reportWebviewError('unhandledrejection', error),
      );
    detect();
    // The chat panel's adapter fetch installs no agent; an install, a setup or a Node.js fetch might.
    void listenInstallProgress(null, (progress) => {
      if (progress.stage === 'done' && progress.job !== 'adapter') detect();
    }).then((unlisten) => {
      if (live) stop = unlisten;
      else unlisten();
    });
    window.addEventListener('focus', detect);
    return () => {
      live = false;
      stop?.();
      window.removeEventListener('focus', detect);
    };
  }, []);
  return installed;
}
