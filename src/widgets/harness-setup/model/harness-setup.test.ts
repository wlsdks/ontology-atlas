import { beforeAll, describe, expect, it } from 'vitest';

import type { HarnessReport } from '@/entities/agent-files';

import { reportOf } from '../../../../tests/helpers/agent-file-scan-program';

import { buildHarnessSetup, groupTally, type SetupGroupId, type SetupSectionId } from './harness-setup';


const REPO: Record<string, string> = {
  'package.json': JSON.stringify({ scripts: { dev: 'next dev', lint: 'eslint', 'test:cart': 'vitest run src/cart' } }),
  'CLAUDE.md': '@AGENTS.md\n',
  'AGENTS.md': `# Repo\n${'x'.repeat(33 * 1024)}\n`,
  'src/AGENTS.md': '# src\n',
  '.claude/rules/always.md': '# Always\n',
  '.claude/rules/scoped.md': ['---', 'paths:', '  - "src/**"', '---', '# Scoped', ''].join('\n'),
  '.claude/rules/inline.md': ['---', 'paths: src/**', '---', '# Inline', ''].join('\n'),
  '.claude/skills/review/SKILL.md': '# review\n',
  '.claude/skills/review/workflow.md': '# steps\n',
  '.agents/skills/review/SKILL.md': '# review\n\nCodex copy.\n',
  '.claude/agents/scout.md': '# scout\n',
  '.mcp.json': '{"mcpServers":{}}',
  '.cursorignore': 'secrets/**\n',
  '.aiexclude': 'secrets/**\n',
  '.claude/hooks/guard.sh': '#!/bin/sh\n',
  '.claude/hooks/format.sh': '#!/bin/sh\n',
  '.claude/hooks/census.sh': '#!/bin/sh\n',
  '.claude/settings.json': JSON.stringify({
    permissions: { deny: ['Read(./.env*)'], ask: ['Bash(git push:*)'] },
    hooks: {
      PreToolUse: [{ hooks: [{ command: '.claude/hooks/guard.sh' }, { command: '.claude/hooks/gone.sh' }] }],
      PostToolUse: [
        { hooks: [{ command: '.claude/hooks/format.sh' }, { command: 'npx prettier --write .' }, { command: '.claude/hooks/gone.sh' }] },
      ],
      SessionStart: [{ hooks: [{ command: '.claude/hooks/census.sh' }] }],
    },
  }),
  '.codex/hooks.json': JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ command: 'bash .claude/hooks/guard.sh' }] }] } }),
  '.claude/hooks/helper.sh': '#!/bin/sh\n',
  '.codex/config.toml': 'model = "o4"\n',
  '.githooks/pre-commit': '#!/bin/sh\npnpm lint\n',
  '.githooks/lane.mjs': 'export const lane = 1;\n',
  '.github/workflows/ci.yml': 'on: push\njobs:\n  test: {}\n',
};

let report: HarnessReport;
beforeAll(async () => {
  report = await reportOf(REPO);
});

function labelsIn(section: SetupSectionId, group: SetupGroupId, filter: Parameters<typeof buildHarnessSetup>[1] = null) {
  const shown = buildHarnessSetup(report, filter).sections.find((entry) => entry.id === section);
  const found = [...(shown?.groups ?? []), ...(shown?.aside ?? [])].find((entry) => entry.id === group);
  return found?.items.map((item) => item.label) ?? [];
}

