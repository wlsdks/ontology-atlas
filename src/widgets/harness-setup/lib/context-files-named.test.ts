import { describe, expect, it } from 'vitest';

import type { SetupArea } from '../ui/HarnessItemList';

import { contextFilesNamed } from './context-files-named';

const item = (key: string, path: string) => ({ key, path }) as unknown as SetupArea['categories'][number]['items'][number];

const context = {
  id: 'context',
  total: 4,
  problems: 0,
  firstProblem: null,
  categories: [
    { key: 'subagents', id: 'subagents', bytes: 0, problems: 0, items: [item('.claude/agents/code-reviewer.md', '.claude/agents/code-reviewer.md'), item('.codex/agents/code-reviewer.toml', '.codex/agents/code-reviewer.toml')] },
    { key: 'skills', id: 'skills', bytes: 0, problems: 0, items: [item('skill:.claude/skills/리뷰', '.claude/skills/리뷰/SKILL.md')] },
  ],
  aside: [{ key: 'rules', id: 'rules', bytes: 0, problems: 0, items: [item('.claude/agents/code-reviewer.md', '.claude/agents/code-reviewer.md')] }],
} as unknown as SetupArea;

describe('a tested name in Context', () => {
  it('links every file of that exact name once, for each tool', () => {
    expect(contextFilesNamed(context, 'code-reviewer').map((file) => file.path)).toEqual([
      '.claude/agents/code-reviewer.md',
      '.codex/agents/code-reviewer.toml',
    ]);
    expect(contextFilesNamed(context, 'code-reviewer.md').map((file) => file.path)).toEqual(['.claude/agents/code-reviewer.md']);
  });

  it('matches a decomposed Hangul name to its file, and nothing near it', () => {
    expect(contextFilesNamed(context, '리뷰'.normalize('NFD')).map((file) => file.key)).toEqual(['skill:.claude/skills/리뷰']);
    expect(contextFilesNamed(context, 'code')).toEqual([]);
    expect(contextFilesNamed(context, 'SKILL')).toEqual([]);
    expect(contextFilesNamed(undefined, 'code-reviewer')).toEqual([]);
  });
});
