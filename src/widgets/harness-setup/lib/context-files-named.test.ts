import { describe, expect, it } from 'vitest';

import type { SetupArea } from '../ui/HarnessItemList';

import { contextFilesNamed, subjectsNamingFile } from './context-files-named';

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

describe('the records that tested a Context file', () => {
  const reviewer = { key: '.claude/agents/code-reviewer.md', path: '.claude/agents/code-reviewer.md' };
  const records = [
    { subjects: ['code-reviewer', 'lead'] },
    { subjects: ['code-reviewer', 'code-reviewer'] },
    { subjects: ['code-reviewer.md', 'agent teams'] },
    { subjects: ['리뷰'.normalize('NFD')] },
  ];

  it('counts each record naming the file once, per spelling, keeping the record\'s spelling', () => {
    expect(subjectsNamingFile(reviewer, records)).toEqual([
      { subject: 'code-reviewer', count: 2 },
      { subject: 'code-reviewer.md', count: 1 },
    ]);
    expect(subjectsNamingFile({ key: 'skill:.claude/skills/리뷰', path: '.claude/skills/리뷰/SKILL.md' }, records)).toEqual([
      { subject: '리뷰'.normalize('NFD'), count: 1 },
    ]);
  });

  it('matches whole names only, so a role or a theme names no file', () => {
    const lead = { key: '.claude/agents/lead-engineer.md', path: '.claude/agents/lead-engineer.md' };
    const teams = { key: 'docs/engineering/agent-team.md', path: 'docs/engineering/agent-team.md' };
    expect(subjectsNamingFile(lead, records)).toEqual([]);
    expect(subjectsNamingFile(teams, records)).toEqual([]);
    expect(subjectsNamingFile({ key: 'skill:.claude/skills/review', path: '.claude/skills/review/SKILL.md' }, [{ subjects: ['SKILL'] }])).toEqual([]);
    expect(subjectsNamingFile(reviewer, [])).toEqual([]);
  });
});