describe('buildHarnessSetup', () => {
  it.each<[SetupSectionId, SetupGroupId, string[]]>([
    ['context', 'instructions', ['AGENTS.md', 'CLAUDE.md', 'src/AGENTS.md']],
    ['context', 'rules', ['.claude/rules/always.md', '.claude/rules/inline.md', '.claude/rules/scoped.md']],
    ['context', 'skills', ['.agents/skills/review', '.claude/skills/review']],
    ['context', 'subagents', ['.claude/agents/scout.md']],
    ['context', 'mcp', ['.mcp.json']],
    ['context', 'configs', ['.codex/config.toml', '.codex/hooks.json']],
    ['context', 'ignore', ['.aiexclude', '.cursorignore']],
    ['context', 'contextHooks', ['.claude/hooks/census.sh']],
    ['guardrails', 'permissions', ['.claude/settings.json']],
    ['guardrails', 'blockingHooks', ['.claude/hooks/gone.sh', '.claude/hooks/guard.sh', '.claude/hooks/guard.sh']],
    ['verification', 'hooks', ['.claude/hooks/format.sh', '.claude/hooks/gone.sh', 'npx prettier --write .']],
    ['verification', 'scripts', ['lint', 'test:cart']],
    ['verification', 'gitHooks', ['pre-commit']],
    ['verification', 'unwiredHooks', ['.claude/hooks/helper.sh']],
    ['verification', 'workflows', ['ci.yml']],
  ])('files %s / %s from the scan', (section, group, labels) => {
    expect(labelsIn(section, group).sort()).toEqual(labels);
  });

  it('marks which rules load every session and counts deny and ask rules', () => {
    const setup = buildHarnessSetup(report);
    expect(setup.items.get('file:.claude/rules/always.md')?.loading).toBe('always');
    expect(setup.items.get('file:.claude/rules/scoped.md')?.loading).toBe('path');
    expect(setup.items.get('file:.claude/rules/inline.md')?.loading).toBe('path');
    expect(setup.items.get('permissions:.claude/settings.json')?.permissionCounts).toEqual({ allow: 0, ask: 1, deny: 1 });
  });

  it('reads a rule as By path from its paths: alone, even when no listed path is on disk', async () => {
    const rules = await reportOf({
      'CLAUDE.md': '# Repo\n',
      '.claude/rules/everywhere.md': '# Everywhere\n',
      '.claude/rules/elsewhere.md': ['---', 'paths:', '  - "gone/**"', '  - "**/*.tsx"', '---', '# Elsewhere', ''].join('\n'),
    });
    const setup = buildHarnessSetup(rules);
    expect(setup.items.get('file:.claude/rules/everywhere.md')?.loading).toBe('always');
    expect(setup.items.get('file:.claude/rules/elsewhere.md')).toMatchObject({
      loading: 'path',
      declaration: 'paths: gone/** · **/*.tsx',
    });
  });

  it('counts the AGENTS.md that CLAUDE.md imports in what Claude Code reads at session start', () => {
    const size = (path: string) => new TextEncoder().encode(REPO[path]).length;
    const setup = buildHarnessSetup(report, 'claude-code');
    expect(setup.claudeSessionBytes).toBe(size('CLAUDE.md') + size('.claude/rules/always.md') + size('AGENTS.md'));
    expect(labelsIn('context', 'instructions', 'claude-code').sort()).toEqual(['AGENTS.md', 'CLAUDE.md']);
    expect(setup.items.get('file:AGENTS.md')?.claudeReadsAs).toBe('import');
    expect(setup.items.get('file:src/AGENTS.md')?.claudeReadsAs).toBeUndefined();
  });

  it('counts the root AGENTS.md for Claude Code where no CLAUDE.md stands, and lists a nested one it reads later', async () => {
    const files = { 'AGENTS.md': '# Shared rules\n', 'src/AGENTS.md': '# Source rules\n' };
    const setup = buildHarnessSetup(await reportOf(files), 'claude-code');
    expect(setup.claudeSessionBytes).toBe(files['AGENTS.md'].length);
    expect(setup.items.get('file:AGENTS.md')).toMatchObject({ claudeReadsAs: 'no-claude-md', tools: expect.arrayContaining(['claude-code', 'codex']) });
    expect(setup.items.get('file:src/AGENTS.md')?.claudeReadsAs).toBe('no-claude-md');
    expect(['AGENTS.md', 'src/AGENTS.md'].map((path) => setup.items.get(`file:${path}`)?.readAtStart)).toEqual([true, false]);
  });

  it('keeps AGENTS.md out of Claude Code where a CLAUDE.md does not import it', async () => {
    const files = { 'CLAUDE.md': '# Only this\n', 'AGENTS.md': '# Shared rules\n' };
    const setup = buildHarnessSetup(await reportOf(files), 'claude-code');
    expect(setup.claudeSessionBytes).toBe(files['CLAUDE.md'].length);
    expect(setup.items.has('file:AGENTS.md')).toBe(false);
  });

  it('reads a skill’s description from its SKILL.md frontmatter', async () => {
    const skill = '---\nname: review\ndescription: Review a pull request before it lands.\n---\n# review\n';
    const setup = buildHarnessSetup(await reportOf({ '.claude/skills/review/SKILL.md': skill, '.claude/skills/review/run.sh': 'echo\n' }));
    expect(setup.items.get('skill:.claude/skills/review')?.description).toBe('Review a pull request before it lands.');
  });

  it('lists only what a person must fix, one row per missing script however many events name it', () => {
    const setup = buildHarnessSetup(report);
    expect(setup.problems.map((problem) => problem.kind).sort()).toEqual(['codex-cap', 'hook-missing']);
    for (const problem of setup.problems) expect(setup.items.has(problem.itemKey)).toBe(true);
  });

  it('shows a command that runs no script as written, with no status to judge', () => {
    const command = buildHarnessSetup(report)
      .sections.flatMap((section) => section.groups.flatMap((group) => group.items))
      .find((item) => item.label === 'npx prettier --write .');
    expect(command?.hookStatus).toBe('unresolved');
    expect(buildHarnessSetup(report).problems.some((problem) => problem.itemKey === command?.key)).toBe(false);
  });

  it('names the twin a differing copy differs from, and gives a copy with no twin no such fact', () => {
    const setup = buildHarnessSetup(report);
    expect(setup.items.get('skill:.claude/skills/review')?.differsFrom).toBe('codex');
    expect(setup.items.get('skill:.agents/skills/review')?.differsFrom).toBe('claude-code');
    expect(setup.items.get('file:.claude/agents/scout.md')?.differsFrom).toBeUndefined();
  });

  it('sizes a skill by its SKILL.md and names the whole folder apart, keeping each file selectable', () => {
    const skill = buildHarnessSetup(report).items.get('skill:.claude/skills/review');
    expect(skill?.bytes).toBe(REPO['.claude/skills/review/SKILL.md']!.length);
    expect(skill?.folderBytes).toBe(REPO['.claude/skills/review/SKILL.md']!.length + REPO['.claude/skills/review/workflow.md']!.length);
    expect(skill?.files?.map((file) => file.key)).toEqual([
      'file:.claude/skills/review/SKILL.md',
      'file:.claude/skills/review/workflow.md',
    ]);
    expect(buildHarnessSetup(report).items.has('file:.claude/skills/review/workflow.md')).toBe(true);
  });

  it('holds only what the filter shows, so a hidden selection has nothing to open', () => {
    expect(buildHarnessSetup(report).items.has('file:CLAUDE.md')).toBe(true);
    expect(buildHarnessSetup(report, 'codex').items.has('file:CLAUDE.md')).toBe(false);
  });

  it('narrows every list to one tool while keeping checks no tool claims', () => {
    const setup = buildHarnessSetup(report, 'codex');
    expect(setup.tools).toEqual(expect.arrayContaining(['claude-code', 'codex']));
    expect(labelsIn('context', 'instructions', 'codex').sort()).toEqual(['AGENTS.md', 'src/AGENTS.md']);
    expect(labelsIn('context', 'rules', 'codex')).toEqual([]);
    expect(labelsIn('guardrails', 'blockingHooks', 'codex')).toEqual(['.claude/hooks/guard.sh']);
    expect(labelsIn('verification', 'scripts', 'codex').sort()).toEqual(['lint', 'test:cart']);
    expect(labelsIn('context', 'ignore', 'codex')).toEqual([]);
    expect(setup.problems.map((problem) => problem.kind)).toEqual(['codex-cap']);
    expect(setup.claudeSessionBytes).toBeNull();
  });
});

