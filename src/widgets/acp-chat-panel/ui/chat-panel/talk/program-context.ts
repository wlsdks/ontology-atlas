import { createContext, useContext } from 'react';

import { nameOfProgram, type TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';

/** The program whose conversation the panel shows, for the lines that name it. */
export const ProgramOfPanel = createContext<TalkProgramId>('claude-code');

export function useProgramOfPanel(): { program: TalkProgramId; name: string } {
  const program = useContext(ProgramOfPanel);
  return { program, name: nameOfProgram(program) };
}
