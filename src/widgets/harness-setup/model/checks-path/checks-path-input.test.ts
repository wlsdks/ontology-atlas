import { describe, expect, it } from 'vitest';

import type { HarnessReport } from '@/entities/agent-files';

import { checksPathInput, hostSystemOf } from './checks-path-input';

function report(overrides: Partial<HarnessReport> = {}): HarnessReport {
  return {
    hookGroups: [
      {
        configPath: '.claude/settings.json',
        approvalGate: false,
        hooks: [
          { events: 'PostToolUse · Stop', ref: { path: '.claude/hooks/check.sh', command: 'pnpm exec eslint .' }, status: 'wired' },
          { events: 'PreToolUse', ref: { path: '.claude/hooks/guard.sh', command: 'bash .claude/hooks/guard.sh' }, status: 'wired' },
          { events: 'SessionStart', ref: { path: null, command: 'cat AGENTS.md' }, status: 'unresolved' },
        ],
      },
    ],
    gitHookTexts: new Map([['pre-push', 'pnpm lint\n']]),
    workflowTexts: new Map([['.github/workflows/checks.yml', 'on: push\n']]),
    checkScriptCommands: new Map([['lint', 'eslint .']]),
    checkProgramsFile: { path: '.github/check-programs.yml', text: 'version: 1\n' },
    ...overrides,
  } as HarnessReport;
}

describe('checksPathInput', () => {
  it('passes the texts the scan read and counts Edit by the hook list', () => {
    const input = checksPathInput(report(), { editCount: 4, platform: 'MacIntel' });
    expect(input.gitHookTexts.get('pre-push')).toBe('pnpm lint\n');
    expect([...input.workflowTexts.keys()]).toEqual(['.github/workflows/checks.yml']);
    expect(input.checkScriptCommands.get('lint')).toBe('eslint .');
    expect(input.checkProgramsFile?.path).toBe('.github/check-programs.yml');
    expect(input.editCount).toBe(4);
    expect(input.host).toBe('macos');
  });

  it('takes only the agent hooks that run after an edit or a reply, named by their events', () => {
    expect(checksPathInput(report(), { editCount: 0, platform: '' }).agentHookCommands).toEqual([
      { hook: 'PostToolUse · Stop', command: 'pnpm exec eslint .' },
    ]);
  });
});

describe('hostSystemOf', () => {
  it.each([
    ['MacIntel', 'macos'],
    ['Win32', 'windows'],
    ['Linux x86_64', 'linux'],
    ['', 'unknown'],
    ['iPhone', 'unknown'],
  ] as const)('reads %s as %s', (platform, system) => {
    expect(hostSystemOf(platform)).toBe(system);
  });
});