describe('buildHarnessSetup — hooks are sorted by the step their event runs in', () => {
  async function setupOf(settings: unknown, extra: Record<string, string> = {}) {
    const files = { '.claude/settings.json': JSON.stringify(settings), '.claude/hooks/h.sh': '#!/bin/sh\n', ...extra };
    return buildHarnessSetup(await reportOf(files));
  }

  function groupsOf(setup: ReturnType<typeof buildHarnessSetup>) {
    return setup.sections.flatMap((section) =>
      [...section.groups, ...section.aside].map((group) => ({ section: section.id, group })),
    );
  }

  function placeOf(setup: ReturnType<typeof buildHarnessSetup>, label: string): string[] {
    return groupsOf(setup)
      .filter(({ group }) => group.items.some((item) => item.label === label))
      .map(({ section, group }) => `${section}/${group.id}`);
  }

  it.each([
    ['UserPromptSubmit', 'context/contextHooks'],
    ['SessionStart', 'context/contextHooks'],
    ['PreToolUse', 'guardrails/blockingHooks'],
    ['PermissionRequest', 'guardrails/blockingHooks'],
    ['PreCompact', 'guardrails/blockingHooks'],
    ['PostToolUse', 'verification/hooks'],
    ['Stop', 'verification/hooks'],
    ['SubagentStop', 'verification/hooks'],
    ['Notification', 'verification/otherHooks'],
  ])('files a %s hook under %s', async (event, place) => {
    const setup = await setupOf({ hooks: { [event]: [{ hooks: [{ command: '.claude/hooks/h.sh' }] }] } });
    expect(placeOf(setup, '.claude/hooks/h.sh')).toEqual([place]);
  });

  it('keeps an unknown event out of what Verification counts as checks', async () => {
    const setup = await setupOf({ hooks: { Notification: [{ hooks: [{ command: '.claude/hooks/h.sh' }] }] } });
    const verification = setup.sections.find((section) => section.id === 'verification');
    expect(verification?.aside.map((group) => group.items.length)).toEqual([1]);
    expect(verification?.total).toBe(0);
  });

  it('files a hook behind a matcher by its event alone', async () => {
    const setup = await setupOf({
      hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ command: '.claude/hooks/h.sh' }] }] },
    });
    expect(placeOf(setup, '.claude/hooks/h.sh')).toEqual(['guardrails/blockingHooks']);
  });

  it('gives a script named on two events a row per event and one problem when it is missing', async () => {
    const setup = await setupOf({
      hooks: {
        PreToolUse: [{ hooks: [{ command: '.claude/hooks/gone.sh' }] }],
        Stop: [{ hooks: [{ command: '.claude/hooks/gone.sh' }] }],
      },
    });
    expect(placeOf(setup, '.claude/hooks/gone.sh')).toEqual(['guardrails/blockingHooks', 'verification/hooks']);
    expect(setup.problems.map((problem) => problem.kind)).toEqual(['hook-missing']);
  });

  it('draws no event group for a config that names no hooks, and lists its script as unwired', async () => {
    const setup = await setupOf({ hooks: {} });
    const hookGroups = groupsOf(setup).filter(({ group }) => /hooks$/i.test(group.id) && group.id !== 'gitHooks');
    expect(hookGroups.map(({ group }) => group.id)).toEqual(['unwiredHooks']);
    expect(setup.items.get('file:.claude/hooks/h.sh')?.unwired).toBe(true);
  });

  it('marks every Codex hook as needing approval in Codex and counts each missing script once', async () => {
    const setup = await setupOf({}, {
      '.codex/hooks.json': JSON.stringify({ hooks: { PreToolUse: [
        { matcher: 'Bash', hooks: [{ type: 'command', command: 'bash .codex/hooks/block-unsafe-git.sh' }] },
        { matcher: 'Bash', hooks: [{ type: 'command', command: 'bash .codex/hooks/block-npm-publish.sh' }] },
      ] } }),
    });
    const codexRows = groupsOf(setup).flatMap(({ group }) => group.items).filter((item) => item.namedBy === '.codex/hooks.json');
    expect(codexRows.map((item) => item.label).sort()).toEqual(['.codex/hooks/block-npm-publish.sh', '.codex/hooks/block-unsafe-git.sh']);
    expect(codexRows.every((item) => item.approvalGate === true)).toBe(true);
    expect(setup.problems.map((problem) => problem.kind)).toEqual(['hook-missing', 'hook-missing']);
  });

  it('counts a settings file with only allow rules as allow rules, with no deny or ask', async () => {
    const setup = await setupOf({ permissions: { allow: ['Bash(pnpm test:*)', 'Read(./src/**)'] } });
    expect(setup.items.get('permissions:.claude/settings.json')?.permissionCounts).toEqual({ allow: 2, ask: 0, deny: 0 });
  });

  it('counts permission rules one by one, as the legend under them names them', async () => {
    const setup = await setupOf({
      permissions: { allow: ['Bash(pnpm test:*)'], deny: ['Bash(rm -rf:*)', 'Read(.env*)'] },
      hooks: { PreToolUse: [{ hooks: [{ command: '.claude/hooks/h.sh' }] }] },
    });
    const guardrails = setup.sections.find((section) => section.id === 'guardrails');
    const permissions = guardrails?.groups.find((group) => group.id === 'permissions');
    expect(permissions && groupTally(permissions.items)).toBe(3);
    expect(guardrails?.total).toBe(4);
  });
});
