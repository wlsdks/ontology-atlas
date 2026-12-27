import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';

import { talkProgramOf } from '../talk/program-of-talk';

/** The only path to "a talk with it opens here", or one screen offers a chat that another cannot open. */
export const hasTalk = (runtimeId: string): boolean => talkProgramOf(runtimeId) !== null;

/** Whether the program's own settings, as Atlas starts it, ask before each call of our MCP server; `false`, for any other, keeps the gate of the server. */
export function runtimeOwnsWriteGate(runtimeId: string | null | undefined): boolean {
  return typeof runtimeId === 'string' && ASKING_BY_SETTINGS.has(runtimeId);
}

/** A connector's tools must reach a person as a question before they run; only those settings are known to do that (Codex does not for our own server). */
export function runtimeCarriesConnectors(runtimeId: string | null | undefined): boolean {
  return typeof runtimeId === 'string' && ASKING_BY_SETTINGS.has(runtimeId);
}

const ASKING_BY_SETTINGS: ReadonlySet<string> = new Set(AGENT_PROGRAMS.filter(program => program.settingsMakeItAsk).map(program => program.id));
