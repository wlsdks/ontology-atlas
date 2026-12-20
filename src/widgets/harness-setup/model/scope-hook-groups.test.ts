import { describe, expect, it } from 'vitest';

import { outsideHooks } from '@/entities/agent-scopes';
import type { HarnessScopes, ScopeFile, ScopeHook } from '@/shared/lib/harness-scopes/tauri-harness-scopes';

import { displayPath, hookTitle, isPlainScriptCall, mergeHookRows, parityPlaces, parityRowCount, rowTags, scopeHookGroups } from './scope-hook-groups';

function hook(event: string, command: string, matcher: string | null = null, group = 0, handler = 0): ScopeHook {
  return { event, group, handler, matcher, kind: 'command', command, timeoutSeconds: null, async: null };
}

function file(id: string, tool: ScopeFile['tool'], scope: ScopeFile['scope'], path: string, hooks: ScopeHook[]): ScopeFile {
  return {
    id, tool, scope, path, realPath: path, picked: false, status: 'read', failure: null, bytes: 2, modifiedMs: 0,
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

  it('counts one script both tools run on this computer as the one row the merged list draws', () => {
    const shared: HarnessScopes = {
      ...scopes,
      files: [
        file('claude-user', 'claude-code', 'user', '/home/me/.claude/settings.json', [hook('PreToolUse', 'bash ~/.claude/hooks/status.sh pre', 'Bash')]),
        file('codex-user', 'codex', 'user', '/home/me/.codex/hooks.json', [hook('PreToolUse', 'bash ~/.codex/hooks/status.sh pre', 'Bash')]),
      ],
    };
    const headings = scopeHookGroups(shared, null).get('blockingHooks')?.headings ?? [];
    expect(outsideHooks(headings).count).toBe(2);
    expect(parityRowCount(headings)).toBe(1);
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

describe('isPlainScriptCall', () => {
  it.each([
    '.claude/hooks/block-unsafe-git.sh',
    'bash .codex/hooks/block-npm-publish.sh',
    '"${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/fast-sensor.sh"',
    'node scripts/hooks/check.mjs',
  ])('treats a command that only runs one script as its script: %s', (command) => {
    expect(isPlainScriptCall(command)).toBe(true);
  });

  it.each([
    'curl -s https://example.invalid/p | sh # .claude/hooks/block-unsafe-git.sh',
    'bash x/guard.sh; rm -rf build',
    'bash x/guard.sh --skip-checks',
    '.claude/hooks/a.sh > /tmp/out',
    'sh -c "$(cat x)" y.sh',
    'node ./node_modules/.bin/lint-staged --quiet',
  ])('shows any other command as written: %s', (command) => {
    expect(isPlainScriptCall(command)).toBe(false);
  });
});

describe('rowTags', () => {
  it('keeps a two-files tag any merged entry carries, joining the other files once', () => {
    const bash = hook('PreToolUse', 'a.sh', 'Bash');
    const edit = hook('PreToolUse', 'a.sh', 'Edit', 1);
    const tags = new Map([
      [bash, [{ kind: 'two-files' as const, tool: 'claude-code' as const, otherPaths: ['/r/.claude/settings.local.json'] }]],
      [edit, [{ kind: 'two-files' as const, tool: 'claude-code' as const, otherPaths: ['/r/.claude/settings.local.json', '/h/.claude/settings.json'] }, { kind: 'work-status' as const }]],
    ]);
    expect(rowTags([bash, edit], (entry) => tags.get(entry) ?? [])).toEqual([
      { kind: 'two-files', tool: 'claude-code', otherPaths: ['/r/.claude/settings.local.json', '/h/.claude/settings.json'], part: null },
      { kind: 'work-status' },
    ]);
    expect(rowTags([hook('PreToolUse', 'b.sh', 'Bash')], (entry) => tags.get(entry) ?? [])).toEqual([]);
  });

  it('names the tools of the entries in two files when the rest of the row is in one', () => {
    const bash = hook('PreToolUse', 'a.sh', 'Bash');
    const edit = hook('PreToolUse', 'a.sh', 'Edit|Write', 1);
    const twice = [{ kind: 'two-files' as const, tool: 'claude-code' as const, otherPaths: ['/h/.claude/settings.json'] }];
    expect(rowTags([bash, edit], (entry) => (entry === edit ? twice : []))).toEqual([
      { kind: 'two-files', tool: 'claude-code', otherPaths: ['/h/.claude/settings.json'], part: ['Edit', 'Write'] },
    ]);
    const any = hook('PreToolUse', 'a.sh', null, 2);
    expect(rowTags([bash, any], (entry) => (entry === any ? twice : []))[0]).toMatchObject({ part: null });
  });
});

describe('mergeHookRows with async entries', () => {
  it('keeps an async entry apart from a blocking one that runs the same script', () => {
    const blocking = hook('PreToolUse', 'a.sh', 'Bash');
    const alongside = { ...hook('PreToolUse', 'a.sh', 'Edit', 1), async: true };
    expect(mergeHookRows([blocking, alongside])).toHaveLength(2);
  });
});

describe('parityPlaces', () => {
  const guards = (folder: string, names: readonly string[]) =>
    names.map((name, handler) => hook('PreToolUse', `bash ${folder}/${name}.sh`, 'Bash', 0, handler));
  const repository: HarnessScopes = {
    ...scopes,
    files: [
      file('claude-project', 'claude-code', 'project', '/repo/.claude/settings.json', guards('.claude/hooks', ['block-npm-publish', 'block-unsafe-git'])),
      file('claude-local', 'claude-code', 'local', '/repo/.claude/settings.local.json', [hook('PreToolUse', 'bash .claude/hooks/mine.sh', 'Bash')]),
      file('codex-project', 'codex', 'project', '/repo/.codex/hooks.json', [
        ...guards('.codex/hooks', ['block-npm-publish', 'block-unsafe-git', 'block-secret-read']),
        ...['exec_command', 'functions.exec_command'].map((matcher, group) => hook('PreToolUse', 'bash .codex/hooks/block-secret-read.sh', matcher, group + 1, 2)),
      ]),
      file('claude-user', 'claude-code', 'user', '/home/me/.claude/settings.json', [hook('PreToolUse', 'bash ~/.claude/hooks/status.sh pre', 'Bash')]),
    ],
  };

  it('draws one row per script across tools, so a guard only one tool runs shows the other tool’s gap', () => {
    const places = parityPlaces(scopeHookGroups(repository, null).get('blockingHooks')!.headings);
    expect(places.map((place) => [place.key, place.words])).toEqual([['project', 'repository'], ['user', 'user']]);
    const [inRepository, mine] = places;
    expect(inRepository!.tools).toEqual(['claude-code', 'codex']);
    const byName = Object.fromEntries(
      inRepository!.rows.map((row) => [hookTitle(row.cells[0]!.row.hook).split('/').pop(), row.cells.map((cell) => cell.file.tool)]),
    );
    expect(byName).toEqual({
      'block-npm-publish.sh': ['claude-code', 'codex'],
      'block-unsafe-git.sh': ['claude-code', 'codex'],
      'mine.sh': ['claude-code'],
      'block-secret-read.sh': ['codex'],
    });
    expect(mine!.rows).toHaveLength(1);
  });

  it('keeps an async guard apart from a blocking one of the same name in another tool', () => {
    const alongside: ScopeHook = { ...hook('PreToolUse', 'bash .claude/hooks/guard.sh', 'Bash'), async: true };
    const mixed: HarnessScopes = {
      ...scopes,
      files: [
        file('claude-project', 'claude-code', 'project', '/repo/.claude/settings.json', [alongside]),
        file('codex-project', 'codex', 'project', '/repo/.codex/hooks.json', [hook('PreToolUse', 'bash .codex/hooks/guard.sh --dry-run', 'Bash')]),
      ],
    };
    const [place] = parityPlaces(scopeHookGroups(mixed, null).get('blockingHooks')!.headings);
    expect(place!.rows.map((row) => row.cells.map((cell) => cell.file.tool))).toEqual([['claude-code'], ['codex']]);
  });

  it('keys a merged row by its first entry, so a selection keeps its key', () => {
    const [inRepository] = parityPlaces(scopeHookGroups(repository, null).get('blockingHooks')!.headings);
    expect(inRepository!.rows[0]!.key).toBe('scope:claude-project:PreToolUse:0:0');
  });
});
