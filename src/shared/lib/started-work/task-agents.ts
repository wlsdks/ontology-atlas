import { AGENT_PROGRAMS, PLAIN_AGENTS } from '@/shared/contract/agent-programs';
import { readStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';
import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';

export type AgentFacts = (typeof AGENT_PROGRAMS)[number];
/** The agents a task can be started with, by the word that starts each in a terminal. */
export type AgentCommand = AgentFacts['command'];

/** The agents that Atlas starts and has no recording of, by the id Rust gives each. */
export type PlainAgentId = (typeof PLAIN_AGENTS)[number]['id'];
/** Whom a task can be given to. */
export type TaskAgent = AgentCommand | PlainAgentId;

const TASK_AGENTS: readonly TaskAgent[] = [...AGENT_PROGRAMS.map(({ command }) => command), ...PLAIN_AGENTS.map(({ id }) => id)];

/** `null` for a word that names none of them. */
export const taskAgentOf = (word: unknown): TaskAgent | null => TASK_AGENTS.find((agent) => agent === word) ?? null;

export const plainAgentOf = (program: string) => PLAIN_AGENTS.find(({ id }) => id === program) ?? null;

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
export const nextAgentPreference = definePreference<TaskAgent>({
  key: KEY,
  values: TASK_AGENTS,
  fallback: USUAL_AGENT.command,
});
