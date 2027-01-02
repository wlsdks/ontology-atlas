import { useCallback, useEffect, useState } from 'react';

import type { AgentOfATask } from '@/shared/contract/new-tasks';
import { onAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { newTaskAgents } from '@/shared/lib/started-work/tauri-started-work-link';

export interface TaskAgents {
  /** On this computer or not. */
  agents: readonly AgentOfATask[];
  readAgain: () => void;
}

/** The agents a task can be given to in place of Claude Code. No program is run for it. */
export function useTaskAgents(): TaskAgents {
  const [agents, setAgents] = useState<readonly AgentOfATask[]>([]);
  const readAgain = useCallback(() => {
    newTaskAgents().then((reply) => reply.kind === 'ok' && setAgents(reply.value.agents), () => undefined);
  }, []);
  useEffect(() => {
    readAgain();
    // One may have been installed in another program.
    window.addEventListener('focus', readAgain);
    const stop = onAgentRuntimesChanged(readAgain);
    return () => {
      window.removeEventListener('focus', readAgain);
      stop();
    };
  }, [readAgain]);
  return { agents, readAgain };
}
