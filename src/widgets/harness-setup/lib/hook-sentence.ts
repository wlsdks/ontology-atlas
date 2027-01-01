/**
 * A hook detail's first sentence: when the hook runs and what its answer does, from its event and
 * matcher alone. Read against each tool's hooks reference: Claude Code
 * (code.claude.com/docs/en/hooks: PreToolUse can block the call, PostToolUse shows its output to
 * Claude after the tool ran, PermissionRequest can answer for the person, SessionStart and
 * UserPromptSubmit add what they print to the context, PreCompact runs before a summary, Stop when
 * Claude finishes responding, SubagentStop when a subagent finishes) and Codex (developers.openai.com/codex/hooks: the same four events; shell commands and
 * its unified exec tool `exec_command` match as `Bash`, `apply_patch` as `Edit` or `Write`). Pure.
 */

/** What a tool event's matcher names, in the words the sentence uses. */
export type HookTarget = 'bash' | 'edit' | 'bashEdit' | 'any' | 'named';

/** Events whose sentence does not depend on a tool, with the message each one uses. */
const HOOK_MOMENTS = {
  SessionStart: 'sessionStart',
  UserPromptSubmit: 'promptSubmit',
  PermissionRequest: 'permissionRequest',
  PreCompact: 'preCompact',
  Stop: 'stop',
  SubagentStop: 'subagentStop',
} as const;
type HookMoment = (typeof HOOK_MOMENTS)[keyof typeof HOOK_MOMENTS];

/** The message under `scopes.when` and the values it takes. */
export interface HookSentence {
  key: `${'pre' | 'preAsync' | 'post'}.${HookTarget}` | HookMoment | 'other';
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
  const shell = names.filter((name) => SHELL_TOOLS.has(name)).length;
  const file = names.filter((name) => FILE_TOOLS.has(name)).length;
  if (shell + file < names.length) return 'named';
  if (file === 0) return 'bash';
  return shell === 0 ? 'edit' : 'bashEdit';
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

/** A matcher's alternatives as the list of tools a sentence names (`Bash, Read`), not the pattern. */
function toolList(matcher: string | null): string {
  return (matcher ?? '').split('|').map((name) => name.trim()).filter(Boolean).join(', ');
}

/** `runsAlongside`: an `async` hook, which runs beside the tool call and so cannot refuse it. */
export function hookSentence(event: string, matcher: string | null, runsAlongside = false): HookSentence {
  const values = { event, matcher: toolList(matcher) };
  if (event === 'PreToolUse') return { key: `${runsAlongside ? 'preAsync' : 'pre'}.${hookTarget(matcher)}`, values };
  if (event === 'PostToolUse') return { key: `post.${hookTarget(matcher)}`, values };
  const moment = Object.hasOwn(HOOK_MOMENTS, event) ? HOOK_MOMENTS[event as keyof typeof HOOK_MOMENTS] : null;
  return { key: moment ?? 'other', values };
}

export type MomentWords = (key: string, values?: Record<string, string>) => string;

/**
 * When the events of a hook fire, for a hook whose matcher was not read: it says "before a tool runs"
 * and never which tool.
 */
export function eventMoments(events: string, say: MomentWords): string {
  return events
    .split(' · ')
    .map((event) => {
      if (event === 'PreToolUse') return say('scopes.whenShort.pre.unread');
      if (event === 'PostToolUse') return say('scopes.whenShort.post.unread');
      const { key, values } = hookSentence(event, null);
      return say(`scopes.whenShort.${key}`, values);
    })
    .join(' · ');
}
