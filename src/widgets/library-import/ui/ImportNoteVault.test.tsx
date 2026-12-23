import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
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
  replacePath: change === 'unrecorded' ? `replace:${relative}` : null,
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
  nameTaken: false, gone: 0, instructionCopies: [],
  icloudOnly: 0,
  skipped: [],
  skippedCounts: { secretName: 0, licence: 0, notDocument: 0, agentInstructions: 0, unread: 0 },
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

  it('ticks nothing on a first bring even when a row reads as brought before', async () => {
    native.scan.mockResolvedValue(scanOf([row(null, [file('Ideas.md', 'changed')], true), row('Projects', [file('Projects/Alpha.md')])]));
    draw();
    fireEvent.click(screen.getAllByTestId('library-import-service')[0]);
    await confirm();
    expect(screen.getAllByTestId('library-import-note-vault-row').map((input) => (input as HTMLInputElement).checked)).toEqual([false, false]);
  });
});

const leftOut = () => screen.getAllByTestId('library-import-note-vault-left-out-row').map((line) => [line.dataset.reason, line.textContent]);

describe('what a vault holds and Atlas will not bring', () => {
  it('is said before the press, by reason, with the count and the first names', async () => {
    const secret = Array.from({ length: 7 }, (_, index) => ({ relativePath: `Tokens ${index}/`, reason: 'secretName' as const }));
    native.scan.mockResolvedValue({
      ...FIRST,
      skipped: [...secret, { relativePath: 'CLAUDE.md', reason: 'agentInstructions' }, { relativePath: 'Linked', reason: 'unread' }, { relativePath: 'a.png', reason: 'notDocument' }],
      skippedCounts: { secretName: 7, licence: 0, notDocument: 1, agentInstructions: 1, unread: 1 },
    });
    draw({ droppedNoteVault: VAULT });
    await confirm();
    expect(leftOut()).toEqual([
      ['secretName', 'Named like a password or key file7all of Tokens 0, all of Tokens 1, all of Tokens 2, all of Tokens 3, all of Tokens 4 +2'],
      ['agentInstructions', 'Instructions for agents, such as CLAUDE.md1CLAUDE.md'],
      ['unread', 'Not looked into: no access, a link, or too deep1Linked'],
    ]);
  });

  it('is said too when it is all the vault holds', async () => {
    native.scan.mockResolvedValue(scanOf([], {
      state: 'empty',
      skipped: [{ relativePath: 'Design tokens/', reason: 'secretName' }],
      skippedCounts: { secretName: 1, licence: 0, notDocument: 0, agentInstructions: 0, unread: 0 },
    }));
    draw({ droppedNoteVault: VAULT });
    await confirm();
    expect(leftOut()).toEqual([['secretName', 'Named like a password or key file1all of Design tokens']]);
  });

  it('is not mentioned when nothing is left out', async () => {
    native.scan.mockResolvedValue(FIRST);
    draw({ droppedNoteVault: VAULT });
    await confirm();
    expect(screen.queryByTestId('library-import-note-vault-left-out')).toBeNull();
    expect(screen.queryByTestId('library-import-note-vault-instruction-copies')).toBeNull();
  });
});

describe('a vault whose name another vault took', () => {
  it('says why its folder is numbered', async () => {
    native.scan.mockResolvedValue({ ...FIRST, landing: 'sources/obsidian/obsidian-vault (2)', nameTaken: true });
    draw({ droppedNoteVault: VAULT });
    await confirm();
    expect(screen.getByTestId('library-import-note-vault-landing')).toHaveTextContent('already holds copies Atlas cannot match to this vault');
  });
});

