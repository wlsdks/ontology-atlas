import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
import { readStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';

export type AgentFacts = (typeof AGENT_PROGRAMS)[number];
/** The agents a task can be started with, by the word that starts each in a terminal. */
export type AgentCommand = AgentFacts['command'];

/** `null` for the program of a task that another build of Atlas started. */
export const agentOf = (program: string): AgentFacts | null => AGENT_PROGRAMS.find(({ command }) => command === program) ?? null;

/** Whether its maker's mark may stand for it on Work. Any other is told by its name. */
export const hasItsMark = (tool: string | null): boolean => AGENT_PROGRAMS.some((agent) => agent.tool === tool && agent.hasItsMark);

/** Who works on a task where nobody else was picked. */
export const USUAL_AGENT = AGENT_PROGRAMS[0];

const KEY = 'ontology-atlas:task-agent:v1';

/** Nobody was picked yet, so another agent may stand in for a usual one that is not here. */
export const isNobodyPicked = (): boolean => readStoredText(KEY) === null;

/** Whom the next task goes to: the agent a person picked last. */
export const nextAgentPreference = definePreference<AgentCommand>({
  key: KEY,
  values: AGENT_PROGRAMS.map(({ command }) => command),
  fallback: USUAL_AGENT.command,
});
