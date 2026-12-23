/**
 * Which tool holds the sign-in, and the terminal command that renews it. Codex reads the terminal's
 * `~/.codex/auth.json` through a link, so only its own sign-in there helps; Claude signs in from the
 * app. Any other tool gets no command: a command for the wrong tool does nothing.
 */
export type AuthRepair =
  | { tool: 'claude'; command: null }
  | { tool: 'codex'; command: string }
  | { tool: 'other'; command: null };

export const CODEX_LOGIN_COMMAND = 'codex login';

export function authRepairOf(runtimeId: string | null | undefined): AuthRepair {
  if (runtimeId === 'claude-acp') return { tool: 'claude', command: null };
  if (runtimeId === 'codex-acp') return { tool: 'codex', command: CODEX_LOGIN_COMMAND };
  return { tool: 'other', command: null };
}
