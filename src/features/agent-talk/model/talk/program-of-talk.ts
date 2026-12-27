import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';

import { NOT_BEGUN } from '../trouble/talk-trouble';
import type { TalkOpening } from './talk-contract';

const PROGRAMS: Readonly<Record<(typeof AGENT_PROGRAMS)[number]['command'], TalkProgramId>> = { claude: 'claude-code', codex: 'codex' };

/** The program a conversation with the agent `runtimeId` runs in a terminal; `null` for one that has no such way. */
export function talkProgramOf(runtimeId: string): TalkProgramId | null {
  const program = AGENT_PROGRAMS.find(({ id }) => id === runtimeId);
  return program ? PROGRAMS[program.command] : null;
}

/** What Atlas would have to hold the program to and cannot, so nothing is sent. */
export const NEEDS_CLAUDE_CODE = `${NOT_BEGUN}needs-claude-code`;

/** Codex takes no words of a screen beside the person's own, and no option holds it to one fix. */
export const canOpenWith = (program: TalkProgramId, { isOnAFix, screenRules }: { isOnAFix: boolean; screenRules: string | null }): boolean =>
  program === 'claude-code' || (!isOnAFix && !screenRules?.trim());

/** Codex's own instructions would give way to Atlas's, so it is told none. */
export const instructionsFor = (program: TalkProgramId, words: string): TalkOpening['instructions'] => (program === 'codex' ? '' : words);
