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

/**
 * Their other names, from the same two places: typed whole, one goes out though a skill of the person's begins so
 * too. A name that is missing here costs an Escape, and is said to be on no list.
 */
const OTHER_COMMANDS: Readonly<Record<TalkProgramId, ReadonlySet<string>>> = {
  'claude-code': new Set(['add-dir', 'agents', 'app', 'artifacts', 'autocompact', 'background', 'batch', 'bg', 'branch', 'btw', 'bug', 'cd', 'changelog', 'checkpoint', 'checkup', 'chrome', 'color', 'config', 'continue', 'copy', 'cost', 'dataviz', 'debug', 'design', 'desktop', 'doctor', 'effort', 'exit', 'export', 'fast', 'feedback', 'focus', 'fork', 'goal', 'hooks', 'ide', 'import', 'insights', 'keybindings', 'login', 'logout', 'loop', 'mobile', 'model', 'new', 'notifications', 'passes', 'plan', 'plugin', 'plugins', 'powerup', 'proactive', 'project', 'quit', 'rc', 'recap', 'release-notes', 'rename', 'reset', 'restart', 'resume', 'review', 'routines', 'run', 'sandbox', 'schedule', 'settings', 'share', 'ship', 'simplify', 'skills', 'stats', 'statusline', 'steward', 'stop', 'tasks', 'team-onboarding', 'teleport', 'theme', 'tui', 'undo', 'update', 'upgrade', 'verify', 'vim', 'voice', 'workflows']),
  codex: new Set(['agents', 'app', 'apps', 'approve', 'archive', 'btw', 'cd', 'clear', 'config', 'copy', 'cwd', 'daemon', 'daybreak', 'debug-config', 'delete', 'dot', 'exit', 'experimental', 'export', 'feedback', 'fork', 'hooks', 'ide', 'import', 'keymap', 'logout', 'memories', 'mention', 'model', 'persistent', 'pet', 'pets', 'plugins', 'presets', 'ps', 'pwd', 'quit', 'raw', 'rc', 'recap', 'remote', 'rename', 'resume', 'rollout', 'side', 'statusline', 'stop', 'subagents', 'theme', 'title', 'tui', 'vim', 'voice', 'warnings', 'worktree']),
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

/** The first of those whose name begins with what is typed, as the list has them. */
export const firstBegunBy = (shown: readonly ListedCommand[], typed: string): string | null =>
  shown.find(({ name }) => name.toLowerCase().startsWith(typed.toLowerCase()))?.name ?? null;

/** The one Enter runs before the person moves to another: an everyday one that is begun, or one typed whole. */
export function firstToRun(program: TalkProgramId, shown: readonly ListedCommand[], typed: string): string | null {
  const first = shown[0]?.name;
  if (first === undefined || first !== firstBegunBy(shown, typed)) return null;
  const isEveryday = (EVERYDAY_COMMANDS[program] as readonly string[]).includes(first);
  return isEveryday || first.toLowerCase() === typed.toLowerCase() ? first : null;
}

/**
 * One of the person's own that is only begun, or the first that a word of their language finds, as no program has
 * a command of such a name: Enter writes its whole name, and the next Enter runs it.
 */
export function toWriteWhole(program: TalkProgramId, shown: readonly ListedCommand[], typed: string): string | null {
  if (firstToRun(program, shown, typed) !== null || OTHER_COMMANDS[program].has(typed.toLowerCase())) return null;
  return firstBegunBy(shown, typed) ?? (/\P{ASCII}/u.test(typed) ? shown[0]?.name ?? null : null);
}

/** Whether what is typed is, or begins, a name that Atlas knows. The programs may have others. */
export function beginsAKnownCommand(program: TalkProgramId, listed: readonly ListedCommand[], typed: string): boolean {
  const names = [...OTHER_COMMANDS[program], ...listed.map(({ name }) => name.toLowerCase())];
  return names.some((name) => name.startsWith(typed.toLowerCase()));
}
