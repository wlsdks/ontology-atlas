import { afterEach, describe, expect, it, vi } from 'vitest';

import { documentDraftScope, holdEditorText } from '@/entities/docs-vault';
import { ChangedOnDiskError } from '@/shared/lib/vault-folder/native-vault/changed-on-disk';

import { openAppDisk } from '../../../../../tests/helpers/app-disk';
import { createWikiFile, deleteWikiFile, keepCopy, replaceWikiFile } from './write-wiki-file';

afterEach(() => vi.unstubAllGlobals());

describe('a wiki page the app writes', () => {
  it('is made whole at a free name, never opened empty first, and never over a page there', async () => {
    const disk = openAppDisk();
    expect(await createWikiFile(disk.folder, 'wiki/answers/a.md', 'complete')).toBe(true);
    expect(disk.calls.filter(({ command }) => command === 'create_vault_text_file').map(({ args }) => args.content)).toEqual(['complete']);
    expect(await createWikiFile(disk.folder, 'wiki/answers/a.md', 'replacement')).toBe(false);
    expect(disk.text('wiki/answers/a.md')).toBe('complete');
  });

  it.each(['../a.md', '/wiki/a.md', 'wiki/../a.md', 'wiki//a.md', 'wiki/a.txt'])('rejects %s before creating parents', async (path) => {
    const disk = openAppDisk();
    await expect(createWikiFile(disk.folder, path, 'text')).rejects.toThrow('vault-relative Markdown path');
    expect(disk.calls).toEqual([]);
  });

  it('is taken back by Undo only while nobody has written in it', async () => {
    const disk = openAppDisk();
    await createWikiFile(disk.folder, 'wiki/a.md', 'as made');
    disk.write('wiki/a.md', 'as made\n\nA line typed within ten seconds.\n');
    await expect(deleteWikiFile(disk.folder, 'wiki/a.md', 'as made')).rejects.toBeInstanceOf(ChangedOnDiskError);
    expect(disk.text('wiki/a.md')).toContain('A line typed');

    disk.write('wiki/a.md', 'as made');
    await deleteWikiFile(disk.folder, 'wiki/a.md', 'as made');
    expect(disk.paths()).toEqual([]);
  });

  it('stays while the editor holds words for it that are not saved', async () => {
    const disk = openAppDisk({ 'wiki/a.md': 'as made' });
    const take = () => deleteWikiFile(disk.folder, 'wiki/a.md', 'as made');
    const release = holdEditorText(documentDraftScope('/vault'), 'wiki/a');
    await expect(take()).rejects.toBeInstanceOf(ChangedOnDiskError);
    expect(disk.text('wiki/a.md')).toBe('as made');
    release();
    await take();
    expect(disk.paths()).toEqual([]);
  });

  it('is put back by a round only over the text the round judged, beside a copy of its own', async () => {
    const disk = openAppDisk({ 'wiki/a.md': "the agent's" });
    await keepCopy(disk.folder, '.ontology-atlas/undone/1/wiki/a.md', "the agent's");
    await replaceWikiFile(disk.folder, 'wiki/a.md', 'before', "the agent's");
    expect(disk.text('wiki/a.md')).toBe('before');
    await expect(replaceWikiFile(disk.folder, 'wiki/a.md', 'again', "the agent's")).rejects.toBeInstanceOf(ChangedOnDiskError);
    await expect(keepCopy(disk.folder, '.ontology-atlas/undone/1/wiki/a.md', 'other')).rejects.toBeInstanceOf(ChangedOnDiskError);
  });
});
