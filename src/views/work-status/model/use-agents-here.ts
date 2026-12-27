import { useEffect, useState } from 'react';

import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
import { detectAgentRuntimes, type AgentRuntimeStatus } from '@/shared/lib/agent-chat/agent-runtimes';

/** The command that starts an agent whose sessions Atlas reads, the first one here offered. */
export type AgentCommand = (typeof AGENT_PROGRAMS)[number]['command'];

export interface AgentsHere {
  /** No coding agent of any kind was found. */
  none: boolean;
  /** `null`: neither agent Atlas reads was found, or the search failed. */
  command: AgentCommand | null;
  /** An agent is here whose sessions in a terminal Atlas does not read. */
  others: boolean;
}

/** A search that failed: nothing is claimed of what this computer holds. */
const NOT_KNOWN: AgentsHere = { none: false, command: null, others: false };

export function agentsHereOf(runtimes: readonly Pick<AgentRuntimeStatus, 'id' | 'cliPath'>[] | null): AgentsHere {
  if (runtimes === null) return NOT_KNOWN;
  const here = new Set(runtimes.filter(runtime => runtime.cliPath !== null).map(runtime => runtime.id));
  const read = AGENT_PROGRAMS.filter(program => here.has(program.id));
  return { none: here.size === 0, command: read[0]?.command ?? null, others: here.size > read.length };
}

/** Which coding agents this computer holds, looked up once when `ask` says so. `null` until it answers. */
export function useAgentsHere(ask: boolean): AgentsHere | null {
  const [agents, setAgents] = useState<AgentsHere | null>(null);
  useEffect(() => {
    if (!ask) return undefined;
    let cancelled = false;
    detectAgentRuntimes().then(
      runtimes => {
        if (!cancelled) setAgents(agentsHereOf(runtimes));
      },
      () => {
        if (!cancelled) setAgents(NOT_KNOWN);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [ask]);
  return agents;
}
