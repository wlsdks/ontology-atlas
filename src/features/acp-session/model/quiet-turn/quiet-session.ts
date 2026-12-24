/** Whether the program keeps nothing of a quiet turn on this computer. The caller shows `not-known`. */
export type QuietTurnSaving = 'nothing-saved' | 'not-known';

/**
 * What `session/new` carries so the program starts with no tools, MCP servers or settings files and
 * saves no transcript, for the programs whose options were read and run. `verbatimPrompts` keeps
 * pasted words words: without it Claude Code opens the file an `@path` in them names and sends it.
 */
const QUIET_SESSION_META: ReadonlyMap<string, Record<string, unknown>> = new Map([
  ['claude-acp', {
    claudeCode: {
      options: {
        tools: [],
        settingSources: [],
        strictMcpConfig: true,
        persistSession: false,
        verbatimPrompts: true,
      },
    },
  }],
]);

export function quietSessionMeta(runtimeId: string): Record<string, unknown> | null {
  return QUIET_SESSION_META.get(runtimeId) ?? null;
}

export function quietTurnSaving(runtimeId: string): QuietTurnSaving {
  return QUIET_SESSION_META.has(runtimeId) ? 'nothing-saved' : 'not-known';
}
