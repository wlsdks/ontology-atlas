import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { waitFor } from '@/tests/helpers/wait-for';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import messages from '../../../../messages/en.json';
import type {
  NoteVaultFile,
  NoteVaultPick,
  NoteVaultRow,
  NoteVaultScan,
  NoteVaultScanProgress,
} from '@/shared/lib/vault-folder/native-vault/note-vault-protocol';
import { LibraryImportDialog } from './LibraryImportDialog';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

const native = vi.hoisted(() => ({
  pick: vi.fn<(title: string) => Promise<NoteVaultPick | null>>(),
  scan: vi.fn<(root: string, key: string, id: string, onProgress: (p: NoteVaultScanProgress) => void) => Promise<NoteVaultScan | null>>(),
  stop: vi.fn<(id: string) => Promise<boolean>>(),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-note-vault', () => ({
  pickTauriNoteVault: native.pick,
  scanTauriNoteVault: native.scan,
  stopTauriNoteVaultScan: native.stop,
}));

const VAULT: NoteVaultPick = { vaultKey: 'note-vault-1', name: 'obsidian-vault' };
const file = (relative: string, change: NoteVaultFile['change'] = 'new'): NoteVaultFile => ({
  path: `/Users/probe/obsidian-vault/${relative}`,
  relativePath: `obsidian/obsidian-vault/${relative}`,
  size: 40,
  change,
});
const row = (folder: string | null, files: NoteVaultFile[], broughtBefore = false): NoteVaultRow => ({ folder, broughtBefore, files });
const scanOf = (rows: NoteVaultRow[], extra: Partial<NoteVaultScan> = {}): NoteVaultScan => ({
  vault: 'obsidian-vault',
  landing: 'sources/obsidian/obsidian-vault',
  state: 'ready',
  inGitWorkTree: false,
  broughtBefore: false,
  rows,
  gone: 0,
  icloudOnly: 0,
  skipped: [],
  skippedCounts: { secretName: 0, licence: 0, notDocument: 0 },
  truncated: false,
  ...extra,
});
const FIRST = scanOf([
  row(null, [file('Ideas.md'), file('Inbox.md')]),
  row('Meetings', [file('Meetings/Index.md')]),
  row('Projects', [file('Projects/Alpha.md'), file('Projects/Beta.md')]),
]);

function draw(options: Partial<Parameters<typeof LibraryImportDialog>[0]> = {}) {
  const onCopyNoteVault = vi.fn<(scan: NoteVaultScan, files: NoteVaultFile[]) => void>();
  const onClose = vi.fn();
  const props = {
    open: true, setup: null, onClose, onSetupSaved: vi.fn(), onAddFiles: vi.fn(), onBrief: vi.fn(), onOpenAdvanced: vi.fn(),
    canRunAgent: true, nativeRootPath: '/Users/probe/project', onCopyNoteVault, ...options,
  };
  render(<IntlProvider locale="en" messages={messages}><LibraryImportDialog {...props} /></IntlProvider>);
  return { onCopyNoteVault, onClose };
}

const confirm = () => screen.findByTestId('library-import-note-vault');
const rowOf = (folder: string) => screen.getAllByTestId('library-import-note-vault-row').find((input) => input.dataset.folder === folder)!;
const copyButton = () => screen.getByTestId('library-import-note-vault-copy');

beforeEach(() => {
  native.pick.mockReset().mockResolvedValue(VAULT);
  native.scan.mockReset();
  native.stop.mockReset().mockResolvedValue(true);
});

