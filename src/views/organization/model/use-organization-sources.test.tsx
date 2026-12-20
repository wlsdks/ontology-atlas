import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import messages from '../../../../messages/en.json';
import type { NoteVaultPick, NoteVaultScan } from '@/shared/lib/vault-folder/native-vault/note-vault-protocol';
import { useOrganizationSources } from './use-organization-sources';

const drop = vi.hoisted(() => ({ onNoteVault: null as ((vault: NoteVaultPick) => void) | null }));
const native = vi.hoisted(() => ({ scan: vi.fn() }));
const toast = vi.hoisted(() => ({ show: vi.fn() }));

vi.mock('@/features/library', async (original) => ({
  ...(await original<typeof import('@/features/library')>()),
  useSourceCopy: () => null,
  useSourceImportFeedback: () => ({ state: 'idle', begin: vi.fn() }),
  useSourceDrop: ({ onNoteVault }: { onNoteVault?: (vault: NoteVaultPick) => void }) => {
    drop.onNoteVault = onNoteVault ?? null;
    return { over: false };
  },
}));
vi.mock('@/entities/vault-session', () => ({ useVaultIdentityScope: () => 'organization-scope' }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-note-vault', () => ({ scanTauriNoteVault: native.scan }));
vi.mock('@/shared/ui', async (original) => ({ ...(await original<typeof import('@/shared/ui')>()), useToast: () => toast }));

const VAULT: NoteVaultPick = { vaultKey: 'note-vault-1', name: 'obsidian-vault' };
const file = (relative: string, change: 'new' | 'changed' | 'same') => ({
  path: `/notes/obsidian-vault/${relative}`,
  relativePath: `obsidian/obsidian-vault/${relative}`,
  size: 100,
  change,
});
const SCAN: NoteVaultScan = {
  vault: 'obsidian-vault',
  landing: 'sources/obsidian/obsidian-vault',
  state: 'ready',
  inGitWorkTree: false,
  broughtBefore: true,
  rows: [
    { folder: null, broughtBefore: true, files: [file('Ideas.md', 'changed'), file('Home.md', 'same')] },
    { folder: 'Projects', broughtBefore: false, files: [file('Projects/Alpha.md', 'new')] },
  ],
  gone: 0,
  icloudOnly: 0,
  skipped: [],
  skippedCounts: { secretName: 0, licence: 0, notDocument: 0 },
  truncated: false,
};

const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="en" messages={messages}>{children}</IntlProvider>;

describe('a note vault dropped on the organization page', () => {
  it('is read and asked about before copying, instead of being lost', async () => {
    native.scan.mockResolvedValueOnce(SCAN);
    const { result } = renderHook(() => useOrganizationSources('/project', async () => undefined), { wrapper });
    await act(async () => drop.onNoteVault?.(VAULT));

    expect(native.scan.mock.calls[0].slice(0, 2)).toEqual(['/project', 'note-vault-1']);
    expect(result.current.confirming).toMatchObject({ files: 2, totalBytes: 200 });
    expect(result.current.confirming?.plan.paths).toEqual(['/notes/obsidian-vault/Ideas.md', '/notes/obsidian-vault/Projects/Alpha.md']);
  });

  it('says so when the vault cannot be read', async () => {
    native.scan.mockRejectedValueOnce('vault-root-not-granted');
    const { result } = renderHook(() => useOrganizationSources('/project', async () => undefined), { wrapper });
    await act(async () => drop.onNoteVault?.(VAULT));
    expect(result.current.confirming).toBeNull();
    expect(toast.show).toHaveBeenCalledWith('Atlas could not read that folder. Choose it again, or choose another folder.', 'error');
  });
});
