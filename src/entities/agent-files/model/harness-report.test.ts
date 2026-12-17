import { describe, expect, it } from 'vitest';

import { scanOf } from '../../../../tests/helpers/agent-file-scan-program';

import { harnessReportOf } from './harness-report';

/**
 * The report the Harness tab draws, built from the app's own scan (`site-data serve` runs the Rust
 * the app runs). A repository with the shapes that have miscounted before: dot folders, a nested
 * and a deep AGENTS.md, repeated hook scripts, a missing hook.
 */
async function reportOf(files: Record<string, string>, refused: Record<string, string> = {}) {
  return harnessReportOf((await scanOf(files, { refused })).scan);
}

const REPO = {
  'package.json': JSON.stringify({
    scripts: {
      dev: 'next dev',
      lint: 'eslint',
      'test:run': 'vitest run',
      'test:contracts': 'vitest run tests/contract',
      typecheck: 'tsc --noEmit',
      'agents:check': 'node .agents/check-instructions.mjs',
      build: 'next build',
    },
  }),
  'AGENTS.md': '# root guide\n',
  'CLAUDE.md': '# claude wrapper\n',
  'src/AGENTS.md': '# nested one level\n',
  'templates/starter-vault/en/AGENTS.md': '# starter vault data, three levels deep\n',
  '.claude/rules/forbidden.md': '# forbidden\n',
  '.claude/rules/git.md': '# git\n',
  '.claude/skills/po-pass/SKILL.md': 'same bytes\n',
  '.agents/skills/po-pass/SKILL.md': 'same bytes\n',
  '.claude/agents/chief.md': 'claude copy\n',
  '.agents/agents/chief.md': 'DIFFERENT copy\n',
  '.claude/hooks/guard.sh': '#!/bin/sh\n',
  '.codex/hooks/guard.sh': '#!/bin/sh\n',
  '.githooks/pre-commit': '#!/bin/sh\n',
  '.githooks/commit-msg': '#!/bin/sh\n',
  '.claude/settings.json': JSON.stringify({
    hooks: {
      PreToolUse: [
        {
          matcher: 'Bash',
          hooks: [{ type: 'command', command: '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/guard.sh"' }],
        },
      ],
      Stop: [
        {
          hooks: [{ type: 'command', command: '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/gone.sh"' }],
        },
      ],
    },
  }),
  '.codex/hooks.json': JSON.stringify({
    hooks: {
      PreToolUse: [
        { matcher: 'Bash', hooks: [{ type: 'command', command: 'bash .codex/hooks/guard.sh' }] },
        { matcher: 'exec_command', hooks: [{ type: 'command', command: 'bash .codex/hooks/guard.sh' }] },
      ],
    },
  }),
};

describe('the harness report — which tool reads which file', () => {
  it('resolves the tools for each guide through the repository’s one classifier', async () => {
    const report = await reportOf(REPO);
    const tools = (path: string) =>
      report.analysis.records.find((record) => record.path === path)?.tools ?? [];
    expect(tools('CLAUDE.md')).toEqual(['claude-code']);
    expect(tools('AGENTS.md')).toContain('codex');
    expect(tools('AGENTS.md')).not.toContain('claude-code');
    expect(tools('.claude/rules/git.md')).toEqual(['claude-code']);
    expect(tools('.agents/skills/po-pass/SKILL.md')).toEqual(['codex']);
  });

  it('reads dot directories, and a nested AGENTS.md one level down but not three', async () => {
    const report = await reportOf(REPO);
    const paths = report.analysis.records.map((record) => record.path);
    expect(paths).toEqual(
      expect.arrayContaining(['.claude/rules/forbidden.md', '.agents/agents/chief.md', '.codex/hooks.json', 'src/AGENTS.md']),
    );
    expect(paths).not.toContain('templates/starter-vault/en/AGENTS.md');
  });
});

describe('the harness report — a file the app reads past', () => {
  it('lists the skipped path with its reason and counts every other file', async () => {
    const report = await reportOf(REPO, {
      'src/AGENTS.md': 'harness-path-not-allowed',
      '.claude/settings.json': 'harness-file-too-large',
    });
    expect(report.skipped).toEqual([
      { path: '.claude/settings.json', reason: 'too-large' },
      { path: 'src/AGENTS.md', reason: 'not-allowed' },
    ]);
    const paths = report.analysis.records.map((record) => record.path);
    expect(paths).toEqual(expect.arrayContaining(['AGENTS.md', 'CLAUDE.md', '.claude/rules/git.md']));
    expect(paths).not.toContain('src/AGENTS.md');
  });
});

describe('the harness report — the size cap', () => {
  it('measures the merged root + worst nested document, which is what Codex truncates', async () => {
    const report = await reportOf({ ...REPO, 'AGENTS.md': 'x'.repeat(20_000), 'src/AGENTS.md': 'y'.repeat(15_000) });
    const cap = report.analysis.checks.codexSizeCap;
    // Each file alone is under 32 KiB; merged they are not.
    expect(cap.agentsMdBytes).toBe(20_000);
    expect(cap.worstCaseBytes).toBe(35_000);
    expect(cap.capBytes).toBe(32 * 1024);
    expect(cap.status).toBe('drift');
  });

  it('counts a config file at its size on disk, not the part the app hands over', async () => {
    const report = await reportOf(REPO);
    const settings = report.analysis.records.find((record) => record.path === '.claude/settings.json');
    expect(settings?.bytes).toBe(new TextEncoder().encode(REPO['.claude/settings.json']).length);
  });
});

describe('the harness report — declared mirror pairs', () => {
  it('reports a byte difference only inside a pair the repository itself declares', async () => {
    const report = await reportOf(REPO);
    expect(report.analysis.checks.skillCopy.divergedFiles).toBe(0);
    expect(report.analysis.checks.agentCopy.divergedFiles).toBe(1);
  });

  it('does not call the adapted Claude/Codex hook scripts a mirror pair', async () => {
    const report = await reportOf({ ...REPO, '.codex/hooks/guard.sh': '#!/bin/sh\n# adapted for apply_patch\n' });
    expect(report.analysis.checks.agentCopy.divergedFiles).toBe(1);
    expect(report.analysis.checks.skillCopy.divergedFiles).toBe(0);
  });
});

describe('the harness report — the texts the Checks path is drawn from', () => {
  it('carries each Git hook, workflow and check script as written, by name', async () => {
    const report = await reportOf({
      ...REPO,
      '.githooks/pre-push': '#!/bin/sh\npnpm exec tsc -b\n',
      '.github/workflows/checks.yml': 'on: pull_request\n',
      '.github/check-programs.yml': 'version: 1\n',
    });
    expect(report.gitHookTexts.get('pre-push')).toBe('#!/bin/sh\npnpm exec tsc -b\n');
    expect(report.gitHookFiles).toEqual(['commit-msg', 'pre-commit', 'pre-push']);
    expect(report.workflowFiles).toEqual(['.github/workflows/checks.yml']);
    expect(report.checkScripts).toEqual(['lint', 'test:contracts', 'test:run', 'typecheck']);
    expect(report.checkScriptCommands.get('typecheck')).toBe('tsc --noEmit');
    expect(report.checkProgramsFile).toEqual({ path: '.github/check-programs.yml', text: 'version: 1\n' });
    expect(report.contents.get('AGENTS.md')).toBe('# root guide\n');
  });
});
