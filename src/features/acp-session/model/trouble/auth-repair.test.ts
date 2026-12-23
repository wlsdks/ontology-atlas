import { describe, expect, it } from 'vitest';

import { authRepairOf, CODEX_LOGIN_COMMAND } from './auth-repair';

describe('authRepairOf', () => {
  it('gives Claude no terminal command: the card itself signs in', () => {
    expect(authRepairOf('claude-acp')).toEqual({ tool: 'claude', command: null });
  });

  it('sends Codex to its own terminal sign-in', () => {
    expect(authRepairOf('codex-acp')).toEqual({ tool: 'codex', command: CODEX_LOGIN_COMMAND });
    expect(CODEX_LOGIN_COMMAND).toBe('codex login');
  });

  it('offers no command for a tool it does not know', () => {
    expect(authRepairOf('gemini-acp')).toEqual({ tool: 'other', command: null });
    expect(authRepairOf(null)).toEqual({ tool: 'other', command: null });
  });
});
