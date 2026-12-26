import { talkProgramOf } from '@/features/acp-session';
import { IS_CLAUDE_IN_TERMINAL } from '@/shared/config/agent/claude-in-terminal';
import { IS_CODEX_IN_TERMINAL } from '@/shared/config/agent/codex-in-terminal';
import { nameOfProgram, type TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';

export type PanelEngine = 'talk' | 'acp';

const IN_TERMINAL: Readonly<Record<TalkProgramId, boolean>> = { 'claude-code': IS_CLAUDE_IN_TERMINAL, codex: IS_CODEX_IN_TERMINAL };

/** What carries a panel's conversation with the agent `runtimeId`. */
export function panelEngineOf(runtimeId: string, inTerminal: Readonly<Record<TalkProgramId, boolean>> = IN_TERMINAL): PanelEngine {
  const program = talkProgramOf(runtimeId);
  return program !== null && inTerminal[program] ? 'talk' : 'acp';
}

/** Only Claude Code can be held to what a round may do, so a round of any other agent goes its old way. */
export const isRoundInTerminal = (runtimeId: string): boolean => talkProgramOf(runtimeId) === 'claude-code' && panelEngineOf(runtimeId) === 'talk';

/** The name a panel shows for the agent `runtimeId`, which the adapter calls `label`: in a terminal the person's own program runs. */
export function panelNameOf(runtimeId: string, label: string, engine: PanelEngine = panelEngineOf(runtimeId)): string {
  const program = talkProgramOf(runtimeId);
  return engine === 'talk' && program !== null ? nameOfProgram(program) : label;
}
