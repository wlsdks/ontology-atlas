/**
 * How the screens read a hook. The scan states each hook's script and status in Rust
 * (`agent-file-scan`, `hooks.rs`); `wired` only means the configured script exists, so it is
 * never drawn as a pass. `hookScriptPath` finds a hook's line in the config the detail shows.
 */

/** The step of the agent's loop a hook event runs in; `other` for an event this table does not name. */
export type HookEventStep = 'context' | 'guardrails' | 'verification' | 'other';

/**
 * Context adds to what the agent reads, guardrails run before an action can happen, verification
 * runs after it. Event names as Claude Code and Codex write them; matching is exact.
 */
const HOOK_EVENT_STEPS: Readonly<Record<string, Exclude<HookEventStep, 'other'>>> = Object.freeze({
  UserPromptSubmit: 'context',
  SessionStart: 'context',
  PreToolUse: 'guardrails',
  PermissionRequest: 'guardrails',
  PreCompact: 'guardrails',
  PostToolUse: 'verification',
  Stop: 'verification',
  SubagentStop: 'verification',
});

export function hookEventStep(event: string): HookEventStep {
  return Object.hasOwn(HOOK_EVENT_STEPS, event) ? HOOK_EVENT_STEPS[event]! : 'other';
}

/**
 * Whether a hook command answers 2 once its script is gone, which an agent takes as a refusal: Python
 * ends so when it cannot open a file, where `bash`, `node` and the shell itself end with 127 or 1.
 */
export function refusesWithoutScript(command: string): boolean {
  const program = command.trim().split(/\s+/)[0]?.split('/').pop() ?? '';
  return program === 'python' || program === 'python3' || /\bexit\s+2\b/.test(command);
}

const SCRIPT_RUNNERS = new Set(['bash', 'sh', 'zsh', 'node', 'python', 'python3', 'bun', 'deno', 'tsx']);

const SCRIPT_FILE = /\.(?:sh|mjs|cjs|js|py)$/;

/** The project-directory prefixes Claude Code documents, quoted or not, with or without a default. */
const PROJECT_DIR_PREFIX = /^\$(?:\{CLAUDE_PROJECT_DIR(?::-\.)?\}|CLAUDE_PROJECT_DIR)\//;

/**
 * The script a hook command runs: its first word, or a runner's first non-flag argument. A later
 * argument (`npx prettier --write src/index.js`) is never taken for the script; `null` when the
 * command runs no script file this scan can test on disk.
 */
export function hookScriptPath(command: string): string | null {
  const words = command.trim().split(/\s+/).map((word) => word.replace(/["']/g, ''));
  const program = words[0] ?? '';
  const script = SCRIPT_RUNNERS.has(program.split('/').pop() ?? '')
    ? (words.slice(1).find((word) => !word.startsWith('-')) ?? '')
    : program;
  if (!SCRIPT_FILE.test(script)) return null;
  const raw = script.replace(PROJECT_DIR_PREFIX, '').replace(/^\.\//, '');
  // An unexpanded variable cannot be tested against the filesystem, and a path spelled as Windows spells one
  // (a drive, a backslash, `%VARIABLE%`) is no name below the repository.
  if (/[$\\]|%.*%|^[A-Za-z]:/.test(raw) || raw.length === 0) return null;
  return raw.startsWith('/') || raw.startsWith('~') || raw.split('/').includes('..') ? null : raw;
}
