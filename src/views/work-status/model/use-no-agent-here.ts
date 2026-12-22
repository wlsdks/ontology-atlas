import { useEffect, useState } from 'react';

import { detectAcpRuntimes } from '@/shared/lib/agent-chat/tauri-acp';

/**
 * Whether this computer holds no coding agent at all, asked only once Claude Code was not found
 * (`ask`): another agent may still be here. `null` until detection answers; a detection that fails
 * reads as "not known to be empty", so the list keeps its ordinary words.
 */
export function useNoAgentHere(ask: boolean): boolean | null {
  const [none, setNone] = useState<boolean | null>(null);
  useEffect(() => {
    if (!ask) return undefined;
    let cancelled = false;
    detectAcpRuntimes().then(
      (runtimes) => {
        if (!cancelled) setNone(runtimes !== null && runtimes.every((runtime) => runtime.cliPath === null));
      },
      () => {
        if (!cancelled) setNone(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [ask]);
  return ask ? none : false;
}
