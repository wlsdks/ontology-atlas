/**
 * What `session/new` carries so the program starts with no tools, MCP servers or settings files and
 * saves no transcript, for the programs whose options were read and run; no other takes a quiet turn. `verbatimPrompts` keeps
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

/** Whether Atlas can hold the program to a quiet turn's promise: no tools, and nothing saved. */
export const canTakeQuietTurn = (runtimeId: string): boolean => QUIET_SESSION_META.has(runtimeId);
