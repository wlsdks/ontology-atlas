import { fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../messages/ko.json';
import type { HarnessScopes, ScopeFile, ScopeHook } from '@/shared/lib/harness-scopes/tauri-harness-scopes';

import { WhereSettingsDialog, type WhereSettingsRequest } from './WhereSettingsDialog';

const ROOT = '/Users/probe/storefront';
const hook = (event: string, command: string, matcher: string | null = null): ScopeHook => ({
  event, group: 0, handler: 0, matcher, kind: 'command', command, timeoutSeconds: null, async: null,
});
function file(id: string, tool: ScopeFile['tool'], scope: ScopeFile['scope'], path: string, hooks: ScopeHook[] = [], status: ScopeFile['status'] = 'read'): ScopeFile {
  return {
    id, tool, scope, path, realPath: path, picked: false, status, failure: null, bytes: status === 'read' ? 200 : null, modifiedMs: null, hooks,
    hooksTruncated: 0, unknownEvents: 0, disableAllHooks: null, allowManagedHooksOnly: null,
    permissionCounts: status === 'read' ? { allow: 2, deny: 0, ask: 0 } : null,
  };
}
const SCOPES: HarnessScopes = {
  platform: 'macos',
  repository: ROOT,
  files: [
    file('claude-project', 'claude-code', 'project', `${ROOT}/.claude/settings.json`, [hook('PreToolUse', 'bash .claude/hooks/block-unsafe-git.sh', 'Bash')]),
    file('claude-local', 'claude-code', 'local', `${ROOT}/.claude/settings.local.json`, [], 'missing'),
    file('claude-user', 'claude-code', 'user', '/Users/probe/.claude/settings.json', [
      hook('PreToolUse', 'bash ~/.claude/hooks/agent-status.sh pre-tool', 'Bash'),
      hook('Stop', 'bash ~/.claude/hooks/agent-status.sh stop'),
    ]),
    file('claude-managed', 'claude-code', 'managed', '/Library/Application Support/ClaudeCode/managed-settings.json', [], 'missing'),
    file('codex-project', 'codex', 'project', `${ROOT}/.codex/hooks.json`, [hook('PreToolUse', 'bash .codex/hooks/block-unsafe-git.sh', 'Bash')]),
    file('codex-user', 'codex', 'user', '/Users/probe/.codex/hooks.json'),
    file('codex-system', 'codex', 'system', '/etc/codex/hooks.json', [], 'missing'),
  ],
  inlineHooks: [],
  worktree: { linked: false, unusedLocalFile: null },
  localFileGit: { tracked: false, ignored: true },
};

function open(request: WhereSettingsRequest, extra: { onClose?: () => void; onPick?: () => void } = {}) {
  return render(
    <IntlProvider locale="ko" messages={koMessages}>
      <WhereSettingsDialog request={request} scopes={SCOPES} onClose={extra.onClose ?? (() => undefined)} onPick={extra.onPick} />
    </IntlProvider>,
  );
}

describe('WhereSettingsDialog', () => {
  it("explains each scope of a tool, moves the kind and the scope by arrow keys, and switches tools", () => {
    open({});
    const dialog = screen.getByTestId('where-settings');
    expect(within(dialog).getByRole('heading', { name: 'Claude Code 설정이 있는 곳' })).toBeInTheDocument();
    const stack = within(dialog).getByTestId('where-settings-stack');
    expect(within(stack).getAllByRole('option').map((option) => option.textContent)).toEqual([
      expect.stringMatching(/Managed/), expect.stringMatching(/User/), expect.stringMatching(/Project/), expect.stringMatching(/Local/),
    ]);
    expect(within(dialog).getByTestId('where-settings-detail')).toHaveTextContent(`${ROOT}/.claude/settings.json`);

    fireEvent.keyDown(within(dialog).getByRole('tab', { name: /^훅/ }), { key: 'ArrowRight' });
    expect(within(dialog).getByRole('tab', { name: /^권한 규칙/ })).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(within(stack).getByRole('option', { name: /Project/ }), { key: 'ArrowDown' });
    expect(within(stack).getByRole('option', { name: /Local/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByTestId('where-settings-detail')).toHaveAttribute('data-where-row', 'local');

    fireEvent.click(within(within(dialog).getByTestId('where-settings-tool')).getByText('Codex'));
    expect(within(dialog).getByRole('heading', { name: 'Codex 설정이 있는 곳' })).toBeInTheDocument();
    expect(within(within(dialog).getByTestId('where-settings-stack')).getAllByRole('option').map((option) => option.textContent)).toEqual([
      expect.stringMatching(/System/), expect.stringMatching(/User/), expect.stringMatching(/Project/),
    ]);
  });

  it('opens on the scope a hook detail names, counts what that scope holds, and closes on Escape', () => {
    const onClose = vi.fn();
    const onPick = vi.fn();
    open({ tool: 'claude-code', kind: 'hooks', row: 'user' }, { onClose, onPick });
    const dialog = screen.getByTestId('where-settings');
    expect(within(dialog).getByTestId('where-settings-detail')).toHaveAttribute('data-where-row', 'user');
    expect(within(dialog).getByTestId('where-settings-sum')).toHaveTextContent('User2+Project1+Local0=3개');
    expect(within(dialog).getByRole('tab', { name: /^훅/ })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(within(dialog).getByTestId('where-settings-pick'));
    expect(onPick).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
