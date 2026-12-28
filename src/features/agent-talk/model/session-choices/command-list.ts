import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';

/** The everyday commands of both programs that Atlas has words for. */
export type EverydayCommand =
  | 'clear' | 'compact' | 'context' | 'diff' | 'goal' | 'help' | 'init' | 'mcp' | 'memory' | 'new' | 'permissions' | 'plan'
  | 'review' | 'rewind' | 'skills' | 'status' | 'usage';

/**
 * Read from Claude Code's own list (code.claude.com/docs/en/commands, 2026-12-28) and Codex's source at
 * `rust-v0.180.0`. One that only looks comes first, as Enter behind a bare `/` runs it.
 */
export const EVERYDAY_COMMANDS: Readonly<Record<TalkProgramId, readonly EverydayCommand[]>> = {
  'claude-code': ['context', 'usage', 'diff', 'compact', 'clear', 'rewind', 'status', 'permissions', 'memory', 'mcp', 'init', 'help'],
  codex: ['status', 'usage', 'diff', 'compact', 'new', 'review', 'plan', 'goal', 'permissions', 'mcp', 'skills', 'init'],
};

/** Other whole names, which the list must not take for the beginning of one that it shows. */
const ALSO_COMMANDS: Readonly<Record<TalkProgramId, ReadonlySet<string>>> = {
  'claude-code': new Set(['agents', 'bug', 'cd', 'color', 'config', 'copy', 'cost', 'doctor', 'effort', 'exit', 'export', 'fast', 'focus', 'fork', 'goal', 'hooks', 'ide', 'login', 'logout', 'model', 'plan', 'plugin', 'recap', 'rename', 'restart', 'resume', 'review', 'run', 'sandbox', 'skills', 'stats', 'stop', 'tasks', 'theme', 'tui', 'voice']),
  codex: new Set(['agents', 'app', 'apps', 'archive', 'btw', 'cd', 'clear', 'config', 'copy', 'exit', 'export', 'fork', 'hooks', 'ide', 'model', 'plugins', 'ps', 'pwd', 'quit', 'raw', 'rc', 'recap', 'rename', 'resume', 'side', 'stop', 'theme', 'tui', 'vim', 'voice']),
};

export interface ListedCommand {
  name: string;
  what: string;
}

/** How well a name fits, the best first. `null` where nothing does. */
function fitOf({ name, what }: ListedCommand, query: string): number | null {
  const lower = name.toLowerCase();
  if (lower === query) return 0;
  if (lower.startsWith(query)) return 1;
  if (lower.split(/[-_:/]/u).some((part) => part.startsWith(query))) return 2;
  if (lower.includes(query)) return 3;
  return what.toLowerCase().includes(query) ? 4 : null;
}

/** Those that fit what is typed after the `/`; of two that fit alike the one that was listed first. */
export function commandsFor(commands: readonly ListedCommand[], typed: string): ListedCommand[] {
  const query = typed.toLowerCase();
  const names = new Set<string>();
  const fitting = commands.flatMap((command) => {
    const fit = fitOf(command, query);
    if (fit === null || names.has(command.name)) return [];
    names.add(command.name);
    return [{ command, fit }];
  });
  return fitting.sort((one, other) => one.fit - other.fit).map(({ command }) => command);
}

/** The one Enter runs before the person moves to another: only where what is typed begins its name, and is no other command. */
export function firstToRun(program: TalkProgramId, shown: readonly ListedCommand[], typed: string): string | null {
  const [first] = shown;
  const query = typed.toLowerCase();
  if (first === undefined || !first.name.toLowerCase().startsWith(query)) return null;
  const isAnother = first.name.toLowerCase() !== query && ALSO_COMMANDS[program].has(query);
  return isAnother ? null : first.name;
}
