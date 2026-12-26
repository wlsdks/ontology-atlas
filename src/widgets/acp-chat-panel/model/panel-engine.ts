import { authRepairOf } from '@/features/acp-session';

/** Whether the panels talk with the person's own Claude Code in a terminal of Atlas. Off until Atlas can open one. */
const IS_CLAUDE_IN_TERMINAL = false;

export type PanelEngine = 'talk' | 'acp';

/** What carries a panel's conversation with the agent `runtimeId`. */
export const panelEngineOf = (runtimeId: string, isClaudeInTerminal: boolean = IS_CLAUDE_IN_TERMINAL): PanelEngine =>
  isClaudeInTerminal && authRepairOf(runtimeId).tool === 'claude' ? 'talk' : 'acp';
