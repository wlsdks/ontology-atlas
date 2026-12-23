import { afterEach, describe, expect, it, vi } from 'vitest';

import { documentDraftScope, holdEditorText } from '@/entities/docs-vault';
import { openAppDisk } from '@/tests/helpers/app-disk';

import { copyIntoSources, takeBack } from './copy-into-sources';

afterEach(() => vi.unstubAllGlobals());

describe('documents copied into sources', () => {
  it('copies each with the folder it lies in and leaves the originals', async () => {
    const disk = openAppDisk({ 'kickoff.md': '# Kickoff', 'notes/standup.md': '# Standup' });
    const { made, unread } = await copyIntoSources(disk.folder, ['kickoff.md', 'notes/standup.md']);
    expect(made.map(({ path }) => path)).toEqual(['sources/kickoff.md', 'sources/notes/standup.md']);
    expect(unread).toEqual([]);
    expect(disk.paths()).toEqual(['kickoff.md', 'notes/standup.md', 'sources/kickoff.md', 'sources/notes/standup.md']);
    expect(disk.text('sources/notes/standup.md')).toBe('# Standup');
  });

  it('writes over nothing: another text gets a number, the same text is the copy already', async () => {
    const disk = openAppDisk({ 'a.md': '# A', 'b.md': '# B', 'sources/a.md': '# Theirs', 'sources/b.md': '# B' });
    const { made } = await copyIntoSources(disk.folder, ['a.md', 'b.md']);
    expect(made).toEqual([{ path: 'sources/a (2).md', text: '# A' }]);
    expect(disk.text('sources/a.md')).toBe('# Theirs');
    // What was there before the press is not the press's to take back.
    await takeBack(disk.folder, made);
    expect(disk.paths()).toEqual(['a.md', 'b.md', 'sources/a.md', 'sources/b.md']);
  });

  it('names a document that is no text instead of copying broken words', async () => {
    const disk = openAppDisk({ 'legacy.md': Uint8Array.from([0xb0, 0xe1]) });
    expect(await copyIntoSources(disk.folder, ['legacy.md'])).toEqual({ made: [], unread: ['legacy.md'] });
  });

  it('takes back only what nobody changed since', async () => {
    const disk = openAppDisk({ 'a.md': '# A', 'b.md': '# B', 'c.md': '# C' });
    const { made } = await copyIntoSources(disk.folder, ['a.md', 'b.md', 'c.md']);
    disk.write('sources/a.md', '# A, with a note');
    disk.remove('sources/c.md');
    expect(await takeBack(disk.folder, made)).toEqual(['sources/a.md']);
    expect(disk.paths()).toEqual(['a.md', 'b.md', 'c.md', 'sources/a.md']);
  });

  it('leaves a copy the editor holds unsaved words for', async () => {
    const disk = openAppDisk({ 'a.md': '# A', 'b.md': '# B' });
    const { made } = await copyIntoSources(disk.folder, ['a.md', 'b.md']);
    const release = holdEditorText(documentDraftScope('/vault'), 'sources/a');
    expect(await takeBack(disk.folder, made)).toEqual(['sources/a.md']);
    release();
    expect(disk.paths()).toEqual(['a.md', 'b.md', 'sources/a.md']);
  });
});
