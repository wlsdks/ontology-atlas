import { describe, expect, it } from 'vitest';

import { scopeFindings, scopeHookKey } from './scope-findings';
import { testFile, testHook, testScopes, testSkipAsking } from './scope-cases.fixture';

const isGuardrailEvent = (event: string) => event === 'PreToolUse';

function findings(scopes: ReturnType<typeof testScopes>) {
  const { lines, tags } = scopeFindings(scopes, isGuardrailEvent);
  return { lines, tags: Object.fromEntries(tags) };
}

describe('what Setup points out', () => {
  it('draws nothing when no file shows a fact', () => {
    expect(findings(testScopes({ files: [testFile('claude-project', { hooks: [testHook('Stop', 'a.sh')] })] })))
      .toEqual({ lines: [], tags: {} });
  });

  it('tags the same Claude Code hook in two files, and only that hook', () => {
    const same = testHook('PreToolUse', 'guard.sh', { matcher: 'Bash' });
    const scopes = testScopes({
      files: [
        testFile('claude-project', { hooks: [same, testHook('PreToolUse', 'guard.sh', { handler: 1 })] }),
        testFile('claude-local', { hooks: [same] }),
      ],
    });
    expect(findings(scopes)).toEqual({
      lines: [],
      tags: {
        'claude-project:PreToolUse:0:0': [
          { kind: 'two-files', tool: 'claude-code', otherPaths: ['/repo/.claude/settings.local.json'] },
        ],
        'claude-local:PreToolUse:0:0': [
          { kind: 'two-files', tool: 'claude-code', otherPaths: ['/repo/.claude/settings.json'] },
        ],
      },
    });
  });

  it('tags the same Codex command in two files', () => {
    const scopes = testScopes({
      files: [
        testFile('codex-project', { hooks: [testHook('Stop', 'check.sh')] }),
        testFile('codex-user', { hooks: [testHook('Stop', 'check.sh')] }),
      ],
    });
    const { lines, tags } = findings(scopes);
    expect(lines).toEqual([]);
    expect(tags['codex-project:Stop:0:0']).toEqual([
      { kind: 'two-files', tool: 'codex', otherPaths: ['/home/.codex/hooks.json'] },
    ]);
  });

  it('says one tool blocks where the other does not', () => {
    const scopes = testScopes({
      files: [
        testFile('claude-project', { hooks: [testHook('PreToolUse', 'guard.sh')] }),
        testFile('codex-project', { hooks: [testHook('Stop', 'check.sh')] }),
      ],
    });
    expect(findings(scopes)).toEqual({
      lines: [{ kind: 'tool-gap', blocking: 'claude-code', unblocked: 'codex' }],
      tags: {},
    });
  });

  it('says hooks are off with the current words when one settings folder is read', () => {
    const scopes = testScopes({
      files: [testFile('claude-local', { disableAllHooks: true }), testFile('claude-user', { disableAllHooks: false })],
      skipAsking: testSkipAsking(['claude-user'], [{ folderId: 'claude-user', fileId: 'claude-local' }]),
    });
    expect(findings(scopes).lines).toEqual([
      { kind: 'all-off', fileId: 'claude-local', path: '/repo/.claude/settings.local.json', folder: null },
    ]);
  });

  it('keeps the plain words for a User file when it is the only settings folder', () => {
    const scopes = testScopes({
      files: [testFile('claude-user', { disableAllHooks: true })],
      skipAsking: testSkipAsking(['claude-user'], [{ folderId: 'claude-user', fileId: 'claude-user' }]),
    });
    expect(findings(scopes).lines).toEqual([
      { kind: 'all-off', fileId: 'claude-user', path: '/home/.claude/settings.json', folder: null },
    ]);
  });

  it('names the folder a User file turns hooks off for, and only that folder', () => {
    const scopes = testScopes({
      files: [testFile('claude-user'), testFile('claude-home-1', { disableAllHooks: true })],
      skipAsking: testSkipAsking(['claude-user', 'claude-home-1'], [{ folderId: 'claude-home-1', fileId: 'claude-home-1' }]),
    });
    expect(findings(scopes).lines).toEqual([
      {
        kind: 'all-off',
        fileId: 'claude-home-1',
        path: '/profiles/play/home/settings.json',
        folder: '/profiles/play/home',
      },
    ]);
  });

  it('says once, for every folder, that a Project file turns hooks off', () => {
    const scopes = testScopes({
      files: [testFile('claude-project', { disableAllHooks: true }), testFile('claude-user'), testFile('claude-home-1')],
      skipAsking: testSkipAsking(
        ['claude-user', 'claude-home-1'],
        [
          { folderId: 'claude-user', fileId: 'claude-project' },
          { folderId: 'claude-home-1', fileId: 'claude-project' },
        ],
      ),
    });
    expect(findings(scopes).lines).toEqual([
      { kind: 'all-off', fileId: 'claude-project', path: '/repo/.claude/settings.json', folder: null },
    ]);
  });

  it('does not tag a hook in two settings folders as in two files: a session reads one of them', () => {
    const same = testHook('PreToolUse', 'guard.sh');
    const folders = testSkipAsking(['claude-user', 'claude-home-1']);
    const twoFolders = testScopes({
      files: [testFile('claude-user', { hooks: [same] }), testFile('claude-home-1', { hooks: [same] })],
      skipAsking: folders,
    });
    expect(findings(twoFolders).tags).toEqual({});
    const withProject = testScopes({
      files: [
        testFile('claude-project', { hooks: [same] }),
        testFile('claude-user', { hooks: [same] }),
        testFile('claude-home-1', { hooks: [same] }),
      ],
      skipAsking: folders,
    });
    expect(findings(withProject).tags).toEqual({
      'claude-project:PreToolUse:0:0': [
        {
          kind: 'two-files',
          tool: 'claude-code',
          otherPaths: ['/home/.claude/settings.json', '/profiles/play/home/settings.json'],
        },
      ],
      'claude-user:PreToolUse:0:0': [
        { kind: 'two-files', tool: 'claude-code', otherPaths: ['/repo/.claude/settings.json'] },
      ],
      'claude-home-1:PreToolUse:0:0': [
        { kind: 'two-files', tool: 'claude-code', otherPaths: ['/repo/.claude/settings.json'] },
      ],
    });
  });

  it('tags a hook in ~/.claude and in a picked file of another repository: a session there reads both', () => {
    const same = testHook('PreToolUse', 'guard.sh');
    const scopes = testScopes({
      files: [testFile('claude-user', { hooks: [same] }), testFile('picked-1', { hooks: [same] })],
      skipAsking: testSkipAsking(['claude-user']),
    });
    expect(findings(scopes).tags).toEqual({
      'claude-user:PreToolUse:0:0': [
        { kind: 'two-files', tool: 'claude-code', otherPaths: ['/profiles/work/settings.json'] },
      ],
      'picked-1:PreToolUse:0:0': [
        { kind: 'two-files', tool: 'claude-code', otherPaths: ['/home/.claude/settings.json'] },
      ],
    });
  });

  it('tags a hook Work status added by its helper program', () => {
    const helper = '"/Applications/Ontology Atlas.app/Contents/MacOS/ontology-atlas-agent-state" --event Stop';
    const scopes = testScopes({
      files: [
        testFile('claude-project', {
          hooks: [testHook('Stop', helper), testHook('Stop', 'echo ontology-atlas-agent-state', { handler: 1 })],
        }),
      ],
    });
    expect(findings(scopes)).toEqual({
      lines: [],
      tags: { [scopeHookKey('claude-project', { event: 'Stop', group: 0, handler: 0 })]: [{ kind: 'work-status' }] },
    });
  });

  it('counts the hooks an organisation lock skips', () => {
    const scopes = testScopes({
      files: [
        testFile('claude-managed', { allowManagedHooksOnly: true }),
        testFile('claude-project', { hooks: [testHook('Stop', 'a.sh'), testHook('Stop', 'b.sh', { handler: 1 })] }),
        testFile('claude-local', { hooks: [testHook('Stop', 'c.sh')] }),
      ],
    });
    expect(findings(scopes)).toEqual({ lines: [{ kind: 'managed-only', skippedCount: 3 }], tags: {} });
  });

  it('warns when Git could commit an existing Local file', () => {
    const local = testFile('claude-local');
    expect(findings(testScopes({ files: [local], localFileGit: { tracked: false, ignored: false } }))).toEqual({
      lines: [{ kind: 'local-tracked', path: '/repo/.claude/settings.local.json' }],
      tags: {},
    });
    expect(findings(testScopes({ files: [local], localFileGit: { tracked: true, ignored: true } })).lines).toHaveLength(1);
    const absent = testFile('claude-local', { status: 'missing' });
    expect(findings(testScopes({ files: [absent], localFileGit: { tracked: false, ignored: false } })).lines).toEqual([]);
  });

  it('names the Local file a linked worktree does not use', () => {
    const scopes = testScopes({
      repository: '/wt',
      files: [testFile('claude-local', { status: 'missing', path: '/main/.claude/settings.local.json' })],
      worktree: { linked: true, unusedLocalFile: '/wt/.claude/settings.local.json' },
    });
    expect(findings(scopes)).toEqual({
      lines: [
        {
          kind: 'worktree-local',
          folder: '/wt',
          readFile: '/main/.claude/settings.local.json',
          unusedFile: '/wt/.claude/settings.local.json',
        },
      ],
      tags: {},
    });
  });

  it('names Codex hooks defined inline in config.toml', () => {
    const scopes = testScopes({
      inlineHooks: [
        {
          id: 'codex-user-config',
          tool: 'codex',
          scope: 'user',
          path: '/home/.codex/config.toml',
          status: 'read',
          failure: null,
          events: ['PreToolUse'],
          unknownEvents: 0,
        },
        {
          id: 'codex-project-config',
          tool: 'codex',
          scope: 'project',
          path: '/repo/.codex/config.toml',
          status: 'read',
          failure: null,
          events: [],
          unknownEvents: 0,
        },
      ],
    });
    expect(findings(scopes)).toEqual({
      lines: [{ kind: 'codex-inline', fileId: 'codex-user-config', path: '/home/.codex/config.toml', events: ['PreToolUse'] }],
      tags: {},
    });
  });
});
