import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import messages from '../../../../messages/en.json';
import type { NoteVaultPick, NoteVaultScan } from '@/shared/lib/vault-folder/native-vault/note-vault-protocol';
import { OrganizationNoteVaultDialog } from './OrganizationNoteVaultDialog';

const native = vi.hoisted(() => ({ scan: vi.fn(), pick: vi.fn(), stop: vi.fn() }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-note-vault', () => ({
  scanTauriNoteVault: native.scan,
  pickTauriNoteVault: native.pick,
  stopTauriNoteVaultScan: native.stop,
}));
vi.mock('@/features/mcp-connectors', () => ({ useVaultConnectors: () => ({ setup: null, reload: vi.fn() }) }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

const VAULT: NoteVaultPick = { vaultKey: 'note-vault-1', name: 'obsidian-vault' };
const file = (relative: string) => ({
  path: `note-vault:scan:/notes/obsidian-vault/${relative}`,
  relativePath: `obsidian/obsidian-vault/${relative}`,
  size: 100,
  change: 'new' as const,
  replacePath: null,
});
const SCAN: NoteVaultScan = {
  vault: 'obsidian-vault',
  landing: 'sources/obsidian/obsidian-vault',
  state: 'ready',
  inGitWorkTree: true,
  broughtBefore: false,
  rows: [
    { folder: null, broughtBefore: false, files: [file('Ideas.md')] },
    { folder: 'Projects', broughtBefore: false, files: [file('Projects/Alpha.md')] },
  ],
  nameTaken: false, gone: 0, instructionCopies: [],
  icloudOnly: 0,
  skipped: [],
  skippedCounts: { secretName: 0, licence: 0, notDocument: 0, agentInstructions: 0, unread: 0 },
  truncated: false,
};

describe('a note vault dropped on the organization page', () => {
  it('asks in the Library confirm, with nothing ticked, before any note is copied', async () => {
    native.scan.mockResolvedValue(SCAN);
    const onCopy = vi.fn();
    render(
      <IntlProvider locale="en" messages={messages}>
        <OrganizationNoteVaultDialog
          handle={null}
          rootPath="/project"
          vault={VAULT}
          busy={false}
          onClose={vi.fn()}
          onAddFiles={vi.fn()}
          onCopy={onCopy}
        />
      </IntlProvider>,
    );

    expect((await screen.findByTestId('library-import-note-vault')).dataset.state).toBe('ready');
    expect(native.scan.mock.calls[0].slice(0, 2)).toEqual(['/project', 'note-vault-1']);
    const rows = screen.getAllByTestId('library-import-note-vault-row') as HTMLInputElement[];
    expect(rows.map((row) => row.checked)).toEqual([false, false]);
    for (const line of ['landing', 'git', 'privacy']) expect(screen.getByTestId(`library-import-note-vault-${line}`)).toBeInTheDocument();
    expect(onCopy).not.toHaveBeenCalled();

    fireEvent.click(rows[1]);
    fireEvent.click(screen.getByTestId('library-import-note-vault-copy'));
    expect(onCopy).toHaveBeenCalledWith(SCAN, [file('Projects/Alpha.md')]);
  });
});
