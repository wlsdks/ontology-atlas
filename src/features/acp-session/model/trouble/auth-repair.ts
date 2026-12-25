import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';

/**
 * Which tool holds the sign-in, and the terminal command that renews it. Codex reads the terminal's
 * `~/.codex/auth.json` through a link, so only its own sign-in there helps; Claude signs in from the
 * app. Any other tool gets no command: a command for the wrong tool does nothing.
 */
export interface AuthRepair {
  tool: (typeof AGENT_PROGRAMS)[number]['command'] | 'other';
  command: string | null;
}

export function authRepairOf(runtimeId: string | null | undefined): AuthRepair {
  const program = AGENT_PROGRAMS.find(({ id }) => id === runtimeId);
  return program ? { tool: program.command, command: program.signInCommand } : { tool: 'other', command: null };
}
