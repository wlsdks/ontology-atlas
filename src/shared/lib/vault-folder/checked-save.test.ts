import { afterEach, describe, expect, it, vi } from 'vitest';

import { openAppDisk } from '../../../../tests/helpers/app-disk';
import {
  createFile,
  createFileUnlessThere,
  openToChange,
  removeAppRecord,
  removeFile,
  replaceFile,
  versionOf,
  writeAppRecord,
} from './checked-save';
import { ChangedOnDiskError } from './native-vault/changed-on-disk';

afterEach(() => vi.unstubAllGlobals());

/** What each write or removal told the app it was made over. */
const stated = (disk: ReturnType<typeof openAppDisk>) =>
  disk.calls.filter(({ args }) => 'over' in args).map(({ command, path, args }) => [command, path, args.over]);

describe('a save of the page', () => {
  it('states the exact text it was made from, a leading BOM kept, or the time of bytes that are no text', async () => {
    const disk = openAppDisk({ 'note.md': '\uFEFF# Old', 'legacy.md': Uint8Array.from([0x23, 0xb0, 0xe1]) });
    for (const name of ['note.md', 'legacy.md']) {
      const file = await disk.folder.getFileHandle(name);
      await replaceFile(file, '# New', await versionOf(await file.getFile()));
    }
    await createFile(disk.folder, 'made.md', '# Made');
    await removeFile(disk.folder, 'made.md', { text: '# Made' });

    expect(stated(disk)).toEqual([
      ['write_vault_text_file', 'note.md', { text: '\uFEFF# Old' }],
      ['write_vault_text_file', 'legacy.md', { readAt: expect.any(Number) }],
      ['write_vault_text_file', 'made.md', 'newFile'],
      ['remove_vault_entry', 'made.md', { text: '# Made' }],
    ]);
    expect(disk.paths()).toEqual(['legacy.md', 'note.md']);
    expect(disk.text('note.md')).toBe('# New');
  });

  it('leaves a file another program wrote since as it is, whatever the edit was', async () => {
    const disk = openAppDisk({ 'note.md': '# Old' });
    const file = await disk.folder.getFileHandle('note.md');
    const seen = await versionOf(await file.getFile());
    disk.write('note.md', "# The agent's");
    // Another view reads the same handle meanwhile; the save is still made from what it read.
    await file.getFile();

    for (const edit of [
      () => replaceFile(file, '# Mine', seen),
      () => removeFile(disk.folder, 'note.md', seen),
      () => createFile(disk.folder, 'note.md', '# Mine'),
    ]) {
      await expect(edit()).rejects.toBeInstanceOf(ChangedOnDiskError);
      expect(disk.text('note.md')).toBe("# The agent's");
    }
    expect(await createFileUnlessThere(disk.folder, 'note.md', '# Mine')).toBe(false);
    expect(await createFileUnlessThere(disk.folder, 'other.md', '# Mine')).toBe(true);
  });

  it('answers a conflict with the times the app reports', async () => {
    const disk = openAppDisk({ 'legacy.md': Uint8Array.from([0xb0]) });
    const file = await disk.folder.getFileHandle('legacy.md');
    await expect(replaceFile(file, 'x', { readAt: 5 })).rejects.toMatchObject({
      relativePath: 'legacy.md',
      expectedMtime: 5,
      currentMtime: (await file.getFile()).lastModified,
    });
  });

  it('opens a file to change it only when its whole text was read', async () => {
    const disk = openAppDisk({ 'legacy.md': Uint8Array.from([0xb0]) });
    await expect(openToChange(disk.folder, 'legacy.md')).rejects.toMatchObject({ code: 'not-utf8' });

    const absent = await openToChange(disk.folder, 'log.md');
    expect(absent.text).toBeNull();
    disk.write('log.md', 'theirs');
    await expect(absent.write('mine')).rejects.toBeInstanceOf(ChangedOnDiskError);
    expect(disk.text('log.md')).toBe('theirs');
  });

  it('replaces only its own two records without reading them', async () => {
    const disk = openAppDisk({ '.ontology-atlas/agent-activity.json': 'older', '.ontology-atlas/connectors.json': 'theirs', 'note.md': '# Old' });
    const sidecar = await disk.folder.getDirectoryHandle('.ontology-atlas');
    await writeAppRecord(sidecar, 'agent-activity.json', 'newer');
    expect(disk.text('.ontology-atlas/agent-activity.json')).toBe('newer');
    await removeAppRecord(sidecar, 'agent-activity.json');
    expect(disk.paths()).not.toContain('.ontology-atlas/agent-activity.json');
    await expect(removeAppRecord(sidecar, 'agent-activity.json')).resolves.toBeUndefined();
    await expect(writeAppRecord(sidecar, 'connectors.json', 'x')).rejects.toThrow();
    expect(disk.text('.ontology-atlas/connectors.json')).toBe('theirs');
    await expect(writeAppRecord(disk.folder, 'note.md', 'x')).rejects.toThrow();
    expect(disk.text('note.md')).toBe('# Old');
  });

  it('checks a folder that is not the app\'s own right before it writes', async () => {
    let text = 'old';
    const file = {
      kind: 'file', name: 'note.md',
      getFile: async () => new File([text], 'note.md'),
      createWritable: async () => ({ write: async (next: string) => { text = next; }, close: async () => {} }),
    } as unknown as FileSystemFileHandle;
    await replaceFile(file, 'new', { text: 'old' });
    expect(text).toBe('new');
    await expect(replaceFile(file, 'newer', { text: 'old' })).rejects.toBeInstanceOf(ChangedOnDiskError);
    expect(text).toBe('new');
  });
});