describe('the Obsidian tile', () => {
  it('is first, and a first bring ticks nothing until the person chooses folders', async () => {
    native.scan.mockResolvedValue(FIRST);
    const { onCopyNoteVault, onClose } = draw();
    const tiles = screen.getAllByTestId('library-import-service');
    expect(tiles.map((tile) => tile.dataset.service)).toEqual(['noteVault', 'notion', 'github', 'other']);

    fireEvent.click(tiles[0]);
    expect((await confirm()).dataset.state).toBe('ready');
    expect(native.pick).toHaveBeenCalledWith('Choose your Obsidian vault folder');
    expect(screen.getAllByTestId('library-import-note-vault-row').map((input) => (input as HTMLInputElement).checked)).toEqual([false, false, false]);
    expect(copyButton()).toBeDisabled();
    // The idle press keeps the action's name; the heading already asks for the folders.
    expect(copyButton()).toHaveTextContent(/^Copy notes$/);
    expect(screen.queryByTestId('library-import-note-vault-git')).toBeNull();

    fireEvent.click(rowOf('Projects'));
    expect(copyButton()).toHaveTextContent('Copy 2 notes');
    fireEvent.click(copyButton());
    expect(onCopyNoteVault).toHaveBeenCalledWith(FIRST, [file('Projects/Alpha.md'), file('Projects/Beta.md')]);
    expect(onClose).toHaveBeenCalled();
  });

  it('lays the folders out as one table: Select all in the header row, focus on its heading, counts as numbers', async () => {
    native.scan.mockResolvedValue({ ...FIRST, inGitWorkTree: true });
    draw();
    fireEvent.click(screen.getAllByTestId('library-import-service')[0]);
    await confirm();
    const rows = screen.getByTestId('library-import-note-vault-rows');
    const head = within(rows).getByTestId('library-import-note-vault-head');
    expect(rows.firstElementChild).toBe(head);
    expect(within(head).getByTestId('library-import-note-vault-select-all')).toHaveAccessibleName('Select all');
    expect(within(head).getByText('Notes')).toBeInTheDocument();

    // Focus rests on the heading, so no checkbox wears a ring before the person reaches it.
    const heading = within(head).getByRole('heading', { level: 3 });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(heading).toHaveTextContent('Folders to bring');
    expect(heading).toHaveAttribute('tabindex', '-1');

    expect(screen.getAllByTestId('library-import-note-vault-count').map((cell) => cell.textContent)).toEqual(['2', '1', '2']);

    // At most two paragraphs on each side of the list: the landing and the Git notice above it.
    const step = screen.getByTestId('library-import-note-vault');
    const all = [...step.querySelectorAll('p')];
    const before = all.filter((p) => p.compareDocumentPosition(rows) & Node.DOCUMENT_POSITION_FOLLOWING);
    const after = all.filter((p) => p.compareDocumentPosition(rows) & Node.DOCUMENT_POSITION_PRECEDING);
    expect(before.map((p) => p.dataset.testid ?? p.parentElement?.dataset.testid)).toEqual([
      'library-import-note-vault-landing',
      'library-import-note-vault-git',
    ]);
    expect(after).toHaveLength(2);
  });

  it('ticks nothing on a first bring even when a row reads as brought before', async () => {
    native.scan.mockResolvedValue(scanOf([row(null, [file('Ideas.md', 'changed')], true), row('Projects', [file('Projects/Alpha.md')])]));
    draw();
    fireEvent.click(screen.getAllByTestId('library-import-service')[0]);
    await confirm();
    expect(screen.getAllByTestId('library-import-note-vault-row').map((input) => (input as HTMLInputElement).checked)).toEqual([false, false]);
  });

  it('says the copies join the next commit only when the open folder is in Git', async () => {
    native.scan.mockResolvedValue({ ...FIRST, inGitWorkTree: true });
    draw();
    fireEvent.click(screen.getAllByTestId('library-import-service')[0]);
    await confirm();
    expect(screen.getByTestId('library-import-note-vault-git')).toHaveTextContent('sources/obsidian/obsidian-vault');
  });

  it('names the folder the copies land in, not the vault, when the two differ', async () => {
    native.scan.mockResolvedValue({ ...FIRST, vault: '.notes', landing: 'sources/obsidian/notes', inGitWorkTree: true });
    draw();
    fireEvent.click(screen.getAllByTestId('library-import-service')[0]);
    await confirm();
    for (const line of ['library-import-note-vault-landing', 'library-import-note-vault-git']) {
      expect(screen.getByTestId(line)).toHaveTextContent('sources/obsidian/notes');
      expect(screen.getByTestId(line)).not.toHaveTextContent('.notes');
    }
  });

  it('stays on the tiles when the folder panel is cancelled', async () => {
    native.pick.mockResolvedValue(null);
    draw();
    fireEvent.click(screen.getAllByTestId('library-import-service')[0]);
    await act(async () => undefined);
    expect(native.scan).not.toHaveBeenCalled();
    expect(screen.getAllByTestId('library-import-service')).toHaveLength(4);
  });

  it('stops the walk on Back and returns to the tiles', async () => {
    native.scan.mockImplementation((_root, _key, _id, onProgress) => {
      onProgress({ files: 340 });
      return new Promise(() => {});
    });
    draw();
    fireEvent.click(screen.getAllByTestId('library-import-service')[0]);
    expect(await screen.findByTestId('library-import-note-vault-reading')).toHaveTextContent('Reading obsidian-vault… 340 files so far');
    fireEvent.click(screen.getByTestId('library-import-note-vault-back'));
    expect(native.stop).toHaveBeenCalledWith(native.scan.mock.calls[0][2]);
    expect(screen.getAllByTestId('library-import-service')).toHaveLength(4);
  });
});

