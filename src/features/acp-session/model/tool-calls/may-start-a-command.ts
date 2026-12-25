import { canonicalToolTitle, TOOL_LOOKUPS } from './tool-label';

/** Tool kinds that start no command. `think` is not one: Claude Code's subagents run commands under it. */
const KINDS_WITHOUT_A_COMMAND = new Set(['read', 'search', 'fetch', 'edit', 'delete', 'move', 'switch_mode']);

/** Whether the call may have left a command running; an MCP tool runs under its server, which is no command of the agent. */
export function mayStartACommand({ title, toolKind, rawInput }: { title: string; toolKind: string; rawInput?: unknown }): boolean {
  const name = canonicalToolTitle(title, rawInput);
  return !KINDS_WITHOUT_A_COMMAND.has(toolKind) && !name.startsWith('mcp__') && !TOOL_LOOKUPS.has(name);
}
