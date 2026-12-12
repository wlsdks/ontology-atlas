import type { SetupItem } from '../model/harness-setup';

/**
 * A file detail's first sentence: when its tools read it, from the file's kind and its always or
 * by-path mark alone. Read against the sources the detail cites: Claude Code reads CLAUDE.md and
 * every rule without `paths:` at session start, and a rule with `paths:` when it works on a
 * matching file; Claude Code and Codex load a skill's name and description up front and its
 * `SKILL.md` only when the skill is used; a subagent's file is that subagent's own prompt. A nested
 * `AGENTS.md`, Cursor's rules, a skill's supporting file and every other kind read differently per
 * tool, so they get no sentence rather than a guess. Pure.
 */

export type ReadWhen = 'session' | 'path' | 'skill' | 'subagent';

/** Root instruction files every tool that reads them takes in at session start. */
const SESSION_FILES: ReadonlySet<string> = new Set(['claude-md', 'agents-md', 'gemini-md', 'copilot-instructions']);

const SKILLS: ReadonlySet<string> = new Set(['claude-skills', 'agents-skills']);

const SUBAGENTS: ReadonlySet<string> = new Set(['claude-agents', 'agents-agents']);

export function readWhen(item: Pick<SetupItem, 'ruleId' | 'loading' | 'path'>): ReadWhen | null {
  const { ruleId } = item;
  if (ruleId === null) return null;
  if (SESSION_FILES.has(ruleId)) return 'session';
  if (ruleId === 'claude-rules') return item.loading === 'path' ? 'path' : item.loading === 'always' ? 'session' : null;
  if (SKILLS.has(ruleId)) return item.path.endsWith('/SKILL.md') ? 'skill' : null;
  if (SUBAGENTS.has(ruleId)) return 'subagent';
  return null;
}
