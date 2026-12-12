/**
 * A hook detail's first sentence: when the hook runs and what its answer does, from its event and
 * matcher alone. Read against each tool's hooks reference: Claude Code
 * (code.claude.com/docs/en/hooks: PreToolUse can block the call, PostToolUse shows its output to
 * Claude after the tool ran, Stop when Claude finishes responding, SubagentStop when a subagent
 * finishes) and Codex (developers.openai.com/codex/hooks: the same four events; shell commands and
 * its unified exec tool `exec_command` match as `Bash`, `apply_patch` as `Edit` or `Write`). Pure.
 */

/** What a tool event's matcher names, in the words the sentence uses. */
export type HookTarget = 'bash' | 'edit' | 'any' | 'named';

/** The message under `scopes.when` and the values it takes. */
export interface HookSentence {
  /** `preAsync.*` only for `scopes.when`: the short list phrase reads the same either way. */
  key: `${'pre' | 'preAsync' | 'post'}.${HookTarget}` | 'stop' | 'subagentStop' | 'other';
  values: { event: string; matcher: string };
}

/** Tools that run a terminal command: `Bash`, and Codex's unified exec tool under its two names. */
const SHELL_TOOLS: ReadonlySet<string> = new Set(['Bash', 'exec_command', 'functions.exec_command']);

/** Tools that write files: Claude Code's editing tools, and Codex's `apply_patch`, which also matches as Edit or Write. */
const FILE_TOOLS: ReadonlySet<string> = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'apply_patch', 'functions.apply_patch']);

export function hookTarget(matcher: string | null): HookTarget {
  const trimmed = matcher?.trim() ?? '';
  if (trimmed === '' || trimmed === '*') return 'any';
  const names = trimmed.split('|').map((name) => name.trim());
  if (names.every((name) => SHELL_TOOLS.has(name))) return 'bash';
  return names.every((name) => FILE_TOOLS.has(name)) ? 'edit' : 'named';
}

/**
 * One matcher for entries a list draws as one row: none when any entry matches every tool, else
 * each distinct matcher joined as the alternatives they are.
 */
export function joinedMatcher(matchers: readonly (string | null)[]): string | null {
  const names: string[] = [];
  for (const matcher of matchers) {
    const trimmed = matcher?.trim() ?? '';
    if (trimmed === '' || trimmed === '*') return null;
    if (!names.includes(trimmed)) names.push(trimmed);
  }
  return names.length > 0 ? names.join('|') : null;
}

/** `runsAlongside`: an `async` hook, which runs beside the tool call and so cannot refuse it. */
export function hookSentence(event: string, matcher: string | null, runsAlongside = false): HookSentence {
  const values = { event, matcher: matcher?.trim() ?? '' };
  if (event === 'PreToolUse') return { key: `${runsAlongside ? 'preAsync' : 'pre'}.${hookTarget(matcher)}`, values };
  if (event === 'PostToolUse') return { key: `post.${hookTarget(matcher)}`, values };
  if (event === 'Stop') return { key: 'stop', values };
  if (event === 'SubagentStop') return { key: 'subagentStop', values };
  return { key: 'other', values };
}
