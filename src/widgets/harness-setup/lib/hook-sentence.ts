/**
 * A hook detail's first sentence: when the hook runs and what its answer does, from its event and
 * matcher alone. Read against each tool's hooks reference: Claude Code
 * (code.claude.com/docs/en/hooks: PreToolUse can block the call, PostToolUse shows its output to
 * Claude after the tool ran, Stop when Claude finishes responding, SubagentStop when a subagent
 * finishes) and Codex (developers.openai.com/codex/hooks: the same four events; shell commands
 * match as `Bash`, `apply_patch` as `Edit` or `Write`). Pure.
 */

/** What a tool event's matcher names, in the words the sentence uses. */
export type HookTarget = 'bash' | 'edit' | 'any' | 'named';

/** The message under `scopes.when` and the values it takes. */
export interface HookSentence {
  key: 'pre.bash' | 'pre.edit' | 'pre.any' | 'pre.named' | 'post.bash' | 'post.edit' | 'post.any' | 'post.named' | 'stop' | 'subagentStop' | 'other';
  values: { event: string; matcher: string };
}

/** Tools that write files: Claude Code's editing tools, and Codex's `apply_patch`, which also matches as Edit or Write. */
const FILE_TOOLS: ReadonlySet<string> = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'apply_patch']);

export function hookTarget(matcher: string | null): HookTarget {
  const trimmed = matcher?.trim() ?? '';
  if (trimmed === '' || trimmed === '*') return 'any';
  if (trimmed === 'Bash') return 'bash';
  const names = trimmed.split('|').map((name) => name.trim());
  return names.every((name) => FILE_TOOLS.has(name)) ? 'edit' : 'named';
}

export function hookSentence(event: string, matcher: string | null): HookSentence {
  const values = { event, matcher: matcher?.trim() ?? '' };
  if (event === 'PreToolUse') return { key: `pre.${hookTarget(matcher)}`, values };
  if (event === 'PostToolUse') return { key: `post.${hookTarget(matcher)}`, values };
  if (event === 'Stop') return { key: 'stop', values };
  if (event === 'SubagentStop') return { key: 'subagentStop', values };
  return { key: 'other', values };
}
