import { useEffect, useEffectEvent, useSyncExternalStore } from 'react';

import type { AgentOfATask } from '@/shared/contract/new-tasks';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { newTaskAgents } from '@/shared/lib/started-work/tauri-started-work-link';

import { createAgentInstalls, type AgentInstall } from '../../../../model/work/agent-installs';
import { projectDesk, startedPrograms } from '../../desk';

const LOOKS_EACH_MS = 1_500;

const installs = createAgentInstalls({
  type: async (project, line, name) => {
    if (projectDesk.of(project).start === null) await projectDesk.look(project);
    return projectDesk.openTab(project, { line, name, agent: null });
  },
  here: async () => {
    const reply = await newTaskAgents();
    return new Set(reply.kind === 'ok' ? reply.value.agents.flatMap(({ id, isHere }) => (isHere ? [id as string] : [])) : []);
  },
  isOver: async (terminal) => {
    // eslint-disable-next-line no-restricted-syntax -- where the system does not say what runs, the agent itself is still looked for
    await startedPrograms.look().catch(() => undefined);
    return !startedPrograms.read().has(terminal);
  },
});

export interface AgentInstalls {
  of: (agent: string) => AgentInstall | null;
  /** Runs the maker's own command in the terminal of the project's folder. */
  start: (agent: AgentOfATask, tabName: string) => void;
}

/** What a person has installed from here, looked at while it runs; `onCame` names one that is there now. */
export function useAgentInstalls(project: string | null, onCame: (agent: string) => void): AgentInstalls {
  const now = useSyncExternalStore(installs.subscribe, installs.read);
  const isAnyRunning = Object.values(now).some(({ is }) => is === 'runs');
  const last = Object.keys(now).findLast((agent) => now[agent]!.is === 'came') ?? null;
  const came = useEffectEvent(onCame);
  useEffect(() => {
    if (last === null) return;
    installs.forget(last);
    came(last);
  }, [last]);
  useEffect(() => {
    if (!isAnyRunning) return undefined;
    let isLeft = false;
    let cancel: CancelDelay = () => undefined;
    const look = async () => {
      // eslint-disable-next-line no-restricted-syntax -- a look that failed is asked again right after, and the terminal shows the install itself
      await installs.look().catch(() => undefined);
      if (!isLeft) cancel = pollAgain(() => void look(), LOOKS_EACH_MS);
    };
    void look();
    return () => {
      isLeft = true;
      cancel();
    };
  }, [isAnyRunning]);
  return {
    of: (agent) => now[agent] ?? null,
    start: ({ id, install }, tabName) => void (project !== null && installs.start(project, id, { line: install, name: tabName })),
  };
}