describe('a vault brought again', () => {
  it('names the copies it keeps and why, for the ticked folders alone', async () => {
    native.scan.mockResolvedValue(scanOf([
      row(null, [file('Ideas.md', 'edited'), file('Inbox.md', 'changed')], true),
      row('Projects', [file('Projects/Alpha.md', 'unrecorded')]),
    ], { broughtBefore: true }));
    draw({ droppedNoteVault: VAULT });
    await confirm();
    const edited = [['edited', 'Also changed in the vault; your edited copy here stays1Ideas.md']];
    expect(leftOut()).toEqual(edited);
    expect(screen.getByTestId('library-import-note-vault-again')).toHaveTextContent('1 changed · 0 unchanged · 1 keeps the copy here');
    expect(screen.queryByTestId('library-import-note-vault-unrecorded')).toBeNull();
    fireEvent.click(rowOf('Projects'));
    expect(leftOut()).toEqual(edited);
    expect(screen.getByTestId('library-import-note-vault-again')).toHaveTextContent('1 changed · 0 unchanged · 2 keep the copy here');
    expect(screen.getByTestId('library-import-note-vault-unrecorded')).toHaveTextContent('1 note differs from its copy here.');
    expect(screen.getByTestId('library-import-note-vault-unrecorded')).toHaveTextContent('Projects/Alpha.md');
    expect(screen.getByTestId('library-import-note-vault-left-out')).toHaveTextContent('Edits made here will be lost.');
    expect(copyButton()).toHaveTextContent('Bring 1 change');
  });

  it('replaces a copy nothing is recorded of only once the person says so', async () => {
    native.scan.mockResolvedValue(scanOf([
      row(null, [file('Ideas.md', 'edited'), file('Inbox.md', 'unrecorded')], true),
    ], { broughtBefore: true }));
    const { onCopyNoteVault } = draw({ droppedNoteVault: VAULT });
    await confirm();
    expect(copyButton()).toBeDisabled();
    const replace = screen.getByTestId('library-import-note-vault-replace-unrecorded');
    expect(replace).not.toBeChecked();
    fireEvent.click(replace);
    expect(screen.getByTestId('library-import-note-vault-again')).toHaveTextContent('1 changed · 0 unchanged · 1 keeps the copy here');
    fireEvent.click(copyButton());
    expect(onCopyNoteVault).toHaveBeenCalledWith(expect.anything(), [{ ...file('Inbox.md', 'unrecorded'), path: 'replace:Inbox.md' }]);
  });

  it('ends the choice to replace unrecorded copies when another folder brings its own', async () => {
    const unrecorded = (path: string) => ({ ...file(path, 'unrecorded'), replacePath: `replace:${path}` });
    native.scan.mockResolvedValue(scanOf([
      row('A', [unrecorded('A/one.md')], true),
      row('B', [unrecorded('B/two.md')]),
      row('C', [file('C/three.md')]),
    ], { broughtBefore: true }));
    draw({ droppedNoteVault: VAULT });
    await confirm();
    const replaces = () => screen.queryByTestId('library-import-note-vault-replace-unrecorded');
    fireEvent.click(replaces()!);
    expect(copyButton()).toHaveTextContent('Bring 1 change');
    // A folder with none of its own leaves the choice as it stands.
    fireEvent.click(rowOf('C'));
    expect(copyButton()).toHaveTextContent('Bring 2 changes');
    fireEvent.click(rowOf('A'));
    expect(replaces()).toBeNull();
    fireEvent.click(rowOf('B'));
    expect(copyButton()).toHaveTextContent('Bring 1 change');
    expect(screen.getByTestId('library-import-note-vault-unrecorded')).toHaveTextContent('two.md');
  });

  it('never says nothing is new while a folder left unticked holds new notes', async () => {
    native.scan.mockResolvedValue(scanOf([
      row(null, [file('Inbox.md', 'same')], true),
      row('Later', [file('Later/One.md'), file('Later/Two.pdf')]),
    ], { broughtBefore: true }));
    draw({ droppedNoteVault: VAULT });
    await confirm();
    expect(copyButton()).toBeDisabled();
    expect(copyButton()).not.toHaveTextContent('Nothing new');
    expect(screen.getByTestId('library-import-note-vault-news-unticked')).toHaveTextContent('2 notes not brought yet are in folders you have not chosen.');
    expect(screen.getAllByTestId('library-import-note-vault-new-row')).toHaveLength(1);
    // Nothing is replaced, so nothing says so.
    expect(screen.queryByText(/replace their earlier copies/)).toBeNull();
    fireEvent.click(rowOf('Later'));
    expect(screen.queryByTestId('library-import-note-vault-news-unticked')).toBeNull();
    expect(copyButton()).toHaveTextContent('Bring 2 changes');
  });

  it('names instruction files an earlier bring already copied', async () => {
    native.scan.mockResolvedValue(scanOf([row(null, [file('Inbox.md', 'same')], true)], { broughtBefore: true, instructionCopies: ['CLAUDE.md'] }));
    draw({ droppedNoteVault: VAULT });
    await confirm();
    expect(screen.getByTestId('library-import-note-vault-instruction-copies')).toHaveTextContent('CLAUDE.md. Delete them from sources/obsidian/obsidian-vault');
  });

  it('never sends a copy somebody edited here', async () => {
    native.scan.mockResolvedValue(scanOf([
      row(null, [file('Ideas.md', 'edited'), file('Inbox.md', 'changed')], true),
    ], { broughtBefore: true }));
    const { onCopyNoteVault } = draw({ droppedNoteVault: VAULT });
    await confirm();
    expect(copyButton()).toHaveTextContent('Bring 1 change');
    fireEvent.click(copyButton());
    expect(onCopyNoteVault).toHaveBeenCalledWith(expect.anything(), [file('Inbox.md', 'changed')]);
  });

  it('says when a vault could not be read instead of calling it empty', async () => {
    native.scan.mockResolvedValue(scanOf([], { state: 'unreadable' }));
    draw({ droppedNoteVault: VAULT });
    expect((await confirm()).dataset.state).toBe('unreadable');
    expect(screen.getByTestId('library-import-note-vault-unreadable')).toHaveTextContent('Atlas could not read obsidian-vault');
  });

  it('asks for folders, and counts nothing, while none is ticked', async () => {
    native.scan.mockResolvedValue(scanOf([row('Projects', [file('Projects/Alpha.md', 'unrecorded')])], { broughtBefore: true }));
    draw({ droppedNoteVault: VAULT });
    await confirm();
    expect(screen.getByTestId('library-import-note-vault-again')).toHaveTextContent('Brought before. Choose the folders to bring.');
    fireEvent.click(rowOf('Projects'));
    expect(screen.getByTestId('library-import-note-vault-again')).toHaveTextContent('0 unchanged · 1 keeps the copy here');
  });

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
