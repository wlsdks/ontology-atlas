import { describe, expect, it } from 'vitest';

import { readWhen } from './read-when';

const item = (ruleId: string | null, path: string, loading?: 'always' | 'path') => ({ ruleId, path, loading });

describe('readWhen', () => {
  it('reads root instruction files and always rules at every session start', () => {
    expect(readWhen(item('claude-md', 'CLAUDE.md'))).toBe('session');
    expect(readWhen(item('agents-md', 'AGENTS.md'))).toBe('session');
    expect(readWhen(item('claude-rules', '.claude/rules/git.md', 'always'))).toBe('session');
  });

  it('reads a path-scoped rule when the agent works on its paths', () => {
    expect(readWhen(item('claude-rules', '.claude/rules/design.md', 'path'))).toBe('path');
  });

  it('reads a skill in full only when it is used, from its SKILL.md', () => {
    expect(readWhen(item('claude-skills', '.claude/skills/review/SKILL.md'))).toBe('skill');
    expect(readWhen(item('agents-skills', '.agents/skills/review/SKILL.md'))).toBe('skill');
    expect(readWhen(item('claude-skills', '.claude/skills/review/references/notes.md'))).toBeNull();
  });

  it('has a subagent read its own definition when it is called', () => {
    expect(readWhen(item('claude-agents', '.claude/agents/reviewer.md'))).toBe('subagent');
    expect(readWhen(item('agents-agents', '.agents/agents/reviewer.toml'))).toBe('subagent');
  });

  it('says nothing where tools differ or the kind is not read as instructions', () => {
    expect(readWhen(item('nested-agents-md', 'src/AGENTS.md'))).toBeNull();
    expect(readWhen(item('claude-rules', '.claude/rules/x.md'))).toBeNull();
    expect(readWhen(item('cursor-rules', '.cursor/rules/a.mdc'))).toBeNull();
    expect(readWhen(item('mcp-json', '.mcp.json'))).toBeNull();
    expect(readWhen(item(null, 'package.json#lint'))).toBeNull();
  });
});
