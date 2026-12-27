import type { TalkPermissionRequest } from './permission-request';

export interface ShellCommand {
  command: string;
  /** Where the adapter says it runs; null when it does not say. An earlier `cd` may have moved it, so nothing may name a folder for it. */
  cwd: string | null;
}

/** Claude Code's Bash input carries no more than these; any other argument could change what runs. */
const SHELL_ARGUMENTS = new Set(['command', 'description', 'cwd', 'timeout', 'run_in_background']);

/**
 * The command a shell request runs, when its arguments are the plain ones Rust can judge: a command
 * string, an optional description, working folder and timeout, and never a background run.
 */
export function shellCommandOf(request: TalkPermissionRequest): ShellCommand | null {
  if (request.toolKind !== 'execute') return null;
  const { command, cwd, description, timeout, run_in_background: background } = request.rawInput;
  if (typeof command !== 'string' || command.length === 0) return null;
  if (Object.keys(request.rawInput).some((key) => !SHELL_ARGUMENTS.has(key))) return null;
  if (description !== undefined && typeof description !== 'string') return null;
  if (timeout !== undefined && typeof timeout !== 'number') return null;
  if (background !== undefined && background !== false) return null;
  if (cwd !== undefined && typeof cwd !== 'string') return null;
  return { command, cwd: cwd ?? null };
}
