import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import messages from '../../../../messages/en.json';
import type { NoteVaultPick, NoteVaultScan } from '@/shared/lib/vault-folder/native-vault/note-vault-protocol';
import { useOrganizationSources } from './use-organization-sources';

const drop = vi.hoisted(() => ({ onNoteVault: null as ((vault: NoteVaultPick) => void) | null }));
const undo = vi.hoisted(() => ({ canTakeBack: (_: readonly string[]): boolean => false }));
const native = vi.hoisted(() => ({ scan: vi.fn() }));
const toast = vi.hoisted(() => ({ show: vi.fn(), dismiss: vi.fn() }));

const copy = vi.hoisted(() => ({ start: vi.fn(async () => null) }));

vi.mock('@/features/library', async (original) => ({
  ...(await original<typeof import('@/features/library')>()),
  useSourceCopy: () => null,
  useSourceImportFeedback: () => ({ state: 'idle', begin: vi.fn() }),
  startSourceCopy: copy.start,
  useTakeBackImport: ({ canTakeBack }: { canTakeBack: (paths: readonly string[]) => boolean }) => {
    undo.canTakeBack = canTakeBack;
    return { offer: null, noticeUndo: () => undefined };
  },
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
  replacePath: null,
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
  nameTaken: false, gone: 0, instructionCopies: [],
  icloudOnly: 0,
  skipped: [],
  skippedCounts: { secretName: 0, licence: 0, notDocument: 0, agentInstructions: 0, unread: 0 },
  truncated: false,
};

const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="en" messages={messages}>{children}</IntlProvider>;

describe('a note vault dropped on the organization page', () => {
  it('opens the Library confirm and copies nothing until its Copy names the notes', async () => {
    const { result, rerender } = renderHook(({ root }) => useOrganizationSources(root, async () => undefined, { cited: new Set() }), {
      wrapper,
      initialProps: { root: '/project' as string | null },
    });
    await act(async () => drop.onNoteVault?.(VAULT));

    expect(result.current.droppedNoteVault).toEqual(VAULT);
    expect(result.current.confirming).toBeNull();
    expect(native.scan).not.toHaveBeenCalled();
    expect(copy.start).not.toHaveBeenCalled();

    const ticked = SCAN.rows[1].files;
    await act(async () => result.current.copyNoteVault(SCAN, ticked));
    expect(copy.start).toHaveBeenCalledTimes(1);
    expect(copy.start.mock.calls[0]).toEqual(['organization-scope', expect.objectContaining({ paths: ['/notes/obsidian-vault/Projects/Alpha.md'] })]);
    expect(result.current.confirming).toBeNull();

    // Another folder opened here never inherits the drop.
    rerender({ root: '/elsewhere' });
    expect(result.current.droppedNoteVault).toBeNull();
  });
});

it('takes an import back until a claim cites one of its copies, in either form of the name', () => {
  const copies = ['sources/a.txt', 'sources/\u{d68c}\u{c758}.md'];
  const { rerender } = renderHook(({ cited }) => useOrganizationSources('/project', async () => undefined, { cited: new Set(cited) }), {
    wrapper,
    initialProps: { cited: ['sources/other.txt'] },
  });
  expect(undo.canTakeBack(copies)).toBe(true);
  rerender({ cited: ['sources/\u{d68c}\u{c758}.md'] });
  expect(undo.canTakeBack(copies.map((path) => path.normalize('NFD')))).toBe(false);
});