describe('a vault brought again', () => {
  it('starts with the rows brought before and brings only new and changed notes', async () => {
    const again = scanOf([
      row(null, [file('Ideas.md', 'changed'), file('Inbox.md', 'same')], true),
      row('Journal', [file('Journal/2026-12-01.md')]),
      row('Projects', [file('Projects/Alpha.md', 'same'), file('Projects/Gamma.md', 'new')], true),
    ], { broughtBefore: true, gone: 1, icloudOnly: 2 });
    native.scan.mockResolvedValue(again);
    const { onCopyNoteVault } = draw({ droppedNoteVault: VAULT });

    expect((await confirm()).dataset.again).toBe('true');
    expect(native.pick).not.toHaveBeenCalled();
    expect((rowOf('Journal') as HTMLInputElement).checked).toBe(false);
    expect(screen.getByTestId('library-import-note-vault-again')).toHaveTextContent('Brought before: 1 new · 1 changed · 2 unchanged');
    expect(screen.getByTestId('library-import-note-vault-gone')).toHaveTextContent('1 note here is no longer in the vault.');
    expect(screen.getByTestId('library-import-note-vault-icloud')).toHaveTextContent('2 notes are only in iCloud');
    expect(copyButton()).toHaveTextContent('Bring 2 changes');

    fireEvent.click(copyButton());
    expect(onCopyNoteVault).toHaveBeenCalledWith(again, [file('Ideas.md', 'changed'), file('Projects/Gamma.md', 'new')]);
  });
});

describe('a folder that cannot be brought', () => {
  it('says the folder could not be read when the walk is refused, and not when it was stopped', async () => {
    native.scan.mockRejectedValueOnce('vault-root-not-granted');
    draw();
    fireEvent.click(screen.getAllByTestId('library-import-service')[0]);
    expect(await screen.findByTestId('library-import-note-vault-failed')).toHaveTextContent(
      'Atlas could not read that folder. Choose it again, or choose another folder.',
    );
    expect(screen.getAllByTestId('library-import-service')).toHaveLength(4);

    native.scan.mockRejectedValueOnce('note-vault-scan-stopped');
    fireEvent.click(screen.getAllByTestId('library-import-service')[0]);
    await waitFor(() => expect(native.scan).toHaveBeenCalledTimes(2));
    await act(async () => undefined);
    expect(screen.queryByTestId('library-import-note-vault-failed')).toBeNull();
  });

  it('says why and opens the panel again from Choose another folder', async () => {
    native.scan.mockResolvedValueOnce(scanOf([], { state: 'empty' })).mockResolvedValueOnce(FIRST);
    draw();
    fireEvent.click(screen.getAllByTestId('library-import-service')[0]);
    expect(await screen.findByTestId('library-import-note-vault-empty')).toHaveTextContent('obsidian-vault holds no notes to copy.');
    fireEvent.click(screen.getByTestId('library-import-note-vault-choose-another'));
    // The header row and the three folders.
    expect((await screen.findByTestId('library-import-note-vault-rows')).childElementCount).toBe(4);
    expect(native.pick).toHaveBeenCalledTimes(2);
    expect(within(screen.getByTestId('library-import-dialog')).getByRole('heading', { level: 2 })).toHaveTextContent('Bring notes from obsidian-vault');
  });
});
