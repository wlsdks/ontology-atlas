import { describe, expect, it } from 'vitest';

import { outsideHooks } from '@/entities/agent-scopes';
import type { HarnessScopes, ScopeFile, ScopeHook } from '@/shared/lib/harness-scopes/tauri-harness-scopes';

import { displayPath, hookTitle, mergeHookRows, scopeHookGroups } from './scope-hook-groups';

function hook(event: string, command: string, matcher: string | null = null, group = 0, handler = 0): ScopeHook {
  return { event, group, handler, matcher, kind: 'command', command, timeoutSeconds: null, async: null };
}

function file(id: string, tool: ScopeFile['tool'], scope: ScopeFile['scope'], path: string, hooks: ScopeHook[]): ScopeFile {
  return {
    id, tool, scope, path, picked: false, status: 'read', failure: null, bytes: 2, modifiedMs: 0,
    hooks, hooksTruncated: 0, unknownEvents: 0, disableAllHooks: null, allowManagedHooksOnly: null, permissionCounts: null,
  };
}

const scopes: HarnessScopes = {
  platform: 'macos',
  repository: '/repo',
  files: [
    file('claude-user', 'claude-code', 'user', '/home/me/.claude/settings.json', [hook('PreToolUse', 'bash ~/.claude/hooks/a.sh pre'), hook('Stop', 'b')]),
    file('claude-project', 'claude-code', 'project', '/repo/.claude/settings.json', [hook('PreToolUse', 'node scripts/guard.mjs')]),
    file('codex-user', 'codex', 'user', '/home/me/.codex/hooks.json', [hook('PreToolUse', 'c')]),
  ],
  inlineHooks: [],
  worktree: { linked: false, unusedLocalFile: null },
  localFileGit: null,
};

describe('scopeHookGroups', () => {
  it('sorts every file’s hooks into the step its event belongs to, the repository’s file first', () => {
    const groups = scopeHookGroups(scopes, null);
    const blocking = groups.get('blockingHooks');
    expect(blocking?.count).toBe(3);
    expect(blocking?.headings.map((heading) => heading.file.id)).toEqual(['claude-project', 'claude-user', 'codex-user']);
  });

  it('keeps only the filtered tool’s files', () => {
    expect(scopeHookGroups(scopes, 'codex').get('blockingHooks')?.headings.map((heading) => heading.file.id)).toEqual(['codex-user']);
  });

  it('counts a tab’s outside hooks over its own list, under the tool chip, as its User scope tab does', () => {
    const outsideOf = (filter: Parameters<typeof scopeHookGroups>[1], id: 'blockingHooks' | 'hooks') =>
      outsideHooks(scopeHookGroups(scopes, filter).get(id)?.headings ?? []);
    expect(outsideOf(null, 'blockingHooks').count).toBe(2);
    expect(outsideOf('claude-code', 'blockingHooks').count).toBe(1);
    expect(outsideOf(null, 'hooks')).toMatchObject({ count: 1, first: { file: { id: 'claude-user' }, hook: { event: 'Stop' } } });
  });
});

/** This repository's `.codex/hooks.json` blocking entries: four guards under three shell matchers, one edit guard. */
const CODEX_GUARDS = ['Bash', 'exec_command', 'functions.exec_command'].flatMap((matcher, group) =>
  ['block-npm-publish', 'block-unsafe-git', 'block-secret-read', 'block-manual-landing'].map((name, handler) =>
    hook('PreToolUse', `bash .codex/hooks/${name}.sh`, matcher, group, handler),
  ),
);

describe('mergeHookRows', () => {
  it('makes one row of the entries that run one command on one event, in the file’s order', () => {
    const rows = mergeHookRows([...CODEX_GUARDS, hook('PreToolUse', 'bash .codex/hooks/block-generated-edit.sh', 'Edit|Write|apply_patch', 3)]);
    expect(rows).toHaveLength(5);
    expect(rows.map((row) => row.hook.command)).toEqual([
      'bash .codex/hooks/block-npm-publish.sh',
      'bash .codex/hooks/block-unsafe-git.sh',
      'bash .codex/hooks/block-secret-read.sh',
      'bash .codex/hooks/block-manual-landing.sh',
      'bash .codex/hooks/block-generated-edit.sh',
    ]);
    expect(rows[0]?.hook).toBe(CODEX_GUARDS[0]);
    expect(rows[0]?.entries.map((entry) => entry.matcher)).toEqual(['Bash', 'exec_command', 'functions.exec_command']);
    expect(rows[4]?.entries).toHaveLength(1);
  });

  it('keeps one command on two events, and hooks with no command, as separate rows', () => {
    const prompt: ScopeHook = { ...hook('Stop', ''), kind: 'prompt', command: null };
    const rows = mergeHookRows([hook('PreToolUse', 'a.sh', 'Bash'), hook('PostToolUse', 'a.sh', 'Bash'), prompt, { ...prompt, handler: 1 }]);
    expect(rows.map((row) => row.entries.length)).toEqual([1, 1, 1, 1]);
  });

  it('counts a category by its rows, so a section, its tab and the outside line count what the list draws', () => {
    const merged: HarnessScopes = {
      ...scopes,
      files: [file('codex-project', 'codex', 'project', '/repo/.codex/hooks.json', CODEX_GUARDS), file('codex-user', 'codex', 'user', '/home/me/.codex/hooks.json', [hook('PreToolUse', 'x.sh', 'Bash'), hook('PreToolUse', 'x.sh', 'exec_command', 1)])],
    };
    const blocking = scopeHookGroups(merged, null).get('blockingHooks');
    expect(blocking?.count).toBe(5);
    expect(blocking?.headings.map((heading) => heading.hooks.length)).toEqual([4, 1]);
    expect(outsideHooks(blocking?.headings ?? []).count).toBe(1);
  });
});

describe('row text', () => {
  it('names a command hook by the script it runs and a path from the repository or home folder', () => {
    expect(hookTitle(hook('Stop', 'bash ~/.claude/hooks/a.sh pre'))).toBe('~/.claude/hooks/a.sh');
    expect(hookTitle(hook('Stop', 'npx lint-staged'))).toBe('npx lint-staged');
    expect(displayPath('/repo/.claude/settings.json', scopes)).toBe('.claude/settings.json');
    expect(displayPath('/home/me/.codex/hooks.json', scopes)).toBe('~/.codex/hooks.json');
  });
});
