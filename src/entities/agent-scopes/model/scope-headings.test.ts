import { describe, expect, it } from 'vitest';

import { outsideHooks, scopeHeadings } from './scope-headings';
import { testFile, testHook, testScopes } from './scope-cases.fixture';

describe('pane 2 headings', () => {
  it('lists the repository files first, then User with picked files after it, then Managed', () => {
    const scopes = testScopes({
      files: [
        testFile('claude-user', { hooks: [testHook('Stop', 'u.sh')] }),
        testFile('claude-managed', { hooks: [testHook('Stop', 'm.sh')] }),
        testFile('picked-1', { hooks: [testHook('Stop', 'p.sh')] }),
        testFile('claude-local', { hooks: [testHook('Stop', 'l.sh')] }),
        testFile('claude-project', { hooks: [testHook('Stop', 'r.sh')] }),
      ],
    });
    expect(scopeHeadings(scopes, () => true).map(({ file }) => file.id)).toEqual([
      'claude-project',
      'claude-local',
      'claude-user',
      'picked-1',
      'claude-managed',
    ]);
  });

  it('keeps a file it could not read, and drops a file with no hook in the category', () => {
    const scopes = testScopes({
      files: [
        testFile('claude-project', { hooks: [testHook('Stop', 'r.sh')] }),
        testFile('claude-user', { status: 'invalid' }),
        testFile('codex-user', { status: 'unreadable', failure: 'link' }),
        testFile('claude-local', { status: 'missing' }),
      ],
    });
    const headings = scopeHeadings(scopes, (hook) => hook.event === 'PreToolUse');
    expect(headings.map(({ file, hooks }) => [file.id, hooks.length])).toEqual([
      ['claude-user', 0],
      ['codex-user', 0],
    ]);
  });
});

describe('hooks outside the repository', () => {
  it('counts the User, Managed and System hooks of the headings given, and selects the first in pane order', () => {
    const scopes = testScopes({
      files: [
        testFile('claude-managed', { hooks: [testHook('Stop', 'org.sh')] }),
        testFile('claude-user', { hooks: [testHook('Stop', 'a.sh'), testHook('Stop', 'b.sh', { handler: 1 })] }),
        testFile('claude-project', { hooks: [testHook('Stop', 'r.sh')] }),
      ],
    });
    const { count, first } = outsideHooks(scopeHeadings(scopes, () => true));
    expect(count).toBe(3);
    expect([first?.file.id, first?.hook.command]).toEqual(['claude-user', 'a.sh']);
  });

  it('counts only the hooks the headings hold, and nothing for the repository alone', () => {
    const scopes = testScopes({
      files: [
        testFile('claude-user', { hooks: [testHook('PreToolUse', 'a.sh'), testHook('Stop', 'b.sh', { handler: 1 })] }),
        testFile('claude-project', { hooks: [testHook('PreToolUse', 'r.sh')] }),
      ],
    });
    expect(outsideHooks(scopeHeadings(scopes, (hook) => hook.event === 'PreToolUse')).count).toBe(1);
    expect(outsideHooks(scopeHeadings(scopes, (_hook, file) => file.scope === 'project'))).toEqual({ count: 0, first: null });
  });
});
