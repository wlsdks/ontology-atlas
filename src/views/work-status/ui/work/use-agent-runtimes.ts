import { useEffect, useState } from 'react';

import { detectAgentRuntimes, type AgentRuntimeStatus } from '@/shared/lib/agent-chat/agent-runtimes';
import { onAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';

/** The agents on this computer, `null` until they are known. No tool is asked anything. */
export function useAgentRuntimes(): readonly AgentRuntimeStatus[] | null {
  const [runtimes, setRuntimes] = useState<readonly AgentRuntimeStatus[] | null>(null);
  useEffect(() => {
    const read = () => void detectAgentRuntimes().then((found) => setRuntimes(found ?? []), () => setRuntimes([]));
    read();
    return onAgentRuntimesChanged(read);
  }, []);
  return runtimes;
}

/** One in the app's own folder is found by no terminal. */
export const isInTheTerminal = ({ cliPath, cliInApp }: AgentRuntimeStatus): boolean => cliPath !== null && !cliInApp;
