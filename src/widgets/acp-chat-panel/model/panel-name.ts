import { talkProgramOf } from '@/features/acp-session';
import { nameOfProgram } from '@/shared/lib/agent-chat/talk/talk-program';

/** The name a panel shows for the agent `runtimeId`, which the list of agents calls `label`: the person's own program runs. */
export function panelNameOf(runtimeId: string, label: string): string {
  const program = talkProgramOf(runtimeId);
  return program === null ? label : nameOfProgram(program);
}
